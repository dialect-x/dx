#!/usr/bin/env bash
# Checks component target discovery, WIT dependencies and warm builds.
set -euo pipefail
unset CDPATH
cd -- "$(dirname -- "$0")/../.."

exec python3 -I - "$@" <<'PYTHON'
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


def exec_checked(*args, input=b""):
    result = subprocess.run(args, input=input, capture_output=True)
    sys.stderr.buffer.write(result.stderr)
    result.check_returncode()
    return result.stdout


def launcher(app, env):
    dx = Path.cwd() / "dx"

    def run(status, *args):
        result = subprocess.run(
            (dx, *args), cwd=app, env=env, input=b"", capture_output=True
        )
        assert result.returncode == status, (
            f"Expected exit {status}, got {result.returncode} for {args!r}\n"
            + (result.stdout + result.stderr).decode("utf-8", errors="replace")
        )
        stream = result.stdout if status else result.stderr
        assert not stream, stream
        return (result.stderr if status else result.stdout).decode("utf-8", errors="replace")

    return run


def put(path, data, mode=0o666):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    with os.fdopen(fd, "wb") as file:
        file.write(data)


def matches(pattern, text):
    assert re.search(pattern, text, re.ASCII), text


def warm_launcher(directory, app, env=os.environ):
    # Allows target discovery and WIT validation while guarding against recompilation.
    warm = directory / "warm"
    warm.mkdir()
    put(warm / "wasmtime", b"""#!/bin/sh
for arg do
  if [ "$arg" = component-inputs ]; then
    echo "Unexpected component compilation" >&2
    exit 1
  fi
done
PATH=$DX_ORIGINAL_PATH exec wasmtime "$@"
""", 0o755)
    return launcher(app, {
        **env,
        "PATH": f"{warm}:{env['PATH']}",
        "DX_ORIGINAL_PATH": env["PATH"],
    })


def wit_index(directory):
    package = directory / "viewport"
    (package / "wit").mkdir(parents=True)
    for name in ("metrics.wit", "widget.wit"):
        put(package / "wit" / name, (Path("tests/fixtures/component/viewport/wit") / name).read_bytes())
    run = launcher(directory, os.environ)
    assert json.loads(run(0, "deps", "--json", "--wit", "viewport")) == {
        "package": "dx:viewport@0.1.0",
        "interfaces": ["dx:viewport/metrics@0.1.0"],
        "worlds": ["dx:viewport/widget@0.1.0"],
    }
    (package / "wit" / "metrics.wit").write_bytes(b"package dx:viewport;\ninterface metrics { width: func() -> s32; }\n")
    matches(r"Expected a versioned WIT package", run(1, "deps", "--wit", "viewport"))


def wit_batches(directory):
    # Count copies of the staged interfaces separately from tool and cache copies.
    wit = directory / "wit"
    wit.mkdir(parents=True)
    helper = directory / "bin"
    helper.mkdir()
    calls = directory / "calls"
    put(helper / "cp", b"""#!/bin/bash
set -eu
count=0
for file; do
  if [[ $file == *.wit ]]; then (( ++count )); fi
done
if (( count )); then echo "$count" >> "$WIT_COPIES"; fi
exec "$WIT_CP" "$@"
""", 0o700)
    run = launcher(directory, {**os.environ, "WIT_COPIES": str(calls), "WIT_CP": shutil.which("cp"),
                               "PATH": str(helper) + os.pathsep + os.environ["PATH"]})
    names = [f"part-{chr(97 + i // 26)}{chr(97 + i % 26)}" for i in range(67)]
    for name in names:
        put(wit / f"file {name}.wit", f"package dx:many@0.1.0; interface {name} {{}}\n".encode())
    request = ("deps", "--json", "--wit", ".")
    report = json.loads(run(0, *request))
    assert sorted(report["interfaces"]) == [f"dx:many/{name}@0.1.0" for name in names]
    assert calls.read_text().splitlines() == ["64", "3"]
    # A symlink is invalid in both the first batch and the final partial one.
    for name in (names[0], names[-1]):
        path = wit / f"file {name}.wit"
        path.rename(directory / "original")
        path.symlink_to(directory / "original")
        assert "Expected a regular WIT file" in run(1, *request)
        path.unlink()
        (directory / "original").rename(path)


def input_batches(directory, wit):
    # Check the first and last imports in a workspace larger than one validation batch.
    app = directory / "tests/fixtures/component/motion"
    shutil.copytree("tests/fixtures/component/motion", app)
    shutil.copytree(wit, directory / wit)
    parts = [app / f"part-{i}.dx" for i in range(67)]
    source = b"(export/fn value [] i32/T 1)\n"
    for part in parts:
        put(part, source)
    main = app / "motion.dx"
    imports = "".join(f"(import {part.stem})\n" for part in parts)
    main.write_bytes(imports.encode() + main.read_bytes())
    run = launcher(app, os.environ)
    hit = warm_launcher(directory, app)
    flags = ("check", "--workspace", "../../../..", "--target", "motion")
    run(0, *flags)
    hit(0, *flags)
    for part in (parts[0], parts[-1]):
        before = part.stat()
        part.write_bytes(source.replace(b"1", b"x"))
        os.utime(part, ns=(before.st_atime_ns, before.st_mtime_ns))
        assert part.name in run(1, *flags)
        part.write_bytes(source)
        hit(0, *flags)


def targets(directory, wit, world, component):
    root = directory / "workspace"
    app = root / "app"
    api = root / "local wit"
    manifest = app / "lib.dx"
    source = app / "motion.dx"
    contract = api / "simulation.wit"
    output = app / "motion.component.wasm"
    flags = ("--workspace", "..", "--target", "motion")
    run = launcher(app, os.environ)
    hit = warm_launcher(directory, app)
    app.mkdir(parents=True)
    api.mkdir()
    config = Path("tests/fixtures/component/motion/lib.dx").read_bytes().replace(
        f"../../../../{wit}".encode(), b"../local wit", 1
    )
    put(manifest, config)
    libraries = json.loads(run(0, "deps", "--workspace", "..", "--json"))["libraries"]
    assert libraries[0]["targets"] == [
        {"name": "motion", "component": "motion.dx", "world": world, "path": "../local wit"}
    ]
    assert (
        f'(target "motion" (component "motion.dx") (world "{world}" (path "../local wit")))'
        in run(0, "deps", "--workspace", "..")
    )
    program = Path("tests/fixtures/component/motion/motion.dx").read_bytes()
    definition = (wit / "simulation.wit").read_bytes()
    put(contract, definition)
    assert hit(0, "deps", "--workspace", "..", "--wit", "--target", "motion") == (
        f'(package "dx:motion@0.1.0" (interfaces) (worlds "{world}"))\n'
    )
    manifest.write_bytes(config.replace(world.encode(), b"dx:motion/absent@0.1.0"))
    matches(r"Expected WIT world dx:motion/absent", hit(1, "deps", "--workspace", "..", "--wit", "--target", "motion"))
    manifest.write_bytes(config)
    put(source, program)
    matches(r"outside the granted workspace", run(1, "check", "--target", "motion"))
    run(0, "check", *flags)
    assert json.loads(hit(0, "deps", "--workspace", "..", "--json", "--target", "motion")) == {
        "target": "motion", "world": world, "entry": "app/motion.dx", "imports": []
    }
    assert not output.exists(), output
    hit(0, "build", *flags)
    good = component.read_bytes()
    assert output.read_bytes() == good, output
    bundle = app / "nested dir" / "bundle"
    inventory = bundle / "artifacts.json"
    both = (*flags, "--out-dir", "nested dir/bundle")
    module = ("--workspace", "..", "--module", "--target", "motion")
    hit(0, "build", *module, "-o", "individual.wasm")
    assert not hit(0, "build", *both)
    snapshot = inventory.read_bytes()
    expected = {"core": (app / "individual.wasm").read_bytes(), "component": good}
    files = [
        {"role": role, "path": f"{role}-{hashlib.sha256(data).hexdigest()}.wasm"}
        for role, data in expected.items()
    ]
    assert json.loads(snapshot) == {
        "format": "dx-artifacts-v1",
        "component": {"target": "motion", "world": world, "entry": "app/motion.dx", "imports": []},
        "files": files,
    }
    paths = {item["role"]: bundle / item["path"] for item in files}
    for role, path in paths.items():
        assert path.read_bytes() == expected[role]
        exec_checked("wasm-tools", "validate", path)
    before = {path: path.stat().st_ino for path in bundle.iterdir()}
    hit(0, "build", *both)
    assert before == {path: path.stat().st_ino for path in bundle.iterdir()}
    for args in ((*module, "--out-dir", bundle), (*both, "-o", "bad"), (*flags, "-o", "bad", "--out-dir", bundle),
                 (*both, "--out-dir", bundle), (*flags, "--out-dir", "-"), ("motion.dx", "--out-dir", bundle)):
        run(2, "build", *args)
    other = app / "other"
    other.mkdir()
    put(other / "artifacts.json", b"unrelated")
    matches("Invalid output path", hit(1, "build", *flags, "--out-dir", other))
    assert (other / "artifacts.json").read_bytes() == b"unrelated"
    put(other / paths["component"].name, b"collision")
    (other / "artifacts.json").unlink()
    matches("Cannot publish", hit(1, "build", *flags, "--out-dir", other))
    assert (other / paths["component"].name).read_bytes() == b"collision"
    assert not (other / "artifacts.json").exists()
    matches(r"component host", run(2, "run", *flags))
    for extra in (("--format", "native"), ("--format", "wat"), ("--source-map",)):
        matches(r"Component targets", run(2, "build", *flags, *extra))
    # An absent lockfile has no inode for the component publisher to compare.
    matches(r"Invalid output path", hit(2, "build", *flags, "-o", app / "dx.lock"))
    assert not (app / "dx.lock").exists()
    for path in (manifest, source, contract):
        alias = app / "alias.wasm"
        os.link(path, alias)
        # The launcher checks the entry before the component builder checks the other inputs.
        matches(r"Invalid output path", hit(2 if path == source else 1, "build", *flags, "-o", alias))
        alias.unlink()

    mismatch = r"type mismatch[^\r\n\u2028\u2029]*position"
    wrong_type = definition.replace(b"ticks: s32", b"ticks: s64", 1)
    contract.write_bytes(wrong_type)
    matches(mismatch, hit(1, "build", *both))
    assert inventory.read_bytes() == snapshot
    assert set(bundle.iterdir()) == set(before)
    for mode in ("check", "build", "deps"):
        matches(mismatch, hit(1, mode, *flags))
    assert output.read_bytes() == good, output
    contract.write_bytes(definition)
    source.write_bytes(b"(export/fn position [] i32/T 0)")
    matches(mismatch, run(1, "build", *flags))
    source.write_bytes(program)
    manifest.write_bytes(config.replace(b"@0.1.0", b"@0.2.0", 1))
    matches(r"dx:motion@0\.2\.0", run(1, "build", *flags))
    manifest.write_bytes(config)
    contract.unlink()
    contract.symlink_to(directory / "outside.wit")
    matches(r"regular WIT file", run(1, "build", *flags))
    assert output.read_bytes() == good, output
    contract.unlink()
    contract.write_bytes(definition)
    run(0, "build", *flags, "-o", "repaired.wasm")
    repaired = app / "repaired.wasm"
    assert repaired.read_bytes() == good, repaired
    source.write_bytes(program.replace(b") -1\n", b") -2\n", 1))
    run(0, "build", *both)
    updated = json.loads(inventory.read_bytes())
    assert updated["files"] != files
    for item in updated["files"]:
        exec_checked("wasm-tools", "validate", bundle / item["path"])
    for role, path in paths.items():
        assert path.read_bytes() == expected[role]
    source.write_bytes(program)

    # Resolves a transitive include using the directories listed by this target.
    view = root / "view"
    middle = root / "middle"
    view.mkdir()
    middle.mkdir()
    put(view / "api.wit", b"package dx:view@0.1.0;\nworld preview { include dx:step/move@1.0.0; }\n")
    put(middle / "api.wit", b"package dx:step@1.0.0;\nworld move { include dx:motion/simulation@0.1.0; }\n")
    target = "dx:view/preview@0.1.0"
    declared = b'''(library "motion"
    (target motion (component "motion.dx")
      (world "dx:view/preview@0.1.0" (path "../view")
        (depend (path "../middle"))
        (depend (path "../local wit")))))'''
    manifest.write_bytes(declared)
    graph = json.loads(run(0, "deps", "--workspace", "..", "--json"))
    assert graph["libraries"][0]["targets"] == [{
        "name": "motion",
        "component": "motion.dx",
        "world": target,
        "path": "../view",
        "witDependencies": ["../middle", "../local wit"],
    }]
    assert (
        f'(world "{target}" (path "../view") (depend (path "../middle")) (depend (path "../local wit")))'
        in run(0, "deps", "--workspace", "..")
    )
    run(0, "check", *flags)
    hit(0, "build", *flags)
    composed = output.read_bytes()
    assert composed == good, output
    value = exec_checked("wasmtime", "run", "--invoke", "position(3, -5, 3, 10)", output)
    assert value == b"8\n", value

    # Resolves a multi-file package beside lib.dx with the same transitive inputs.
    local = app / "wit"
    local.mkdir()
    put(local / "base.wit", b"package dx:view@0.1.0;\nworld base { include dx:step/move@1.0.0; }\n")
    put(local / "preview.wit", b"world preview { include base; }\n")
    implicit = declared.replace(b' (path "../view")', b"", 1)
    manifest.write_bytes(implicit)
    local_graph = json.loads(run(0, "deps", "--workspace", "..", "--json"))
    expected_target = {**graph["libraries"][0]["targets"][0], "path": "wit"}
    assert local_graph["libraries"][0]["targets"] == [expected_target], local_graph
    assert json.loads(hit(0, "deps", "--workspace", "..", "--json", "--wit", "--target", "motion")) == {
        "package": "dx:view@0.1.0",
        "interfaces": [],
        "worlds": ["dx:view/base@0.1.0", target],
    }
    run(0, "check", *flags)
    report = json.loads(hit(0, "deps", "--workspace", "..", "--json", "--target", "motion"))
    assert report == {"target": "motion", "world": target, "entry": "app/motion.dx", "imports": []}
    hit(0, "build", *both)
    assert json.loads(inventory.read_bytes()) == {
        "format": "dx-artifacts-v1", "component": report, "files": files,
    }
    # A library nickname always selects its sibling wit directory, independent of source.
    put(middle / "lib.dx", b'(library "step" (source "src"))')
    (middle / "wit").mkdir()
    shared = middle / "wit" / "api.wit"
    put(shared, (middle / "api.wit").read_bytes())
    named = b'''(library "motion"
    (target motion (component "motion.dx")
      (world "dx:view/preview@0.1.0"
        (depend movement)
        (depend (path "../local wit"))))
    (depend movement (path "../middle")))'''
    manifest.write_bytes(named)
    named_graph = json.loads(run(0, "deps", "--workspace", "..", "--json"))
    assert named_graph["libraries"][0]["targets"] == [
        {**expected_target, "witDependencies": ["../middle/wit", "../local wit"]}
    ], named_graph
    run(0, "check", *flags)
    assert json.loads(hit(0, "deps", "--workspace", "..", "--json", "--target", "motion")) == report
    hit(0, "build", *flags)
    assert output.read_bytes() == composed
    # A named root can itself include another package.
    direct = named.replace(target.encode(), b"dx:step/move@1.0.0").replace(b"(depend movement)", b"(from movement)")
    manifest.write_bytes(direct)
    run(0, "check", *flags)
    hit(0, "build", *flags)
    assert output.read_bytes() == composed
    manifest.write_bytes(named)
    run(0, "check", *flags)
    shared.unlink()
    matches(r"No .wit files in .*middle/wit", hit(1, "check", *flags))
    manifest.write_bytes(named.replace(b"(depend movement)", b"(depend missing)", 1))
    matches(r"dependency named 'missing'", run(1, "check", *flags))
    manifest.write_bytes(named.replace(b"../local wit", b"../middle/wit", 1))
    matches(r"duplicate WIT directory", run(1, "deps", "--workspace", ".."))

    manifest.write_bytes(implicit.replace(b"../middle", b"../app/wit", 1))
    matches(r"duplicate WIT directory", run(1, "check", *flags))
    manifest.write_bytes(declared)
    run(0, "check", *flags)

    # Revalidates every WIT input on a core cache hit and preserves the working component.
    contract.write_bytes(wrong_type)
    for mode in ("check", "build", "deps"):
        matches(mismatch, hit(1, mode, *flags))
    contract.write_bytes(definition.replace(b"dx:motion@0.1.0", b"dx:motion@0.1.1", 1))
    missing = r"dx:motion(?:/simulation)?@0\.1\.0"
    matches(missing, hit(1, "check", *flags))
    contract.write_bytes(b"invalid")
    error = hit(1, "check", *flags)
    assert str(contract) in error, error
    assert str(directory.parent / "dx-wit-") not in error, error
    assert str(view / "deps") not in error, error
    # A missing package header can yield only a directory diagnostic.
    contract.write_bytes(b"world simulation {}")
    no_header = hit(1, "check", *flags)
    assert str(api) in no_header, no_header
    assert str(view / "deps") not in no_header, no_header
    contract.unlink()
    contract.symlink_to(middle / "api.wit")
    matches(r"regular WIT file", hit(1, "check", *flags))
    contract.unlink()
    put(contract, definition)
    alias = app / "linked.wasm"
    os.link(contract, alias)
    matches(r"Invalid output path", hit(1, "build", *flags, "-o", alias))
    (api / "deps").mkdir()
    matches(r"Declare WIT dependencies in lib.dx", hit(1, "check", *flags))
    (api / "deps").rmdir()
    (root / "link").symlink_to(api)
    copy = root / "copy"
    copy.mkdir()
    put(copy / "api.wit", definition)
    for invalid, pattern in (
        (declared.replace(b"../middle", b"../copy", 1), r"defined in two different locations|duplicate package"),
        (declared.replace(b"../local wit", b"../link", 1), r"without symlinks"),
        (declared.replace(b"../local wit", b"../..", 1), r"outside the granted workspace"),
        (declared.replace(target.encode(), world.encode(), 1), r"Expected WIT package dx:motion@0\.1\.0"),
        (declared.replace(b'(depend (path "../local wit"))', b"", 1), missing),
    ):
        manifest.write_bytes(invalid)
        matches(pattern, run(1, "build", *flags))
    assert output.read_bytes() == composed, output
    alias_paths = declared.replace(b"../middle", b"api", 1).replace(b"../local wit", b"../app/api", 1)
    manifest.write_bytes(alias_paths)
    matches(r"^lib\.dx:\d+:\d+: duplicate WIT directory", run(1, "deps"))
    matches(r"^app/lib\.dx:\d+:\d+: duplicate WIT directory",
            run(1, "deps", "--workspace", "..", "--json"))
    matches(r"duplicate WIT directory", run(1, "check", *flags))
    manifest.write_bytes(declared)
    run(0, "build", *flags)
    assert output.read_bytes() == composed, output


def pinned_target(directory, wit, world, component):
    app = directory / "app"
    provider = directory / "provider"
    (app / "wit").mkdir(parents=True)
    (provider / "wit").mkdir(parents=True)
    put(provider / "lib.dx", b'(library "provider")\n')
    package, _, simulation = (wit / "simulation.wit").read_bytes().partition(b"\n")
    put(provider / "wit" / "package 🌱.wit", package + b"\n")
    put(provider / "wit" / "simulation.wit", simulation)
    git = (
        "git", "-C", provider, "-c", "user.name=Tests", "-c", "user.email=tests@example.invalid",
        "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false",
    )
    exec_checked(*git, "init", "-q", "--template=", "--object-format=sha1")
    exec_checked(*git, "add", ".")
    exec_checked(*git, "commit", "-qm", "Snapshot")
    commit = exec_checked(*git, "rev-parse", "HEAD").decode("ascii").strip()
    target = "dx:pinned/selected@0.1.0"
    put(app / "wit" / "selected.wit",
        f"package dx:pinned@0.1.0;\nworld selected {{ include {world}; }}\n".encode())
    put(app / "motion.dx", Path("tests/fixtures/component/motion/motion.dx").read_bytes())
    put(app / "lib.dx", f"""(library "motion"
  (target motion (component "motion.dx")
    (world "{target}" (depend movement)))
  (depend movement (git "../provider" "{commit}")))
""".encode())
    run = launcher(app, os.environ)
    hit = warm_launcher(directory, app)
    run(0, "check", "lib.dx")
    matches(r"missing dx.lock", run(1, "check", "--target", "motion"))
    run(0, "fetch")
    pin = json.loads((app / "dx.lock").read_bytes())["libraries"]["provider"]
    cached = Path("_build/dx-deps") / pin["digest"] / "wit"
    assert pin["files"] == ["lib.dx", "wit/package 🌱.wit", "wit/simulation.wit"], pin
    provider.rename(directory / "offline")

    graph = json.loads(run(0, "deps", "--json"))
    motion, pinned = graph["libraries"]
    assert graph["root"] == "motion" and motion["dependencies"] == {"movement": "provider"}, graph
    assert pinned["name"] == "provider", graph
    assert pinned["git"] == dict(repository=pin["repository"], commit=commit, digest=pin["digest"]), graph
    assert motion["targets"] == [{
        "name": "motion", "component": "motion.dx", "world": target, "path": "wit",
        "witDependencies": [cached.as_posix()],
    }], graph

    flags = ("--target", "motion")
    output = app / "motion.component.wasm"
    run(0, "build", *flags)
    good = component.read_bytes()
    assert output.read_bytes() == good, output

    # An explicit path cannot repeat the package selected by nickname.
    declaration = (app / "lib.dx").read_bytes()
    (app / "lib.dx").write_bytes(declaration.replace(
        b"(depend movement)", f'(depend movement) (depend (path "{cached.as_posix()}"))'.encode()))
    matches(r"duplicate WIT directory", run(1, "deps", "--json"))
    matches(r"duplicate WIT directory", run(1, "check", *flags))
    (app / "lib.dx").write_bytes(declaration)

    # Warm builds stage only files listed in the lock.
    put(app / cached / "unlisted.wit", b"invalid")
    assert json.loads(hit(0, "deps", "--json")) == graph
    assert json.loads(hit(0, "deps", "--json", *flags)) == {
        "target": "motion", "world": target, "entry": "motion.dx", "imports": [],
    }
    hit(0, "check", *flags)
    hit(0, "build", *flags)
    assert output.read_bytes() == good, output

    # Select the pinned world directly without a local wrapper package.
    (app / "wit").rename(app / "wrapper")
    direct = declaration.replace(target.encode(), world.encode()).replace(b"(depend movement)", b"(from movement)")
    (app / "lib.dx").write_bytes(direct)
    direct_graph = json.loads(run(0, "deps", "--json"))
    assert direct_graph["libraries"][0]["targets"] == [
        {"name": "motion", "component": "motion.dx", "world": world, "path": cached.as_posix()}
    ], direct_graph
    assert json.loads(hit(0, "deps", "--json", "--wit", *flags)) == {
        "package": "dx:motion@0.1.0", "interfaces": [], "worlds": [world],
    }
    run(0, "check", *flags)
    assert json.loads(hit(0, "deps", "--json", *flags))["world"] == world
    hit(0, "build", *flags)
    assert output.read_bytes() == good
    (app / "lib.dx").write_bytes(declaration)
    (app / "wrapper").rename(app / "wit")
    run(0, "check", *flags)

    # A valid WIT edit still invalidates the pin on a warm build.
    (app / cached / "simulation.wit").write_bytes(simulation + b"\n// Changed after fetch.\n")
    for args in (("deps", "--json"), ("deps", "--json", *flags), ("check", *flags), ("build", *flags)):
        matches(r"differs from dx.lock", hit(1, *args))
    assert output.read_bytes() == good, output


def package_wit_dependencies(root):
    root.mkdir()
    base = root / "base"
    left = root / "left"
    right = root / "right"
    app = root / "app"
    for package in (base, left, right, app):
        (package / "wit").mkdir(parents=True)
    put(base / "lib.dx", b'(library "base")')
    put(base / "wit/types.wit", b"package demo:base@1.0.0; interface types { type width = s32; }")
    for package in (left, right):
        put(package / "lib.dx", f'(library "{package.name}" (wit (depend base)) (depend base (path "../base")))'.encode())
        function = "read: func() -> width;" if package == left else ""
        world = "world provide { export types; }" if package == left else ""
        put(package / "wit/types.wit",
            (f"package demo:{package.name}@1.0.0; "
             f"interface types {{ use demo:base/types@1.0.0.{{width}}; {function} }} {world}").encode())
    stage = root / "stage"
    stage.mkdir()
    provider_wit = stage / "wit"
    (provider_wit / "deps").mkdir(parents=True)
    put(provider_wit / "types.wit", (left / "wit/types.wit").read_bytes())
    put(provider_wit / "deps/base.wit", (base / "wit/types.wit").read_bytes())
    core = exec_checked("wasm-tools", "parse", "-",
                        input=b'(module (func (export "demo:left/types@1.0.0#read") (result i32) i32.const 9))')
    embedded = exec_checked("wasm-tools", "component", "embed", "--world", "provide", provider_wit, "-", input=core)
    put(stage / "types.wasm", exec_checked("wasm-tools", "component", "new", "-", input=embedded))
    triple = "wasm32-unknown-unknown"
    inventory = stage / "artifacts.json"
    put(inventory, json.dumps({
        "format": "dx-artifacts-v1", "provider": {"target": "provide", "triple": triple,
                                                 "profile": "release", "id": "reference"},
        "files": [{"role": "component", "path": "types.wasm"}],
    }).encode())
    (left / "host/reference").mkdir(parents=True)
    put(left / "host/reference/provider.json", json.dumps({
        "id": "reference", "platform": "browser", "abi": "core", "features": [],
        "module": "demo:left/types@1.0.0",
        "functions": [{"name": "read", "grant": "read",
                       "signature": "() -> type width = type demo:base/types@1.0.0#width = s32"}],
    }).encode())
    put(app / "wit/api.wit", b"""package demo:app@1.0.0;
world api {
  use demo:left/types@1.0.0.{width};
  use demo:right/types@1.0.0.{width as limit};
  export answer: func(value: width) -> limit;
}
""")
    put(app / "answer.dx", b"(export/fn answer [(value i32/T)] i32/T (+ value 1))")
    declaration = '(library "app" (wit (depend left) (depend right)) ' \
        '(target api (component "answer.dx") (world "demo:app/api@1.0.0")) '
    manifest = app / "lib.dx"
    put(manifest, (declaration + '(depend left (path "../left")) (depend right (path "../right")))').encode())
    editable_manifest = manifest.read_text()
    run = launcher(app, os.environ)
    scope = ("--workspace", "..")
    index = (*scope, "--json", "--package-index")
    providers = (*scope, "--json", "--wit", "--provider-dependency", "left")
    target = (*scope, "--target", "api")
    run(0, "check", "lib.dx")
    editable = json.loads(run(0, "deps", *index))
    assert list(editable["packages"]) == ["app", "base", "left", "right"]
    assert editable["graph"]["libraries"][0]["witDependencies"] == ["left", "right"]
    assert editable["packages"]["app"]["worlds"] == ["demo:app/api@1.0.0"]
    assert editable["packages"]["left"]["interfaces"] == ["demo:left/types@1.0.0"]
    assert json.loads(run(0, "deps", *providers))["providers"] == ["reference"]
    report = run(0, "deps", *scope, "--json", "--wit")
    assert json.loads(report)["worlds"] == ["demo:app/api@1.0.0"]
    # Apple’s Bash can report the same transitive WIT packages without GNU checksums.
    portable = root / "portable tools"
    portable.mkdir()
    for name in ("bash", "cat", "cp", "mkdir", "mktemp", "rm", "wasm-tools", "wasmtime"):
        (portable / name).symlink_to(shutil.which(name))
    uncached = launcher(app, {**os.environ, "PATH": str(portable), "DX_CACHE_DIR": str(root / "empty cache")})
    assert uncached(0, "deps", *scope, "--json", "--wit") == report
    # Component targets also need a checksum for the compiler and the input reader.
    (portable / "shasum").symlink_to(shutil.which("shasum"))
    inspect = (*scope, "--json", "--target", "api")
    expected = run(0, "deps", *inspect)
    assert uncached(0, "deps", *inspect) == expected
    if sys.platform == "darwin" and shutil.which("openssl"):
        # Reuse the component record with the fallback tool for streamed inputs.
        trace = root / "streamed"
        put(portable / "openssl", b"""#!/bin/sh
echo digest >> "$WIT_LOG"
exec "$WIT_OPENSSL" "$@"
""", 0o700)
        hit = warm_launcher(portable, app, {
            **os.environ, "PATH": str(portable), "WIT_LOG": str(trace), "WIT_OPENSSL": shutil.which("openssl"),
        })
        assert hit(0, "deps", *inspect) == expected
        assert trace.is_file()
    output = app / "answer.component.wasm"
    run(0, "check", *target)
    run(0, "build", *target)
    original = output.read_bytes()
    assert exec_checked("wasmtime", "run", "--invoke", "answer(41)", output).strip() == b"42"
    manifest.write_text(editable_manifest.replace("(depend right))", "(depend left))"))
    matches(r"duplicate WIT dependency 'left'", run(1, "check", "lib.dx"))
    manifest.write_text(editable_manifest.replace("(depend right))", "(depend unknown))"))
    matches(r"expected a dependency named 'unknown'", run(1, "check", "lib.dx"))
    manifest.write_text(editable_manifest.replace(" (depend right))", ")"))
    matches(r"demo:right", run(1, "deps", *index))
    matches(r"demo:right", run(1, "build", *target))
    assert output.read_bytes() == original

    def pin(package):
        args = ("git", "-C", package, "-c", "user.name=Tests", "-c", "user.email=tests@example.invalid",
                "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false")
        exec_checked(*args, "init", "-q", "--template=")
        exec_checked(*args, "add", ".")
        exec_checked(*args, "commit", "-qm", "Contract")
        return exec_checked(*args, "rev-parse", "HEAD").decode("ascii").strip()

    base_commit = pin(base)
    deps = []
    for package in (left, right):
        (package / "lib.dx").write_text(
            f'(library "{package.name}" (wit (depend base)) (depend base (git "../base" "{base_commit}")))')
        deps.append(f'(depend {package.name} (git "../{package.name}" "{pin(package)}"))')
    manifest.write_text(declaration + '(allow-git "../base") ' + " ".join(deps) + ")")
    run(0, "fetch", *scope)
    for package in (base, left, right):
        package.rename(package.with_name(package.name + " offline"))
    locked = json.loads(run(0, "deps", *index))
    assert locked["packages"] == editable["packages"]
    locked_provider = json.loads(run(0, "deps", *providers))
    assert locked_provider["providers"] == ["reference"]
    pin = locked_provider["git"]
    assert pin["commit"] == next(node["git"]["commit"] for node in locked["graph"]["libraries"] if node["name"] == "left")
    run(0, "build", *scope, "--publish-pinned-provider", "left", "provide", triple, "release", "reference", inventory)
    key = hashlib.sha256("\0".join(pin[name] for name in ("repository", "commit", "digest")).encode()).hexdigest()
    published = app / "_build/dx-provider-artifacts" / key / "out/provide" / triple / "release/reference"
    saved = json.loads((published / "artifacts.json").read_bytes())
    assert saved["git"] == pin
    assert (published / saved["files"][0]["path"]).read_bytes() == (stage / "types.wasm").read_bytes()
    assert json.loads(run(0, "deps", *scope, "--json", "--wit"))["worlds"] == ["demo:app/api@1.0.0"]
    assert [entry["name"] for entry in locked["graph"]["libraries"] if "git" in entry] == ["base", "left", "right"]
    # The root workspace spells the target's directory as wit and the index can spell it as ./wit.
    assert run(0, "deps", "--json", "--wit", "--target", "api") == report
    run(0, "build", "--target", "api")
    assert output.read_bytes() == original
    run(0, "check", *target)
    run(0, "build", *target)
    assert output.read_bytes() == original
    files = json.loads((app / "dx.lock").read_bytes())["libraries"]
    cached = app / "_build/dx-deps" / files["base"]["digest"] / "wit/types.wit"
    cached.write_bytes(cached.read_bytes() + b"\n")
    matches(r"differs from dx.lock", run(1, "deps", *index))
    matches(r"differs from dx.lock", run(1, "build", *target))
    assert output.read_bytes() == original


def pinned_wit_directories(root):
    app = root / "app"
    provider = root / "provider"
    (app / "wit").mkdir(parents=True)
    for directory in ("wit", "interfaces/api", "interfaces/types", "interfaces/api/unused"):
        (provider / directory).mkdir(parents=True)
    put(app / "wit/root.wit", b"package demo:app@1.0.0; world root {}")
    put(provider / "wit/root.wit", b"package demo:contracts@1.0.0; world root {}")
    source = b"(export/fn answer [(value i32/T)] i32/T (+ value 1))"
    put(provider / "answer.dx", source)
    put(app / "answer.dx", source)
    put(provider / "lib.dx", b'''(library "contracts"
      (target schema (component "answer.dx")
        (world "demo:api/guest@1.0.0" (path "interfaces/api") (depend (path "interfaces/types")))))''')
    put(provider / "interfaces/api/world.wit", b"""package demo:api@1.0.0;
world guest {
  use demo:types/values@1.0.0.{count};
  import tick: func(value: count);
  export answer: func(value: count) -> s32;
}
""")
    put(provider / "interfaces/types/world.wit", b"package demo:types@1.0.0; interface values { type count = s32; }")
    put(provider / "interfaces/api/unused/unlisted.wit", b"unrelated")
    declaration = '''(library "app"
      (target run (component "answer.dx")
        (world "demo:api/guest@1.0.0" (from contracts (path "interfaces/api"))
          (depend contracts (path "interfaces/types"))))
      (depend contracts %s))'''
    manifest = app / "lib.dx"
    put(manifest, (declaration % '(path "../provider")').encode())
    run = launcher(app, os.environ)
    scope = ("--workspace", "..")
    target = (*scope, "--target", "run")
    inspect = (*scope, "--json", "--wit", "--target", "run")
    bindings = (*scope, "--wit", "--target", "run", "--import-declarations")
    index = (*scope, "--json", "--package-index")
    output = app / "answer.component.wasm"
    editable = run(0, "deps", *inspect)
    declarations = run(0, "deps", *bindings)
    assert [line for line in declarations.splitlines() if line.startswith("(export/import/fn ")] == [
        '(export/import/fn root--tick "$root" "tick" [i32/T] unit/T)',
    ], declarations
    editable_index = json.loads(run(0, "deps", *index))["packages"]
    expected_target = {"world": "demo:api/guest@1.0.0", "contract": {
        "package": "demo:api@1.0.0", "interfaces": [], "worlds": ["demo:api/guest@1.0.0"],
    }}
    assert editable_index["app"]["targets"] == {"run": expected_target}
    assert editable_index["contracts"]["targets"] == {"schema": expected_target}
    assert editable_index["contracts"]["package"] == "demo:contracts@1.0.0"
    run(0, "build", *target)
    binary = output.read_bytes()
    git = ("git", "-C", provider, "-c", "user.name=Tests", "-c", "user.email=tests@example.invalid",
           "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false")
    exec_checked(*git, "init", "-q", "--template=")
    exec_checked(*git, "add", ".")
    exec_checked(*git, "commit", "-qm", "Selected WIT directories")
    revision = exec_checked(*git, "rev-parse", "HEAD").decode("ascii").strip()
    manifest.write_text(declaration % f'(git "../provider" "{revision}")')
    run(0, "fetch", *scope)
    lockfile = app / "dx.lock"
    original_lock = lockfile.read_bytes()
    pin = json.loads(original_lock)["libraries"]["contracts"]
    assert pin["files"] == ["answer.dx", "interfaces/api/world.wit", "interfaces/types/world.wit", "lib.dx", "wit/root.wit"]
    run(0, "fetch", *scope, "--locked")
    assert lockfile.read_bytes() == original_lock
    provider.rename(root / "offline")
    cache = app / "_build/dx-deps" / pin["digest"]
    saved = root / "saved snapshots"
    put(cache / "interfaces/api/extra.wit", b"unlisted in the source")
    run(0, "fetch", *scope, "--locked", "--export", str(saved))
    assert not (saved / pin["digest"] / "interfaces/api/extra.wit").exists()
    cache.parent.rename(root / "original snapshots")
    put(saved / pin["digest"] / "interfaces/api/extra.wit", b"not part of the lock")
    run(0, "fetch", *scope, "--locked", "--from", str(saved))
    assert lockfile.read_bytes() == original_lock and not (cache / "interfaces/api/extra.wit").exists()
    put(cache / "interfaces/api/extra.wit", b"not part of the lock")
    assert run(0, "deps", *inspect) == editable
    assert run(0, "deps", *bindings) == declarations
    assert json.loads(run(0, "deps", *index))["packages"] == editable_index
    run(0, "check", *target)
    run(0, "build", *target)
    assert output.read_bytes() == binary
    assert exec_checked("wasmtime", "run", "--invoke", "answer(41)", output).strip() == b"42"
    (cache / "interfaces/api/unused").mkdir()
    put(cache / "interfaces/api/unused/world.wit", (cache / "interfaces/api/world.wit").read_bytes())
    locked_manifest = manifest.read_text()
    manifest.write_text(locked_manifest.replace(
        '(depend contracts (git',
        '(target second (component "answer.dx") '
        '(world "demo:api/guest@1.0.0" (from contracts (path "interfaces/api")))) '
        '(depend contracts (git'))
    matches(r"demo:types", run(1, "deps", *index))
    manifest.write_text(locked_manifest.replace("demo:api/guest@1.0.0", "demo:api/missing@1.0.0"))
    matches(r"Target run: expected WIT world demo:api/missing@1.0.0", run(1, "deps", *index))
    manifest.write_text(locked_manifest.replace('(path "interfaces/api")', '(path "interfaces/api/unused")'))
    matches(r"No locked WIT files", run(1, "deps", *inspect))
    matches(r"No locked WIT files", run(1, "deps", *index))
    manifest.write_text(locked_manifest)
    cached = cache / "interfaces/types/world.wit"
    cached.write_bytes(cached.read_bytes() + b"\n")
    matches(r"differs from dx.lock", run(1, "deps", *inspect))
    matches(r"differs from dx.lock", run(1, "deps", *bindings))
    matches(r"differs from dx.lock", run(1, "deps", *index))
    matches(r"differs from dx.lock", run(1, "build", *target))
    assert output.read_bytes() == binary


def scalar_import_declarations(root):
    root.mkdir()
    (root / "wit").mkdir()
    (root / "first").mkdir()
    (root / "second").mkdir()
    put(root / "lib.dx", b'''(library "scalar"
      (target guest (component "guest.dx")
        (world "demo:scalar/guest@1.0.0" (depend (path "first")) (depend (path "second"))))
      (target unsupported (component "missing.dx")
        (world "demo:scalar/unsupported@1.0.0" (depend (path "first")) (depend (path "second")))))''')
    put(root / "first/api.wit", b'''package demo:metrics@1.2.3;
      interface verify {
        type small = u8;
        both: func(sample: small, position: s16, ordinal: u32, ticks: u64, ratio: f32, time: f64, enabled: bool) -> bool;
      }''')
    put(root / "second/api.wit", b'''package demo:metrics@2.0.0;
      interface verify { both: func() -> bool; }''')
    put(root / "wit/guest.wit", b'''package demo:scalar@1.0.0;
      world guest {
        import demo:metrics/verify@2.0.0;
        import demo:metrics/verify@1.2.3;
        import local: interface { echo: func(value: char) -> char; }
        import tick: func(ticks: s64);
        export answer: func(sample: u8, position: s16, ordinal: u32, ticks: u64,
          ratio: f32, time: f64, enabled: bool, letter: char) -> bool;
      }
      world unsupported {
        include guest;
        import non-scalar: func(value: stream<future<u16>>);
      }''')
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    flags = ("--wit", "--target", "guest", "--import-declarations")
    generated = run(0, "deps", *flags)
    declarations = [line for line in generated.splitlines() if line.startswith("(export/import/fn ")]
    assert declarations == [
        '(export/import/fn root--tick "$root" "tick" [i64/T] unit/T)',
        '(export/import/fn verify--both--1 "demo:metrics/verify@1.2.3" "both" [i32/T i32/T i32/T i64/T f32/T f64/T bool/T] bool/T)',
        '(export/import/fn verify--both--2 "demo:metrics/verify@2.0.0" "both" [] bool/T)',
        '(export/import/fn local--echo "local" "echo" [i32/T] i32/T)',
    ], generated
    assert run(0, "deps", *flags) == generated
    assert '$root#non-scalar: unsupported WIT stream element' in run(
        1, "deps", "--wit", "--target", "unsupported", "--import-declarations")
    run(2, "deps", "--json", *flags)
    put(root / "import.dx", generated.encode())
    run(0, "fmt", "--check", "import.dx")
    put(root / "guest.dx", b'''(import import)
(export/fn answer [(sample i32/T) (position i32/T) (ordinal i32/T) (ticks i64/T)
  (ratio f32/T) (time f64/T) (enabled bool/T) (letter i32/T)] bool/T
  (do
    (import/root--tick ticks)
    (and (= (import/local--echo letter) letter)
      (import/verify--both--1 sample position ordinal ticks ratio time enabled)
      (import/verify--both--2))))''')
    binary = root / "guest.wasm"
    run(0, "build", "--target", "guest", "-o", binary)
    graph = json.loads(exec_checked("wasm-tools", "component", "wit", "--json", binary))
    imports = graph["worlds"][0]["imports"]
    modules = {(graph["packages"][item["package"]]["name"], item["name"])
               for entry in imports.values() if "interface" in entry
               for item in [graph["interfaces"][entry["interface"]["id"]]] if item["name"] is not None}
    assert modules == {("demo:metrics@1.2.3", "verify"), ("demo:metrics@2.0.0", "verify")}, imports
    assert "local" in imports and "tick" in imports, imports


def scalar_export_adapters(root):
    (root / "wit").mkdir(parents=True)
    (root / "impl").mkdir()
    put(root / "lib.dx", b'''(library "adapter"
      (target guest (component "adapter.dx") (world "demo:adapter/guest@1.2.3"))
      (target complex (component "complex.dx") (world "demo:adapter/complex@1.2.3")))''')
    put(root / "wit/api.wit", b'''package demo:adapter@1.2.3;
      interface metrics {
        twice: func(value: f64) -> f64;
      }
      world guest {
        export metrics;
        export answer: func(value: bool, limit: u64) -> bool;
        export signal: func(value: bool);
      }
      world complex {
        export show: func(value: stream<future<u16>>);
      }''')
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    flags = ("--wit", "--target", "guest", "--export-adapters", "impl/logic")
    source = run(0, "deps", *flags)
    assert run(0, "deps", *flags) == source
    assert '(module/exports explicit)' in source
    assert '(import impl/logic :as wit-implementation)' in source
    assert '(export "answer" root--answer)' in source
    assert '(export/values "signal" root--signal)' in source
    assert '(export "demo:adapter/metrics@1.2.3#twice" metrics--twice)' in source
    assert '(import impl/logic-2 :as wit-implementation)' in run(0, "deps", *flags[:-1], "impl/logic-2")
    assert 'Expected a dX implementation module name' in run(
        1, "deps", *flags[:-1], "impl/(logic)")
    assert 'Expected a dX implementation module name' in run(1, "deps", *flags[:-1], "../logic")
    assert '$root#show: unsupported WIT stream element' in run(
        1, "deps", "--wit", "--target", "complex", "--export-adapters", "impl/logic")
    run(2, "deps", *flags[:-1])
    put(root / "adapter.dx", source.encode())
    run(0, "fmt", "--check", "adapter.dx")
    logic = root / "impl/logic.dx"
    implementation = b'''(export/fn root--answer [(value bool/T) (limit i64/T)] bool/T
  (and value (i64/< (i64/from-i32 0) limit)))
(export/fn root--signal [(value bool/T)] unit/T (if value (trap) ()))
(export/fn metrics--twice [(value f64/T)] f64/T (f64/+ value value))'''
    put(logic, implementation)
    binary = root / "guest.wasm"
    run(0, "build", "--target", "guest", "-o", binary)
    graph = json.loads(exec_checked("wasm-tools", "component", "wit", "--json", binary))
    exports = graph["worlds"][0]["exports"]
    named, = [graph["interfaces"][entry["interface"]["id"]] for entry in exports.values() if "interface" in entry]
    assert named["name"] == "metrics" and graph["packages"][named["package"]]["name"] == "demo:adapter@1.2.3"
    twice = named["functions"]["twice"]
    assert twice["params"] == [{"name": "value", "type": "f64"}] and twice["result"] == "f64"
    assert exec_checked("wasmtime", "run", "--invoke", "answer(true, 4294967296)", binary).strip() == b"true"
    assert exec_checked("wasmtime", "run", "--invoke", "answer(false, 4294967296)", binary).strip() == b"false"
    assert exec_checked("wasmtime", "run", "--invoke", "signal(false)", binary).strip() == b"()"
    original = binary.read_bytes()
    logic.write_bytes(implementation.replace(
        b"[(value bool/T) (limit i64/T)] bool/T\n  (and value",
        b"[(value i32/T) (limit i64/T)] bool/T\n  (and (= value 1)"))
    mismatch = run(1, "build", "--target", "guest", "-o", binary)
    assert "i32/T" in mismatch and "bool/T" in mismatch, mismatch
    logic.write_bytes(implementation.replace(b"unit/T (if value (trap) ())", b"i32/T (if value 1 0)"))
    mismatch = run(1, "build", "--target", "guest", "-o", binary)
    assert "unit/T" in mismatch and "i32/T" in mismatch, mismatch
    assert binary.read_bytes() == original


def enum_adapters(root):
    (root / "wit").mkdir(parents=True)
    (root / "host/turn").mkdir(parents=True)
    (root / "stage").mkdir()
    put(root / "lib.dx", b'''(library "enum-adapters"
      (target guest (component "adapter.dx") (world "demo:enums/guest@1.0.0"))
      (target provider (component "service.dx") (world "demo:enums/provider@1.0.0")))''')
    put(root / "wit/api.wit", b'''package demo:enums@1.0.0;
      interface channel {
        enum mode { idle, ready, done }
        rotate: func(value: mode) -> mode;
      }
      interface relay {
        use channel.{mode};
        answer: func(value: mode) -> mode;
      }
      world guest {
        use channel.{mode as state};
        import channel;
        export relay;
        export answer: func(value: state) -> state;
      }
      world provider { export channel; }''')
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    guest = ("--wit", "--target", "guest")
    provider = ("--wit", "--target", "provider")
    types = run(0, "deps", *guest, "--type-declarations")
    assert run(0, "deps", *provider, "--type-declarations").split("\n\n", 1)[1] in types
    assert types.count("(export/enum enum--mode (case-idle) (case-ready) (case-done) :derive [equal/Eq hash/Hash])") == 1, types
    put(root / "wit-type.dx", types.encode())
    put(root / "incoming.dx", run(0, "deps", *guest, "--import-declarations").encode())
    put(root / "adapter.dx", run(0, "deps", *guest, "--export-adapters", "logic").encode())
    put(root / "service.dx", run(0, "deps", *provider, "--export-adapters", "rotation").encode())
    run(0, "fmt", "--check", "wit-type.dx", "incoming.dx", "adapter.dx", "service.dx")
    put(root / "logic.dx", b'''(import wit-type)
(import incoming)
(export/fn relay--answer [(value wit-type/enum--mode)] wit-type/enum--mode
  (incoming/channel--rotate value))
(export/fn root--answer [(value wit-type/enum--mode)] wit-type/enum--mode
  (relay--answer value))''')
    put(root / "rotation.dx", b'''(import wit-type)
(export/fn channel--rotate [(value wit-type/enum--mode)] wit-type/enum--mode
  (match value
    ((case-idle) (variant _ case-ready))
    ((case-ready) (variant _ case-done))
    ((case-done) (variant _ case-idle))))''')
    triple = "wasm32-unknown-unknown"
    signature = "enum mode { idle, ready, done }"
    put(root / "host/turn/provider.json", json.dumps({
        "id": "turn", "module": "demo:enums/channel@1.0.0", "platform": "linux-x86-64",
        "abi": "component", "features": [],
        "functions": [{"name": "rotate", "signature": f"(value: {signature}) -> {signature}", "grant": "rotate"}],
    }).encode())
    inventory = root / "stage/artifacts.json"
    put(inventory, json.dumps({
        "format": "dx-artifacts-v1",
        "provider": {"target": "guest", "triple": triple, "profile": "release", "id": "turn"},
        "files": [{"role": "component", "path": "channel.wasm"}],
    }).encode())
    run(0, "build", "--target", "provider", "-o", root / "stage/channel.wasm")
    run(0, "build", "--target", "guest", "--publish-provider", triple, "release", "turn", inventory)
    binary = root / "composed.wasm"
    run(0, "build", "--target", "guest", "--compose-providers", "linux-x86-64", triple, "release",
        "--grant", "rotate", "-o", binary)
    for before, after in (("idle", "ready"), ("ready", "done"), ("done", "idle")):
        assert exec_checked("wasmtime", "run", "--invoke", f"answer({before})", binary).strip() == after.encode()
    report = json.loads(run(0, "deps", "--json", "--target", "guest", "--resolve", "linux-x86-64", "component",
                            "--artifacts", triple, "release", "--composition-plan", "--discover-providers", "--grant", "rotate"))
    binding, = report["composition"]["typeBindings"]
    assert binding == {"consumer": None, "alias": "state", "interface": "demo:enums/channel@1.0.0",
                       "typeName": "mode", "provider": "turn", "artifact": report["artifacts"][0]["files"][0]["path"]}
    wrapper = exec_checked("wasm-tools", "print", binary).decode()
    assert not re.search(r'^  \(import ', wrapper, re.MULTILINE), wrapper
    public = re.search(r'^  \(export \(;(\d+);\) "state" \(type \d+\)\)', wrapper, re.MULTILINE)
    assert public, wrapper
    matches(rf'(?m)^  \(type \(;\d+;\) \(func \(param "value" {public[1]}\) \(result {public[1]}\)\)\)', wrapper)
    recorded = root / "plan.json"
    put(recorded, json.dumps(report).encode())
    compose = ("--target", "guest", "--compose-providers", "linux-x86-64", triple, "release", "--grant", "rotate")
    run(0, "build", *compose, "--verify-plan", recorded, "-o", binary)
    previous = binary.read_bytes()
    binding["interface"] = "demo:enums/channel@1.0.1"
    recorded.write_text(json.dumps(report))
    assert "Composition plan differs" in run(1, "build", *compose, "--verify-plan", recorded, "-o", binary)
    assert binary.read_bytes() == previous

    run(0, "build", "--module", "--target", "guest")
    core = (root / "adapter.core.wasm").read_bytes()
    image = "".join(f"\\{byte:02x}" for byte in core)
    wast = root / "invalid-ordinal.wast"
    put(wast, f'''(module $host
  (global $ordinal (mut i32) (i32.const 0))
  (func (export "rotate") (param i32) (result i32) global.get $ordinal)
  (func (export "return-invalid-ordinal") i32.const 3 global.set $ordinal))
(register "demo:enums/channel@1.0.0" $host)
(module binary "{image}")
(assert_return (invoke "demo:enums/relay@1.0.0#answer" (i32.const 1)) (i32.const 0))
(assert_trap (invoke "demo:enums/relay@1.0.0#answer" (i32.const 3)) "unreachable")
(assert_trap (invoke "demo:enums/relay@1.0.0#answer" (i32.const -1)) "unreachable")
(invoke $host "return-invalid-ordinal")
(assert_trap (invoke "demo:enums/relay@1.0.0#answer" (i32.const 0)) "unreachable")
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", wast)

    local = root / "local"
    (local / "wit").mkdir(parents=True)
    put(local / "lib.dx", b'''(library "local"
      (target guest (component "adapter.dx") (world "demo:local/guest@1.0.0")))''')
    put(local / "wit/api.wit", b'''package demo:local@1.0.0;
      world guest {
        enum mode { idle, ready, done }
        export answer: func(value: mode) -> mode;
      }''')
    generate = launcher(local, {**os.environ, "DX_CACHE_DIR": str(local / "cache")})
    put(local / "wit-type.dx", generate(0, "deps", *guest, "--type-declarations").encode())
    put(local / "adapter.dx", generate(0, "deps", *guest, "--export-adapters", "logic").encode())
    put(local / "logic.dx", b'''(import wit-type)
(export/fn root--answer [(value wit-type/enum--mode)] wit-type/enum--mode
  (match value
    ((case-idle) (variant _ case-ready))
    ((case-ready) (variant _ case-done))
    ((case-done) (variant _ case-idle))))''')
    local_binary = local / "guest.wasm"
    generate(0, "build", "--target", "guest", "-o", local_binary)
    for before, after in (("idle", "ready"), ("ready", "done"), ("done", "idle")):
        assert exec_checked("wasmtime", "run", "--invoke", f"answer({before})", local_binary).strip() == after.encode()
    enum_sizes(root / "sizes")


# Enums decode with a match up to eight cases and with a shared list from nine onward.
def enum_sizes(root):
    (root / "wit").mkdir(parents=True)
    sizes = (1, 8, 9, 40)
    put(root / "lib.dx", b'''(library "sizes" (target guest (component "adapter.dx") (world "demo:sizes/guest@1.0.0")))''')
    put(root / "wit/api.wit", ("package demo:sizes@1.0.0;\nworld guest {\n" + "".join(
        f"enum size{n} {{ {', '.join(f'c{at}' for at in range(n))} }}\n"
        f"export pass{n}: func(value: size{n}) -> size{n};\nexport last{n}: func(value: size{n}) -> bool;\n"
        for n in sizes) + "}").encode())
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    guest = ("deps", "--wit", "--target", "guest")
    types = run(0, *guest, "--type-declarations")
    assert [n for n in sizes if f"cases--size{n} " in types] == [9, 40], types
    put(root / "wit-type.dx", types.encode())
    put(root / "adapter.dx", run(0, *guest, "--export-adapters", "logic").encode())
    run(0, "fmt", "--check", "wit-type.dx", "adapter.dx")
    put(root / "logic.dx", ("(import wit-type)\n" + "".join(
        f"(export/fn root--pass{n} [(value wit-type/enum--size{n})] wit-type/enum--size{n} value)\n"
        f"(export/fn root--last{n} [(value wit-type/enum--size{n})] bool/T\n"
        f"  (match value ((case-c{n - 1}) true){' (_ false)' if n > 1 else ''}))\n" for n in sizes)).encode())
    run(0, "build", "--module", "--target", "guest")
    image = "".join(f"\\{byte:02x}" for byte in (root / "adapter.core.wasm").read_bytes())
    lines = [f'(module binary "{image}")']
    for n in sizes:
        for at in range(n):
            lines.append(f'(assert_return (invoke "pass{n}" (i32.const {at})) (i32.const {at}))')
            lines.append(f'(assert_return (invoke "last{n}" (i32.const {at})) (i32.const {int(at == n - 1)}))')
        reason = "unreachable" if n < 9 else "out of bounds array access"
        for bad in (n, -1, -2147483648):
            lines.append(f'(assert_trap (invoke "pass{n}" (i32.const {bad})) "{reason}")')
    put(root / "sizes.wast", "\n".join(lines).encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", root / "sizes.wast")


def flags_adapters(root):
    (root / "wit").mkdir(parents=True)
    (root / "host/permissions").mkdir(parents=True)
    (root / "stage").mkdir()
    put(root / "lib.dx", b'''(library "permissions"
      (target guest (component "adapter.dx") (world "demo:permissions/guest@1.0.0"))
      (target provider (component "service.dx") (world "demo:permissions/provider@1.0.0")))''')
    wide = ", ".join(f"flag-a{index}" for index in range(32))
    put(root / "wit/api.wit", f'''package demo:permissions@1.0.0;
      interface access {{
        flags mode {{ read, write, audit }}
        flags wide-mode {{ {wide} }}
        check: func(value: mode) -> mode;
        wide: func(value: wide-mode) -> wide-mode;
      }}
      world guest {{
        use access.{{mode, wide-mode}};
        import access;
        export answer: func(value: mode) -> mode;
        export wide-answer: func(value: wide-mode) -> wide-mode;
      }}
      world provider {{ export access; }}'''.encode())
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    guest = ("--wit", "--target", "guest")
    provider = ("--wit", "--target", "provider")
    types = run(0, "deps", *guest, "--type-declarations")
    assert run(0, "deps", *provider, "--type-declarations").split("\n\n", 1)[1] in types
    put(root / "wit-type.dx", types.encode())
    put(root / "incoming.dx", run(0, "deps", *guest, "--import-declarations").encode())
    put(root / "adapter.dx", run(0, "deps", *guest, "--export-adapters", "logic").encode())
    put(root / "service.dx", run(0, "deps", *provider, "--export-adapters", "permissions").encode())
    run(0, "fmt", "--check", "wit-type.dx", "incoming.dx", "adapter.dx", "service.dx")
    put(root / "logic.dx", b'''(import wit-type)
(import incoming)
(export/fn root--answer [(value wit-type/flags--mode)] wit-type/flags--mode
  (let checked (incoming/access--check value)
    (if (wit-type/has--mode checked (variant _ flag-write))
      (wit-type/union--mode checked (wit-type/singleton--mode (variant _ flag-read)))
      checked)))
(export/fn root--wide-answer [(value wit-type/flags--wide-mode)] wit-type/flags--wide-mode
  (incoming/access--wide (wit-type/union--wide-mode value (wit-type/empty--wide-mode))))''')
    put(root / "permissions.dx", b'''(import wit-type)
(export/fn access--check [(value wit-type/flags--mode)] wit-type/flags--mode value)
(export/fn access--wide [(value wit-type/flags--wide-mode)] wit-type/flags--wide-mode value)''')
    module = "demo:permissions/access@1.0.0"
    triple = "wasm32-unknown-unknown"
    put(root / "host/permissions/provider.json", json.dumps({
        "id": "permissions", "module": module, "platform": "linux-x86-64", "abi": "component", "features": [],
        "functions": [{"name": label, "signature": f"(value: flags {name} {{ {members} }}) -> flags {name} {{ {members} }}",
                       "grant": "permissions"} for label, name, members in
                      [("check", "mode", "read, write, audit"), ("wide", "wide-mode", wide)]],
    }).encode())
    inventory = root / "stage/artifacts.json"
    put(inventory, json.dumps({
        "format": "dx-artifacts-v1",
        "provider": {"target": "guest", "triple": triple, "profile": "release", "id": "permissions"},
        "files": [{"role": "component", "path": "permissions.wasm"}],
    }).encode())
    run(0, "build", "--target", "provider", "-o", root / "stage/permissions.wasm")
    run(0, "build", "--target", "guest", "--publish-provider", triple, "release", "permissions", inventory)
    binary = root / "composed.wasm"
    run(0, "build", "--target", "guest", "--compose-providers", "linux-x86-64", triple, "release",
        "--grant", "permissions", "-o", binary)
    for function, before, after in [("answer", "{}", "{}"), ("answer", "{audit}", "{audit}"),
                                     ("answer", "{write, audit}", "{read, write, audit}"),
                                     ("wide-answer", "{flag-a0, flag-a31}", "{flag-a0, flag-a31}")]:
        result = exec_checked("wasmtime", "run", "--invoke", f"{function}({before})", binary).decode().strip()
        assert result.replace(" ", "") == after.replace(" ", ""), result

    run(0, "build", "--module", "--target", "guest")
    image = "".join(f"\\{byte:02x}" for byte in (root / "adapter.core.wasm").read_bytes())
    wast = root / "invalid-bits.wast"
    put(wast, f'''(module $host
  (global $invalid (mut i32) (i32.const 0))
  (func (export "check") (param i32) (result i32) local.get 0 global.get $invalid i32.or)
  (func (export "wide") (param i32) (result i32) local.get 0)
  (func (export "return-invalid-bits") i32.const 8 global.set $invalid))
(register "{module}" $host)
(module binary "{image}")
(assert_return (invoke "answer" (i32.const 2)) (i32.const 3))
(assert_return (invoke "wide-answer" (i32.const -2147483647)) (i32.const -2147483647))
(assert_trap (invoke "answer" (i32.const 8)) "unreachable")
(assert_trap (invoke "answer" (i32.const -1)) "unreachable")
(invoke $host "return-invalid-bits")
(assert_trap (invoke "answer" (i32.const 0)) "unreachable")
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", wast)


def record_adapters(root):
    (root / "wit").mkdir(parents=True)
    (root / "host/packet").mkdir(parents=True)
    (root / "stage").mkdir()
    put(root / "lib.dx", b'''(library "packets"
      (target guest (component "adapter.dx") (world "demo:packets/guest@1.0.0"))
      (target provider (component "service.dx") (world "demo:packets/provider@1.0.0")))''')
    put(root / "wit/api.wit", b'''package demo:packets@1.0.0;
      interface reader {
        enum mode { idle, ready }
        record stamp { active: bool, large: u64, mode: mode }
        record packet { left: u32, stamp: stamp, right: u32 }
        inspect: func(value: packet) -> u32;
      }
      world guest {
        use reader.{packet as request};
        import reader;
        export answer: func(prefix: u32, value: request, suffix: u32) -> u32;
        export dx-type-a0: func() -> u32;
      }
      world provider { export reader; }''')
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    guest = ("--wit", "--target", "guest")
    provider = ("--wit", "--target", "provider")
    types = run(0, "deps", *guest, "--type-declarations")
    assert run(0, "deps", *provider, "--type-declarations").split("\n\n", 1)[1] in types
    assert types.count("(export/struct record--packet ") == 1 and "record--request" not in types, types
    put(root / "wit-type.dx", types.encode())
    put(root / "incoming.dx", run(0, "deps", *guest, "--import-declarations").encode())
    put(root / "adapter.dx", run(0, "deps", *guest, "--export-adapters", "logic").encode())
    put(root / "service.dx", run(0, "deps", *provider, "--export-adapters", "packets").encode())
    run(0, "fmt", "--check", "wit-type.dx", "incoming.dx", "adapter.dx", "service.dx")
    put(root / "logic.dx", b'''(import wit-type)
(import incoming)
(export/fn root--answer [(prefix i32/T) (value wit-type/record--packet) (suffix i32/T)] i32/T
  (+ (* prefix 1000) (+ (incoming/reader--inspect value) suffix)))
(export/fn root--dx-type-a0 [] i32/T 73)''')
    put(root / "packets.dx", b'''(import wit-type)
(export/fn reader--inspect [(value wit-type/record--packet)] i32/T
  (let/* [
    (stamp (get value stamp))
    (ready (match (get stamp mode) ((case-ready) true) (_ false)))
    (bonus (if (and (get stamp active) (i64/= (get stamp large) (i64/literal "4294967299")) ready) 7 0))]
    (+ (* (get value left) 100) (+ (get value right) bonus))))''')
    module = "demo:packets/reader@1.0.0"
    triple = "wasm32-unknown-unknown"
    signature = ("(value: record packet { left: u32, stamp: record stamp { active: bool, large: u64, "
                 "mode: enum mode { idle, ready } }, right: u32 }) -> u32")
    put(root / "host/packet/provider.json", json.dumps({
        "id": "packet", "module": module, "platform": "linux-x86-64", "abi": "component", "features": [],
        "functions": [{"name": "inspect", "signature": signature, "grant": "inspect"}],
    }).encode())
    inventory = root / "stage/artifacts.json"
    put(inventory, json.dumps({
        "format": "dx-artifacts-v1",
        "provider": {"target": "guest", "triple": triple, "profile": "release", "id": "packet"},
        "files": [{"role": "component", "path": "packet.wasm"}],
    }).encode())
    run(0, "build", "--target", "provider", "-o", root / "stage/packet.wasm")
    run(0, "build", "--target", "guest", "--publish-provider", triple, "release", "packet", inventory)
    binary = root / "composed.wasm"
    run(0, "build", "--target", "guest", "--compose-providers", "linux-x86-64", triple, "release",
        "--grant", "inspect", "-o", binary)
    for mode, expected in (("ready", b"3219"), ("idle", b"3212")):
        arguments = f"3, {{right: 9, stamp: {{mode: {mode}, large: 4294967299, active: true}}, left: 2}}, 3"
        assert exec_checked("wasmtime", "run", "--invoke", f"answer({arguments})", binary).strip() == expected
    assert exec_checked("wasmtime", "run", "--invoke", "dx-type-a0()", binary).strip() == b"73"

    limits = root / "limits"
    (limits / "wit").mkdir(parents=True)
    generate = launcher(limits, {**os.environ, "DX_CACHE_DIR": str(limits / "cache")})
    put(limits / "lib.dx", b'''(library "limits"
      (target guest (component "adapter.dx") (world "demo:limits/guest@1.0.0")))''')
    fields = ", ".join(f"field-a{index}: u32" for index in range(15))
    contract = limits / "wit/api.wit"
    wit = (f"package demo:limits@1.0.0; world guest {{ record packet {{ {fields} }} "
           "export total: func(packet: packet, tail: u32) -> u32; }")
    put(contract, wit.encode())
    put(limits / "wit-type.dx", generate(0, "deps", *guest, "--type-declarations").encode())
    put(limits / "adapter.dx", generate(0, "deps", *guest, "--export-adapters", "logic").encode())
    put(limits / "logic.dx", b'''(import wit-type)
(export/fn root--total [(packet wit-type/record--packet) (tail i32/T)] i32/T
  (+ (get packet field-a0) (+ (* 10 (get packet field-a14)) tail)))''')
    limit_binary = limits / "guest.wasm"
    generate(0, "build", "--target", "guest", "-o", limit_binary)
    values = ", ".join(f"field-a{index}: {index + 1}" for index in reversed(range(15)))
    assert exec_checked("wasmtime", "run", "--invoke", f"total({{{values}}}, 2)", limit_binary).strip() == b"153"
    contract.write_text(wit.replace("tail: u32", "tail: u32, overflow: u32"))
    (limits / "wit-type.dx").write_text(generate(0, "deps", *guest, "--type-declarations"))
    (limits / "adapter.dx").write_text(generate(0, "deps", *guest, "--export-adapters", "logic"))
    (limits / "logic.dx").write_text('''(import wit-type)
(export/fn root--total [(packet wit-type/record--packet) (tail i32/T) (overflow i32/T)] i32/T
  (+ (get packet field-a0) (+ (* 10 (get packet field-a14)) (+ tail overflow))))''')
    generate(0, "fmt", "--check", "wit-type.dx", "adapter.dx")
    generate(0, "build", "--target", "guest", "-o", limit_binary)
    assert exec_checked("wasmtime", "run", "--invoke", f"total({{{values}}}, 2, 7)", limit_binary).strip() == b"160"


def record_result_adapters(root):
    (root / "wit").mkdir(parents=True)
    (root / "host/output").mkdir(parents=True)
    (root / "host/sink").mkdir()
    (root / "stage").mkdir()
    put(root / "lib.dx", b'''(library "records"
      (target direct (component "direct.dx") (world "demo:records/direct@1.0.0"))
      (target guest (component "guest.dx") (world "demo:records/guest@1.0.0"))
      (target provider (component "service.dx") (world "demo:records/provider@1.0.0")))''')
    fields = ", ".join(f"byte-a{index}: u8" for index in range(13))
    put(root / "wit/api.wit", f'''package demo:records@1.0.0;
      interface output {{
        enum mode {{ idle, ready }}
        flags access {{ first, second, third, fourth, fifth, sixth, seventh, eighth, ninth }}
        record stamp {{ wide: u64, active: bool }}
        record packet {{ marker: u8, mode: mode, access: access, stamp: stamp,
                         code: u16, fraction: f32, ratio: f64, delta: s8 }}
        record single {{ count: u16 }}
        record wide-block {{ active: bool, wide: u64, tag: u16, {fields} }}
        many: func(marker: u8) -> packet;
        again: func(marker: u8) -> packet;
        one: func() -> single;
        wide: func(payload: wide-block, extra: u32) -> packet;
        wide-count: func(payload: wide-block, extra: u32) -> single;
      }}
      interface sink {{
        record summary {{ marker: u32, sample: u64, delta: s16, enabled: bool }}
        pass: func() -> summary;
      }}
      world direct {{
        record tiny {{ number: u16 }}
        record leaf {{ code: tiny }}
        export one: func() -> leaf;
      }}
      world guest {{ import output; import sink; export check: func() -> u32; }}
      world bridge {{ import output; export sink; }}
      world provider {{ export output; }}'''.encode())
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    direct = ("--wit", "--target", "direct")
    provider = ("--wit", "--target", "provider")
    # Each world emits the declarations used by its own entry, so merge the disjoint direct type definitions.
    one_types = run(0, "deps", *direct, "--type-declarations")
    shared = run(0, "deps", *provider, "--type-declarations")
    put(root / "wit-type.dx", (shared + one_types.split("\n\n", 1)[1]).encode())
    put(root / "direct.dx", run(0, "deps", *direct, "--export-adapters", "logic").encode())
    put(root / "service.dx", run(0, "deps", *provider, "--export-adapters", "logic").encode())
    run(0, "fmt", "--check", "wit-type.dx", "direct.dx", "service.dx")
    direct_source = (root / "direct.dx").read_text()
    assert '(export "memory"' not in direct_source and "cabi_post_" not in direct_source, direct_source
    put(root / "logic.dx", b'''(import wit-type)
(export/fn root--one [] wit-type/record--leaf
  (new wit-type/record--leaf (new wit-type/record--tiny 50000)))
(export/fn output--many [(marker i32/T)] wit-type/record--packet
  (new wit-type/record--packet marker (variant _ case-ready)
    (wit-type/union--access (wit-type/singleton--access (variant _ flag-first))
      (wit-type/singleton--access (variant _ flag-ninth)))
    (new wit-type/record--stamp (i64/literal "4294967299") true)
    50001 (f32/literal "1.25") (f64/literal -2.5) -7))
(export/fn output--again [(marker i32/T)] wit-type/record--packet (output--many marker))
(export/fn output--one [] wit-type/record--single (new wit-type/record--single 50000))
(export/fn output--wide [(payload wit-type/record--wide-block) (extra i32/T)] wit-type/record--packet
  (if (and (get payload active) (i64/= (get payload wide) (i64/literal "4294967299")))
    (output--many (+ extra (+ (get payload tag) (+ (get payload byte-a0) (get payload byte-a12)))))
    (trap)))
(export/fn output--wide-count [(payload wit-type/record--wide-block) (extra i32/T)] wit-type/record--single
  (new wit-type/record--single (get (output--wide payload extra) marker)))''')
    direct_binary = root / "direct.wasm"
    run(0, "build", "--target", "direct", "-o", direct_binary)
    assert exec_checked("wasmtime", "run", "--invoke", "one()", direct_binary).strip().replace(b" ", b"") == b"{code:{number:50000}}"

    module = "demo:records/output@1.0.0"
    triple = "wasm32-unknown-unknown"
    signature = ("(marker: u8) -> record packet { marker: u8, mode: enum mode { idle, ready }, "
                 "access: flags access { first, second, third, fourth, fifth, sixth, seventh, eighth, ninth }, "
                 "stamp: record stamp { wide: u64, active: bool }, code: u16, fraction: f32, ratio: f64, delta: s8 }")
    wide_input = f"(payload: record wide-block {{ active: bool, wide: u64, tag: u16, {fields} }}, extra: u32)"
    put(root / "host/output/provider.json", json.dumps({
        "id": "output", "module": module, "platform": "linux-x86-64", "abi": "component", "features": [],
        "functions": [{"name": name, "signature": signature, "grant": "output"} for name in ("many", "again")] + [
            {"name": "one", "signature": "() -> record single { count: u16 }", "grant": "output"},
            {"name": "wide", "signature": wide_input + " -> " + signature.split(" -> ", 1)[1], "grant": "output"},
            {"name": "wide-count", "signature": wide_input + " -> record single { count: u16 }", "grant": "output"},
        ],
    }).encode())
    sink_module = "demo:records/sink@1.0.0"
    put(root / "host/sink/provider.json", json.dumps({
        "id": "sink", "module": sink_module, "platform": "linux-x86-64", "abi": "component", "features": [],
        "functions": [{"name": "pass", "signature": "() -> record summary { marker: u32, sample: u64, delta: s16, enabled: bool }", "grant": "sink"}],
    }).encode())
    put(root / "guest.dx", f'''(module/exports explicit)
(memory page 1 1)
(export "memory" (memory page))
(export/import/fn many "{module}" "many" [i32/T i32/T] unit/T)
(export/import/fn again "{module}" "again" [i32/T i32/T] unit/T)
(export/import/fn pass "{sink_module}" "pass" [i32/T] unit/T)
(fn valid [(base i32/T)] bool/T
  (and (= (memory/load-byte page (+ base 1)) 1)
       (= (memory/load-u16 page (+ base 2)) 257)
       (i64/= (memory/load-i64 page (+ base 8)) (i64/literal "4294967299"))
       (= (memory/load-byte page (+ base 16)) 1)
       (= (memory/load-u16 page (+ base 24)) 50001)
       (f32/= (memory/load-f32 page (+ base 28)) (f32/literal "1.25"))
       (f64/= (memory/load-f64 page (+ base 32)) (f64/literal -2.5))
       (= (memory/load-byte page (+ base 40)) 249)))
(fn check [] i32/T
  (do
    (many 9 64)
    (again 21 128)
    (many 4 192)
    (pass 256)
    (if (and (valid 64) (valid 128) (valid 192)
             (= (memory/load-i32 page 256) 59214)
             (i64/= (memory/load-i64 page 264) (i64/literal "4294967299"))
             (= (memory/load-i16 page 272) -7)
             (= (memory/load-byte page 274) 1))
      (+ (* 1000 (memory/load-byte page 64))
        (+ (* 10 (memory/load-byte page 128)) (memory/load-byte page 192)))
      (trap))))
(export "check" check)'''.encode())
    bridge = root / "bridge"
    (bridge / "wit").mkdir(parents=True)
    put(bridge / "wit/api.wit", (root / "wit/api.wit").read_bytes())
    put(bridge / "lib.dx", b'''(library "records-bridge"
      (target bridge (component "adapter.dx") (world "demo:records/bridge@1.0.0")))''')
    generate = launcher(bridge, {**os.environ, "DX_CACHE_DIR": str(bridge / "cache")})
    contract = ("--wit", "--target", "bridge")
    put(bridge / "wit-type.dx", generate(0, "deps", *contract, "--type-declarations").encode())
    put(bridge / "incoming.dx", generate(0, "deps", *contract, "--import-declarations").encode())
    put(bridge / "adapter.dx", generate(0, "deps", *contract, "--export-adapters", "logic").encode())
    generate(0, "fmt", "--check", "wit-type.dx", "incoming.dx", "adapter.dx")
    put(bridge / "allocator.test.dx", b'''(import wit-type)
(test "nested return areas grow outside the reserved export result"
  (let/* [
    (_ (memory/store-i32 wit-type/abi-memory 0 75))
    (outer (wit-type/acquire-area 8))
    (inner (wit-type/acquire-area 65536))
    (_ (memory/store-i32 wit-type/abi-memory outer 81))
    (_ (memory/store-i32 wit-type/abi-memory (+ inner 65532) 37))
    (_ (wit-type/release-area inner 65536))
    (reuse (wit-type/acquire-area 8))
    (_ (wit-type/release-area reuse 8))
    (_ (wit-type/release-area outer 8))]
    (and (= outer 24) (= inner 32) (= reuse inner) (= (memory/size wit-type/abi-memory) 2)
      (= (memory/load-i32 wit-type/abi-memory 0) 75)
      (= (memory/load-i32 wit-type/abi-memory outer) 81)
      (= (memory/load-i32 wit-type/abi-memory (+ inner 65532)) 37))))''')
    assert "1 passed, 0 failed" in generate(0, "test", "allocator.test.dx")
    put(bridge / "logic.dx", b'''(import incoming)
(import wit-type)
(fn valid [(packet wit-type/record--packet)] bool/T
  (let/* [
    (stamp (get packet stamp))
    (access (get packet access))]
    (and (get stamp active)
      (match (get packet mode) ((case-ready) true) (_ false))
      (wit-type/has--access access (variant _ flag-first))
      (wit-type/has--access access (variant _ flag-ninth))
      (! (wit-type/has--access access (variant _ flag-second)))
      (= (get packet code) 50001)
      (= (get packet delta) -7)
      (f32/= (get packet fraction) (f32/literal "1.25"))
      (f64/= (get packet ratio) (f64/literal -2.5)))))
(export/fn sink--pass [] wit-type/record--summary
  (let/* [
    (first (incoming/output--many 9))
    (second (incoming/output--again 21))
    (third (incoming/output--many 4))
    (single (incoming/output--one))
    (payload (new wit-type/record--wide-block true (i64/literal "4294967299") 26 1 2 3 4 5 6 7 8 9 10 11 12 13))
    (wide-first (incoming/output--wide payload 50))
    (wide-second (incoming/output--wide payload 75))
    (wide-count (incoming/output--wide-count payload 60))]
    (new wit-type/record--summary
      (+ (get single count) (+ (* 1000 (get first marker)) (+ (* 10 (get second marker)) (get third marker))))
      (get (get third stamp) wide) (get third delta)
      (and (valid first) (valid second) (valid third) (valid wide-first) (valid wide-second)
        (= (get wide-first marker) 90) (= (get wide-second marker) 115) (= (get wide-count count) 100)))))''')
    run(0, "build", "--target", "provider", "-o", root / "stage/output.wasm")
    generate(0, "build", "--target", "bridge", "-o", root / "stage/sink.wasm")
    for identifier in ("output", "sink"):
        inventory = root / f"stage/{identifier}.json"
        put(inventory, json.dumps({
            "format": "dx-artifacts-v1",
            "provider": {"target": "guest", "triple": triple, "profile": "release", "id": identifier},
            "files": [{"role": "component", "path": f"{identifier}.wasm"}],
        }).encode())
        run(0, "build", "--target", "guest", "--publish-provider", triple, "release", identifier, inventory)
    binary = root / "composed.wasm"
    run(0, "build", "--target", "guest", "--compose-providers", "linux-x86-64", triple, "release", "--grant", "output", "--grant", "sink", "-o", binary)
    assert exec_checked("wasmtime", "run", "--invoke", "check()", binary).strip() == b"9214"

    run(0, "build", "--module", "--target", "provider")
    image = "".join(f"\\{byte:02x}" for byte in (root / "service.core.wasm").read_bytes())
    wast = root / "record-result-ownership.wast"
    put(wast, f'''(module binary "{image}")
(assert_return (invoke "{module}#many" (i32.const 9)) (i32.const 0))
(assert_trap (invoke "{module}#again" (i32.const 21)) "unreachable")
(assert_trap (invoke "cabi_post_{module}#again" (i32.const 0)) "unreachable")
(assert_trap (invoke "cabi_post_{module}#many" (i32.const 4)) "unreachable")
(assert_return (invoke "cabi_post_{module}#many" (i32.const 0)))
(assert_trap (invoke "cabi_post_{module}#many" (i32.const 0)) "unreachable")
(assert_return (invoke "{module}#again" (i32.const 21)) (i32.const 0))
(assert_return (invoke "cabi_post_{module}#again" (i32.const 0)))
(assert_trap (invoke "cabi_realloc" (i32.const 4) (i32.const 0) (i32.const 8) (i32.const 40)) "unreachable")
(register "output-core")
(module
  (import "output-core" "memory" (memory 1))
  (import "output-core" "cabi_realloc" (func $realloc (param i32 i32 i32 i32) (result i32)))
  (import "output-core" "{module}#wide-count" (func $wide-count (param i32) (result i32)))
  (func $count (param $area i32) (param $extra i32) (result i32)
    local.get $area i32.const 1 i32.store8
    local.get $area i64.const 4294967299 i64.store offset=8
    local.get $area i32.const 26 i32.store16 offset=16
    local.get $area i32.const 1 i32.store8 offset=18
    local.get $area i32.const 13 i32.store8 offset=30
    local.get $area local.get $extra i32.store offset=32
    local.get $area call $wide-count)
  (func (export "reuse-parameters") (result i32)
    (local $first i32) (local $second i32)
    i32.const 0 i32.const 0 i32.const 8 i32.const 40 call $realloc local.tee $first
    i32.const 60 call $count
    i32.const 0 i32.const 0 i32.const 8 i32.const 40 call $realloc local.tee $second
    local.get $first i32.ne if unreachable end
    local.get $second i32.const 75 call $count i32.add))
(assert_return (invoke "reuse-parameters") (i32.const 215))
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", wast)


def adapter_pair(root, name, contract, targets=("provider", "bridge")):
    """Generates adapters for the selected worlds of demo:NAME."""
    packages = {}
    for target in targets:
        folder = root / target
        (folder / "wit").mkdir(parents=True)
        put(folder / "wit/api.wit", contract)
        put(folder / "lib.dx", f'''(library "{name}-{target}"
          (target entry (component "adapter.dx") (world "demo:{name}/{target}@1.0.0")))'''.encode())
        # Reuse the tools across fixtures in this temporary directory.
        generate = launcher(folder, {**os.environ, "DX_CACHE_DIR": str(root.parent / "adapter-cache")})
        generate(0, "deps", "--wit", "--target", "entry", "--write-adapters", "logic")
        modules = ["wit-type.dx", "adapter.dx"]
        if (folder / "incoming.dx").is_file():
            modules.append("incoming.dx")
        generate(0, "fmt", "--check", *modules)
        packages[target] = (folder, generate)
    return packages


TRIPLE = "wasm32-unknown-unknown"


def publish_component(bridge, run, component, id, module, signatures):
    """Declares a provider in the bridge and publishes its component."""
    (bridge / "host" / id).mkdir(parents=True)
    put(bridge / "host" / id / "provider.json", json.dumps({
        "id": id, "module": module, "platform": "linux-x86-64",
        "abi": "component", "features": [],
        "functions": [{"name": label, "signature": sig, "grant": "wire"} for label, sig in signatures],
    }).encode())
    inventory = component.with_suffix(".json")
    put(inventory, json.dumps({
        "format": "dx-artifacts-v1",
        "provider": {"target": "entry", "triple": TRIPLE, "profile": "release", "id": id},
        "files": [{"role": "component", "path": component.name}],
    }).encode())
    run(0, "build", "--target", "entry", "--publish-provider", TRIPLE, "release", id, inventory)


def compose_bridge(root, run):
    binary = root / "composed.wasm"
    run(0, "build", "--target", "entry", "--compose-providers", "linux-x86-64", TRIPLE, "release",
        "--grant", "wire", "-o", binary)
    return binary


def compose_pair(root, name, packages, signatures):
    """Publishes the wire interface and links it into the bridge."""
    _, serve = packages["provider"]
    bridge, run = packages["bridge"]
    stage = root / "stage"
    stage.mkdir()
    serve(0, "build", "--target", "entry", "-o", stage / "wire.wasm")
    publish_component(bridge, run, stage / "wire.wasm", "wire", f"demo:{name}/wire@1.0.0", signatures)
    return compose_bridge(root, run)


def check_invocations(binary, cases):
    for invocation, expected in cases:
        output = exec_checked("wasmtime", "run", "--invoke", invocation, binary)
        assert output.decode().strip() == expected, (invocation, output, expected)


def choice_adapters(root):
    pairs = 14
    wide_wit = ", ".join(f"extra-a{index}: u32" for index in range(pairs))
    declarations = [
        ("turn", "value: result<f32, u64>", "result<f32, u64>"),
        ("choose", "value: option<string>", "option<string>"),
        ("report", "value: result<_, u32>", "result<_, u32>"),
        ("empty-result", "value: result", "result"),
        ("merge-values", "value: result<f64, f32>", "result<f64, f32>"),
        ("merge-bool", "value: result<bool, f32>", "result<bool, f32>"),
        ("flat-nested", "value: option<result<option<string>, u64>>", "option<result<option<string>, u64>>"),
    ]
    interface = "\n".join(f"{name}: func({params}) -> {result};" for name, params, result in declarations)
    exports = "\n".join(f"export {line}" for line in interface.splitlines())
    contract = f'''package demo:choice@1.0.0;
      interface wire {{
        {interface}
        record number {{ high: u64 }}
        record packet {{ left: u32, inner: option<result<number, list<s16>>>, right: u32 }}
        wide: func(value: packet, {wide_wit}) -> packet;
      }}
      world provider {{ export wire; }}
      world bridge {{
        import wire;
        {exports}
        export check: func() -> u32;
      }}'''.encode()
    packages = adapter_pair(root, "choice", contract)
    provider, serve = packages["provider"]
    abi_types = {
        "choose": "(option/T text/T)",
        "report": "(result/T unit/T i32/T)",
        "empty-result": "(result/T unit/T unit/T)",
        "merge-values": "(result/T f64/T f32/T)",
        "merge-bool": "(result/T bool/T f32/T)",
        "flat-nested": "(option/T (result/T (option/T text/T) i64/T))",
    }
    identities = "\n".join(f"(export/fn wire--{name} [(value {typ})] {typ} value)" for name, typ in abi_types.items())
    parameters = " ".join(f"(extra-a{index} i32/T)" for index in range(pairs))
    put(provider / "logic.dx", f'''(import std/option)
(import std/result)
(import wit-type)
{identities}
(export/fn wire--turn [(value (result/T f32/T i64/T))] (result/T f32/T i64/T)
  (match value
    ((Ok number) (variant _ Err (i64/| (i64/literal "4294967296")
      (i64/from-i32-unsigned (i32/reinterpret-f32 number)))))
    ((Err number) (variant _ Ok (f32/from-bits (i64/low-bits number))))))
(export/fn wire--wide [(value wit-type/record--packet) {parameters}] wit-type/record--packet
  (new wit-type/record--packet (+ (get value right) extra-a0) (get value inner) (+ (get value left) extra-a13)))'''.encode())
    bridge, _ = packages["bridge"]
    delegates = "\n".join(
        f"(export/fn root--{name} [(value {typ})] {typ} (incoming/wire--{name} value))"
        for name, typ in {"turn": "(result/T f32/T i64/T)", **abi_types}.items())
    wide_values = " ".join(str(index + 1) for index in range(pairs))
    put(bridge / "logic.dx", f'''(import std/option)
(import std/result)
(import incoming)
(import wit-type)
{delegates}
(export/fn root--check [] i32/T
  (let/* [
    (mark (wit-type/area-mark))
    (payload (array/literal i32/T -32768 32767))
    (first (incoming/wire--wide (new wit-type/record--packet 7 (variant _ Some (variant _ Err payload)) 9) {wide_values}))
    (_ (array/set payload 0 -257))
    (second (incoming/wire--wide (new wit-type/record--packet 7 (variant _ Some (variant _ Ok
      (new wit-type/record--number (i64/literal "-1")))) 9) {wide_values}))
    (third (incoming/wire--wide (new wit-type/record--packet 7 (variant _ None) 9) {wide_values}))]
    (if (and (= mark (wit-type/area-mark)) (= (get first left) 10) (= (get third right) 21)
          (match (get first inner)
            ((Some (Err items)) (and (= (array/get items 0) -32768) (= (array/get items 1) 32767)))
            (_ false))
          (match (get second inner)
            ((Some (Ok number)) (i64/= (get number high) (i64/literal "-1")))
            (_ false))
          (match (get third inner) ((None) true) (_ false)))
      73 (trap))))'''.encode())
    packet = "record packet { left: u32, inner: option<result<record number { high: u64 }, list<s16>>>, right: u32 }"
    signatures = [(name, "(value: result<_, _>) -> result<_, _>" if result == "result" else f"({params}) -> {result}")
                  for name, params, result in declarations]
    signatures.append(("wide", f"(value: {packet}, {wide_wit}) -> {packet}"))
    binary = compose_pair(root, "choice", packages, signatures)
    check_invocations(binary, (
        ("check()", "73"), ("turn(ok(-1.5))", "err(7511998464)"),
        ("turn(err(18446744072631615488))", "ok(-1.5)"),
        ('choose(some("é🧪"))', 'some("é🧪")'), ('choose(some(""))', 'some("")'), ("choose(none)", "none"),
        ("report(ok)", "ok"), ("report(err(4294967295))", "err(4294967295)"),
        ("empty-result(ok)", "ok"), ("empty-result(err)", "err"),
        ("merge-values(ok(-2.5))", "ok(-2.5)"), ("merge-values(err(-1.5))", "err(-1.5)"),
        ("merge-bool(ok(true))", "ok(true)"), ("merge-bool(err(-1.5))", "err(-1.5)"),
        ('flat-nested(some(ok(some("東京"))))', 'some(ok(some("東京")))'),
        ("flat-nested(some(ok(none)))", "some(ok(none))"),
        ("flat-nested(some(err(18446744073709551615)))", "some(err(18446744073709551615))"),
        ("flat-nested(none)", "none"),
    ))

    serve(0, "build", "--module", "--target", "entry")
    image = "".join(f"\\{byte:02x}" for byte in (provider / "adapter.core.wasm").read_bytes())
    wast = root / "choice-layout.wast"
    put(wast, f'''(module binary "{image}")
(assert_trap (invoke "demo:choice/wire@1.0.0#choose" (i32.const 2) (i32.const 0) (i32.const 0)) "unreachable")
(assert_return (invoke "demo:choice/wire@1.0.0#choose" (i32.const 0) (i32.const -1) (i32.const -1)) (i32.const 0))
(assert_return (invoke "cabi_post_demo:choice/wire@1.0.0#choose" (i32.const 0)))
(assert_trap (invoke "demo:choice/wire@1.0.0#empty-result" (i32.const -1)) "unreachable")
(assert_return (invoke "demo:choice/wire@1.0.0#empty-result" (i32.const 1)) (i32.const 1))
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", wast)


def variant_adapters(root):
    extras = 16
    wide_wit = ", ".join(f"extra-a{index}: u32" for index in range(extras))
    broad = "variant broad { " + ", ".join(f"case-a{index}" for index in range(256)) + ", last(u8) }"
    narrow = "variant narrow { " + ", ".join(f"case-a{index}" for index in range(255)) + ", last(u8) }"
    contract = f'''package demo:tagged@1.0.0;
      interface wire {{
        enum mode {{ idle, ready }}
        record point {{ x: s16, mode: mode, y: u64 }}
        variant signal {{ off, DIM, on }}
        variant message {{
          quit, text(string), move(point), ratio(f32), total(u64), exact(f64),
          samples(list<s16>), nested(option<result<u32, string>>), inner(signal), active(bool)
        }}
        {broad}
        {narrow}
        record frame {{ before: u8, value: broad, after: u8 }}
        rotate: func(value: signal) -> signal;
        send: func(value: message) -> message;
        widen: func(value: broad) -> broad;
        LIMIT-u8: func(value: narrow) -> narrow;
        enclose: func(value: frame) -> frame;
        wide: func(value: message, {wide_wit}) -> message;
      }}
      world provider {{ export wire; }}
      world bridge {{
        use wire.{{signal, message as envelope, broad, narrow, frame}};
        import wire;
        export rotate: func(value: signal) -> signal;
        export send: func(value: envelope) -> envelope;
        export widen: func(value: broad) -> broad;
        export LIMIT-u8: func(value: narrow) -> narrow;
        export enclose: func(value: frame) -> frame;
        export wide: func(value: envelope) -> envelope;
        export check: func() -> u32;
      }}'''.encode()
    packages = adapter_pair(root, "tagged", contract)
    provider, serve = packages["provider"]
    bridge, _ = packages["bridge"]
    declarations = (bridge / "wit-type.dx").read_text()
    assert declarations.count("(export/enum variant--signal (case-off) (case-DIM) (case-on))") == 1, declarations
    assert declarations.count("(export/enum variant--message ") == 1 and "envelope" not in declarations, declarations
    parameters = " ".join(f"(extra-a{index} i32/T)" for index in range(extras))
    total = " ".join(f"(= extra-a{index} {index + 1})" for index in range(extras))
    values = " ".join(str(index + 1) for index in range(extras))
    put(provider / "logic.dx", f'''(import wit-type)
(export/fn wire--rotate [(value wit-type/variant--signal)] wit-type/variant--signal
  (match value
    ((case-off) (variant _ case-DIM))
    ((case-DIM) (variant _ case-on))
    ((case-on) (variant _ case-off))))
(export/fn wire--send [(value wit-type/variant--message)] wit-type/variant--message value)
(export/fn wire--widen [(value wit-type/variant--broad)] wit-type/variant--broad value)
(export/fn wire--LIMIT-u8 [(value wit-type/variant--narrow)] wit-type/variant--narrow value)
(export/fn wire--enclose [(value wit-type/record--frame)] wit-type/record--frame value)
(export/fn wire--wide [(value wit-type/variant--message) {parameters}] wit-type/variant--message
  (if (and {total}) value (trap)))'''.encode())
    delegates = "\n".join(
        f"(export/fn root--{name} [(value wit-type/variant--{typ})] wit-type/variant--{typ} (incoming/wire--{name} value))"
        for name, typ in (("rotate", "signal"), ("send", "message"), ("widen", "broad"), ("LIMIT-u8", "narrow")))
    put(bridge / "logic.dx", f'''(import std/array)
(import incoming)
(import wit-type)
{delegates}
(export/fn root--enclose [(value wit-type/record--frame)] wit-type/record--frame (incoming/wire--enclose value))
(export/fn root--wide [(value wit-type/variant--message)] wit-type/variant--message
  (incoming/wire--wide value {values}))
(export/fn root--check [] i32/T
  (let/* [
    (mark (wit-type/area-mark))
    (payload (array/literal i32/T -32768 32767))
    (first (incoming/wire--send (variant _ case-samples payload)))
    (_ (array/set payload 0 -257))
    (second (root--wide (variant _ case-text "second")))
    (third (root--wide (variant _ case-quit)))]
    (if (and (= mark (wit-type/area-mark))
          (match first ((case-samples items) (and (= (array/get items 0) -32768) (= (array/get items 1) 32767))) (_ false))
          (match second ((case-text "second") true) (_ false))
          (match third ((case-quit) true) (_ false)))
      73 (trap))))'''.encode())
    signal = "variant signal { off, DIM, on }"
    message = ("variant message { quit, text(string), move(record point { x: s16, mode: enum mode { idle, ready }, y: u64 }), "
               "ratio(f32), total(u64), exact(f64), samples(list<s16>), nested(option<result<u32, string>>), "
               f"inner({signal}), active(bool) }}")
    signatures = [(name, f"(value: {typ}) -> {typ}") for name, typ in
                  (("rotate", signal), ("send", message), ("widen", broad), ("LIMIT-u8", narrow),
                   ("enclose", f"record frame {{ before: u8, value: {broad}, after: u8 }}"))]
    signatures.append(("wide", f"(value: {message}, {wide_wit}) -> {message}"))
    binary = compose_pair(root, "tagged", packages, signatures)
    messages = ("quit", 'text("é🧪")', 'text("")', "move({x: -32768, mode: ready, y: 18446744073709551615})",
                "ratio(-1.5)", "total(18446744073709551615)", "exact(-2.5)", "samples([-32768, 32767, -1])",
                "nested(none)", "nested(some(ok(4294967295)))", 'nested(some(err("東京")))',
                "inner(off)", "inner(on)", "active(true)", "active(false)")
    check_invocations(binary, (
        ("check()", "73"), ("rotate(off)", "DIM"), ("rotate(DIM)", "on"), ("rotate(on)", "off"),
        *((f"{name}({value})", value) for name in ("send", "wide") for value in messages),
        *((f"widen({value})", value) for value in ("case-a0", "case-a255", "last(255)")),
        *((f"LIMIT-u8({value})", value) for value in ("case-a0", "case-a254", "last(255)")),
        *((f"enclose({value})", value) for value in
          ("{before: 1, value: last(254), after: 3}", "{before: 255, value: case-a255, after: 254}")),
    ))

    serve(0, "build", "--module", "--target", "entry")
    image = "".join(f"\\{byte:02x}" for byte in (provider / "adapter.core.wasm").read_bytes())
    wire = "demo:tagged/wire@1.0.0"
    # A 32-bit load covers the discriminant and the byte payload that follows it.
    put(root / "variant-layout.wast", f'''(module $wire binary "{image}")
(register "wire" $wire)
(module $probe
  (import "wire" "memory" (memory 1))
  (func (export "word") (param i32) (result i32) local.get 0 i32.load))
(assert_return (invoke $wire "{wire}#rotate" (i32.const 2)) (i32.const 0))
(assert_trap (invoke $wire "{wire}#rotate" (i32.const 3)) "unreachable")
(assert_trap (invoke $wire "{wire}#rotate" (i32.const -1)) "unreachable")
(assert_trap (invoke $wire "{wire}#widen" (i32.const 257) (i32.const 0)) "unreachable")
(assert_trap (invoke $wire "{wire}#LIMIT-u8" (i32.const 256) (i32.const 0)) "unreachable")
(assert_return (invoke $wire "{wire}#widen" (i32.const 256) (i32.const 171)) (i32.const 0))
(assert_return (invoke $probe "word" (i32.const 0)) (i32.const {171 << 16 | 256}))
(assert_return (invoke $wire "cabi_post_{wire}#widen" (i32.const 0)))
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", root / "variant-layout.wast")


def tuple_adapters(root):
    count = 17
    wide = f"tuple<{', '.join(['u8'] * count)}>"
    mode, message = "enum mode { idle, ready }", "variant message { quit, at(tuple<u8, u64>) }"
    aliases = {
        "position": "tuple<s16, mode, string>",
        "label": "tuple<string>",
        "entry": "tuple<string, u64>",
        "choice": "option<mode>",
        "outcome": "result<mode, message>",
    }
    functions = {
        "locate": ("position", f"type position = tuple<s16, {mode}, string>"),
        "tag": ("label", "type label = tuple<string>"),
        "swap": ("entry", "type entry = tuple<string, u64>"),
        "choose": ("choice", f"type choice = option<{mode}>"),
        "report": ("outcome", f"type outcome = result<{mode}, {message}>"),
        "single": ("tuple<f32>",) * 2,
        "nested": ("tuple<u8, tuple<u64, bool>, option<tuple<string, list<s16>>>>",) * 2,
        "attempt": ("result<tuple<u8, f64>, tuple<f32, u8, u8>>",) * 2,
        "send": ("message", message),
        "hold": ("holder", f"record holder {{ before: u8, pair: tuple<u8, u32>, after: tuple<{mode}> }}"),
        "wide": (wide,) * 2,
    }
    contract = f'''package demo:products@1.0.0;
      interface wire {{
        {mode}
        {message}
        record holder {{ before: u8, pair: tuple<u8, u32>, after: tuple<mode> }}
        {" ".join(f"type {name} = {shape};" for name, shape in aliases.items())}
        {" ".join(f"{name}: func(value: {shape}) -> {shape};" for name, (shape, _) in functions.items())}
      }}
      world provider {{ export wire; }}
      world bridge {{
        use wire.{{position, label, entry, choice, outcome, message, holder}};
        import wire;
        {" ".join(f"export {name}: func(value: {shape}) -> {shape};" for name, (shape, _) in functions.items())}
        export check: func() -> u32;
      }}'''.encode()
    packages = adapter_pair(root, "products", contract)
    provider, _ = packages["provider"]
    bridge, _ = packages["bridge"]
    declarations = (bridge / "wit-type.dx").read_text()
    assert declarations.count("(export/struct (tuple--3 A0 A1 A2) [(item-0 A0) (item-1 A1) (item-2 A2)])") == 1, declarations
    assert "tuple--2" not in declarations, declarations
    types = {
        "locate": "(wit-type/tuple--3 i32/T wit-type/enum--mode text/T)",
        "tag": "(wit-type/tuple--1 text/T)",
        "swap": "(pair/T text/T i64/T)",
        "choose": "(option/T wit-type/enum--mode)",
        "report": "(result/T wit-type/enum--mode wit-type/variant--message)",
        "single": "(wit-type/tuple--1 f32/T)",
        "nested": "(wit-type/tuple--3 i32/T (pair/T i64/T bool/T) (option/T (pair/T text/T (array/T i32/T))))",
        "attempt": "(result/T (pair/T i32/T f64/T) (wit-type/tuple--3 f32/T i32/T i32/T))",
        "send": "wit-type/variant--message",
        "hold": "wit-type/record--holder",
        "wide": f"(wit-type/tuple--{count} {' '.join(['i32/T'] * count)})",
    }
    changed = {"wide", "swap"}
    identities = "\n".join(f"(export/fn wire--{name} [(value {typ})] {typ} value)"
                           for name, typ in types.items() if name not in changed)
    reverse = " ".join(f"(get value item-{index})" for index in reversed(range(count)))
    put(provider / "logic.dx", f'''(import std/option)
(import std/pair)
(import std/result)
(import std/text)
(import wit-type)
{identities}
(export/fn wire--swap [(value {types["swap"]})] {types["swap"]}
  (pair/make (text/format (get value first) "!") (i64/+ (get value second) (i64/literal "1"))))
(export/fn wire--wide [(value {types["wide"]})] {types["wide"]}
  (new wit-type/tuple--{count} {reverse}))'''.encode())
    delegates = "\n".join(f"(export/fn root--{name} [(value {typ})] {typ} (incoming/wire--{name} value))"
                          for name, typ in types.items())
    put(bridge / "logic.dx", f'''(import std/array)
(import std/option)
(import std/pair)
(import std/result)
(import incoming)
(import wit-type)
{delegates}
(export/fn root--check [] i32/T
  (let/* [
    (mark (wit-type/area-mark))
    (payload (array/literal i32/T -32768 32767))
    (first (incoming/wire--nested (new wit-type/tuple--3 7 (pair/make (i64/literal "-1") true) (variant _ Some (pair/make "kept" payload)))))
    (_ (array/set payload 0 -257))
    (second (incoming/wire--tag (new wit-type/tuple--1 "later")))]
    (if (and (= mark (wit-type/area-mark)) (text/= (get second item-0) "later")
          (match (get first item-2)
            ((Some [text items]) (and (text/= text "kept") (= (array/get items 0) -32768) (= (array/get items 1) 32767)))
            (_ false)))
      73 (trap))))'''.encode())
    nested_types = {"send": message, "hold": functions["hold"][1]}
    signatures = [(name, f"(value: {nested_types.get(name, shape)}) -> {nested_types.get(name, shape)}")
                  for name, (_, shape) in functions.items()]
    binary = compose_pair(root, "products", packages, signatures)
    values = {
        "locate": ['(-32768, ready, "é🧪")', '(32767, idle, "")'],
        "tag": ['("東京")'],
        "choose": ["none", "some(ready)"],
        "report": ["ok(ready)", "err(at((255, 1)))"],
        "single": ["(-1.5)"],
        "nested": ['(255, (18446744073709551615, true), some(("é", [-32768, 32767])))', "(0, (1, false), none)"],
        "attempt": ["ok((255, -2.5))", "err((-1.5, 1, 255))"],
        "send": ["quit", "at((255, 18446744073709551615))"],
        "hold": ["{before: 255, pair: (254, 4294967295), after: (ready)}"],
    }
    check_invocations(binary, (
        ("check()", "73"), ('swap(("a", 41))', '("a!", 42)'),
        *((f"{name}({value})", value) for name, items in values.items() for value in items),
        (f"wide(({', '.join(map(str, range(count)))}))", f"({', '.join(map(str, reversed(range(count))))})"),
    ))


def list_adapters(root):
    mode, signal = "enum mode { idle, ready }", "variant signal { off, code(u64), note(string) }"
    row = f"record row {{ id: u8, name: string, tags: list<string>, mode: {mode} }}"
    # Each entry gives the WIT type, its provider signature, the dX type and values to round-trip.
    functions = {
        "names": ("list<string>", "list<string>", "(array/T text/T)", ["[]", '["", "é🧪", "東京"]']),
        "rows": ("table", f"type table = list<{row}>", "(array/T wit-type/record--row)",
                 ['[{id: 255, name: "a", tags: ["x", "yz"], mode: ready}, {id: 0, name: "", tags: [], mode: idle}]']),
        "pairs": ("list<tuple<u8, u64>>",) * 2 + ("(array/T (pair/T i32/T i64/T))", ["[(1, 18446744073709551615), (255, 0)]"]),
        "maybe": ("list<option<u16>>",) * 2 + ("(array/T (option/T i32/T))", ["[none, some(65535), some(0)]"]),
        "attempts": ("list<result<string, u8>>",) * 2 + ("(array/T (result/T text/T i32/T))", ['[ok("fine"), err(255)]']),
        "signals": ("list<signal>", f"list<{signal}>", "(array/T wit-type/variant--signal)",
                    ['[off, code(18446744073709551615), note("end")]']),
        "modes": ("list<mode>", f"list<{mode}>", "(array/T wit-type/enum--mode)", ["[ready, idle, ready]"]),
        "access": ("list<rights>", "list<flags rights { read, write }>", "(array/T wit-type/flags--rights)",
                   ["[{read, write}, {}, {write}]"]),
        "matrix": ("list<list<s16>>",) * 2 + ("(array/T (array/T i32/T))", ["[[-32768, 32767], [], [1]]"]),
        "chunks": ("list<list<u8>>",) * 2 + ("(array/T byte-array/T)", ["[[0, 255], [], [7]]"]),
        "deep": ("option<list<list<list<string>>>>",) * 2 + ("(option/T (array/T (array/T (array/T text/T))))",
                 ["none", 'some([[["a"], []], [], [["b", "c"]]])']),
    }
    signatures = "\n".join(f"{name}: func(value: {item[0]}) -> {item[0]};" for name, item in functions.items())
    exports = "\n".join(f"export {line}" for line in signatures.splitlines())
    contract = f'''package demo:lists@1.0.0;
      interface wire {{
        {mode}
        {signal}
        flags rights {{ read, write }}
        record row {{ id: u8, name: string, tags: list<string>, mode: mode }}
        type table = list<row>;
        {signatures}
      }}
      world provider {{ export wire; }}
      world bridge {{
        use wire.{{mode, signal, rights, table}};
        import wire;
        {exports}
        export check: func() -> u32;
      }}'''.encode()
    packages = adapter_pair(root, "lists", contract)
    provider, serve = packages["provider"]
    bridge, _ = packages["bridge"]
    declarations = (bridge / "wit-type.dx").read_text()
    # Two functions and a record field share the text helper.
    assert declarations.count("(export/fn read-list--string ") == 1, declarations
    types = {name: item[2] for name, item in functions.items()}
    imports = "\n".join(f"(import std/{name})" for name in ("array", "byte-array", "option", "pair", "result"))
    reversed_items = {"pairs", "rows"}
    bodies = "\n".join(
        f"(export/fn wire--{name} [(value {typ})] {typ} " + ("(let last (- (array/length value) 1) (array/init (+ last 1) (lambda [index] (array/get value (- last index))))))" if name in reversed_items else "value)")
        for name, typ in types.items())
    put(provider / "logic.dx", f"{imports}\n(import wit-type)\n{bodies}".encode())
    delegates = "\n".join(f"(export/fn root--{name} [(value {typ})] {typ} (incoming/wire--{name} value))" for name, typ in types.items())
    put(bridge / "logic.dx", f'''{imports}
(import incoming)
(import wit-type)
{delegates}
(export/fn root--check [] i32/T
  (let/* [
    (mark (wit-type/area-mark))
    (inner (array/literal i32/T 1 2))
    (first (incoming/wire--matrix (array/literal _ inner inner)))
    (_ (array/set inner 0 9))
    (_ (array/set (array/get first 0) 1 8))
    (many (incoming/wire--names (array/init 20000 (lambda [index] (if (= (i32/& index 1) 0) "even" "")))))]
    (if (and (= mark (wit-type/area-mark))
          (= (array/get (array/get first 0) 0) 1) (= (array/get (array/get first 1) 1) 2)
          (= (array/length many) 20000) (text/= (array/get many 19998) "even") (text/= (array/get many 19999) ""))
      73 (trap))))'''.encode())
    binary = compose_pair(root, "lists", packages,
                          [(name, f"(value: {item[1]}) -> {item[1]}") for name, item in functions.items()])
    check_invocations(binary, (
        ("check()", "73"),
        *((f"{name}({value})", value) for name, item in functions.items() if name not in reversed_items for value in item[3]),
        ("pairs([(1, 18446744073709551615), (255, 0)])", "[(255, 0), (1, 18446744073709551615)]"),
        ('rows([{id: 255, name: "a", tags: ["x", "yz"], mode: ready}, {id: 0, name: "", tags: [], mode: idle}])',
         '[{id: 0, name: "", tags: [], mode: idle}, {id: 255, name: "a", tags: ["x", "yz"], mode: ready}]'),
    ))

    serve(0, "build", "--module", "--target", "entry")
    image = "".join(f"\\{byte:02x}" for byte in (provider / "adapter.core.wasm").read_bytes())
    wire = "demo:lists/wire@1.0.0"
    # Eight-byte alignment differs from the 16-byte stride of a pair.
    put(root / "list-elements.wast", f'''(module $wire binary "{image}")
(register "wire" $wire)
(module $probe
  (import "wire" "memory" (memory 1))
  (import "wire" "cabi_realloc" (func $realloc (param i32 i32 i32 i32) (result i32)))
  (import "wire" "{wire}#pairs" (func $pairs (param i32 i32) (result i32)))
  (import "wire" "{wire}#modes" (func $modes (param i32 i32) (result i32)))
  (import "wire" "{wire}#names" (func $names (param i32 i32) (result i32)))
  (func (export "offset-pair") (result i64)
    (local $address i32)
    i32.const 0 i32.const 0 i32.const 8 i32.const 40 call $realloc local.set $address
    local.get $address i32.const 8 i32.add i32.const 5 i32.store8
    local.get $address i64.const -2 i64.store offset=16
    local.get $address i32.const 8 i32.add i32.const 1 call $pairs
    i32.load i64.load offset=8)
  (func (export "misaligned-pair") (result i32)
    (local $address i32)
    i32.const 0 i32.const 0 i32.const 8 i32.const 40 call $realloc local.tee $address
    i32.const 4 i32.add i32.const 1 call $pairs)
  (func (export "invalid-mode") (result i32)
    (local $address i32)
    i32.const 0 i32.const 0 i32.const 1 i32.const 1 call $realloc local.tee $address
    i32.const 2 i32.store8
    local.get $address i32.const 1 call $modes)
  (func (export "distant-text") (result i32)
    (local $address i32)
    i32.const 0 i32.const 0 i32.const 4 i32.const 8 call $realloc local.tee $address
    i32.const -8 i32.store
    local.get $address i32.const 4 i32.store offset=4
    local.get $address i32.const 1 call $names))
(assert_return (invoke $probe "offset-pair") (i64.const -2))
(assert_return (invoke $wire "cabi_post_{wire}#pairs" (i32.const 0)))
(assert_trap (invoke $probe "misaligned-pair") "unreachable")
(assert_trap (invoke $wire "{wire}#pairs" (i32.const 0) (i32.const 16777216)) "unreachable")
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", root / "list-elements.wast")
    # A fresh instance for each trap keeps allocations from earlier failures out of the next check.
    text = (root / "list-elements.wast").read_text().split("(assert_return", 1)[0]
    for name in ("invalid-mode", "distant-text"):
        put(root / f"{name}.wast", (text + f'(assert_trap (invoke $probe "{name}") "unreachable")\n').encode())
        exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", root / f"{name}.wast")


def resource_adapters(root):
    files = "demo:resources/files@1.0.0"
    contract = b'''package demo:resources@1.0.0;
      interface files {
        resource file {
          constructor(id: u32);
          id: func() -> u32;
          open: static func(name: string) -> result<file, u32>;
        }
        merge: func(first: file, second: borrow<file>) -> file;
        live: func() -> u32;
      }
      interface relay {
        use files.{file};
        inspect: func(item: borrow<file>, others: list<borrow<file>>) -> u32;
        pass: func(item: file) -> option<file>;
        reuse: func() -> u32;
        discard: func(item: borrow<file>);
        describe: func(item: borrow<file>, codes: tuple<u8, u8, u8, u8, u8, u8, u8, u8, u8, u8, u8, u8, u8, u8, u8, u8, u8>) -> string;
      }
      world provider { export files; }
      world middle { import files; export relay; }
      world bridge { import files; import relay; export check: func(mode: u32) -> u32; }'''
    packages = adapter_pair(root, "resources", contract, targets=("middle", "bridge"))
    middle, serve = packages["middle"]
    bridge, run = packages["bridge"]
    put(middle / "logic.dx", b'''(import std/array)
(import std/option)
(import std/text)
(import incoming)
(import wit-type)
(global (mut saved) (Nullable wit-type/resource--file) (ref/null wit-type/resource--file))
(export/fn relay--inspect [(item wit-type/resource--file) (others (array/T wit-type/resource--file))] i32/T
  (do
    (global/set saved (ref/nullable item))
    (array/fold others (incoming/files--file--id item) (lambda [sum other] (+ sum (incoming/files--file--id other))))))
(export/fn relay--pass [(item wit-type/resource--file)] (option/T wit-type/resource--file) (variant _ Some item))
(export/fn relay--reuse [] i32/T (incoming/files--file--id (ref/require-non-null (global/get saved))))
(export/fn relay--discard [(item wit-type/resource--file)] unit/T (wit-type/drop--file item))
(export/fn relay--describe [(item wit-type/resource--file) (codes (wit-type/tuple--17 ''' + b" ".join([b"i32/T"] * 17) + b'''))] text/T
  (text/format (incoming/files--file--id item) ":" (get codes item-16)))''')
    put(bridge / "logic.dx", b'''(import std/array)
(import std/option)
(import std/result)
(import incoming)
(import wit-type)
(fn opened [(name text/T)] i32/T
  (match (incoming/files--file--open name)
    ((Ok item) (let id (incoming/files--file--id item) (do (wit-type/drop--file item) id)))
    ((Err code) (- 0 code))))
(export/fn root--check [(mode i32/T)] i32/T
  (let/* [
    (first (incoming/files--file--constructor 1))
    (second (incoming/files--file--constructor 2))
    (label (incoming/relay--describe first (new wit-type/tuple--17 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17)))
    (sum (incoming/relay--inspect first (array/literal _ second first)))
    (_ (match mode
      (1 (do (incoming/relay--reuse) ()))
      (2 (incoming/relay--discard first))
      (_ ())))
    (passed (match (incoming/relay--pass first) ((Some item) item) (_ (trap))))
    (_ (if (= mode 3) (do (incoming/files--file--id first) ()) ()))
    (merged (incoming/files--merge passed second))
    (id (incoming/files--file--id merged))
    (live (incoming/files--live))
    (_ (wit-type/drop--file merged))
    (_ (if (= mode 4) (wit-type/drop--file merged) ()))
    (_ (wit-type/drop--file second))]
    (if (and (text/= label "1:17") (= sum 4) (= id 3) (= live 2) (= (opened "four") 4) (= (opened "") -7) (= (incoming/files--live) 0))
      73 (trap))))''')
    # The representation is the numeric ID, so the counter alone tracks construction and destruction.
    core = exec_checked("wasm-tools", "parse", "-", input=f'''(module
  (import "[export]{files}" "[resource-new]file" (func $new (param i32) (result i32)))
  (import "[export]{files}" "[resource-rep]file" (func $rep (param i32) (result i32)))
  (import "[export]{files}" "[resource-drop]file" (func $drop (param i32)))
  (memory (export "memory") 1)
  (global $live (mut i32) (i32.const 0))
  (func (export "cabi_realloc") (param i32 i32 i32 i32) (result i32) i32.const 1024)
  (func $create (export "{files}#[constructor]file") (param i32) (result i32)
    global.get $live i32.const 1 i32.add global.set $live
    local.get 0 call $new)
  (func (export "{files}#[dtor]file") (param i32)
    global.get $live i32.const 1 i32.sub global.set $live)
  (func (export "{files}#[method]file.id") (param i32) (result i32) local.get 0)
  (func (export "{files}#[static]file.open") (param i32 i32) (result i32)
    i32.const 0 local.get 1 i32.eqz i32.store8
    i32.const 4
    local.get 1 if (result i32) local.get 1 call $create else i32.const 7 end
    i32.store
    i32.const 0)
  (func (export "{files}#merge") (param i32 i32) (result i32)
    (local $sum i32)
    local.get 0 call $rep local.get 1 i32.add local.set $sum
    local.get 0 call $drop
    local.get $sum call $create)
  (func (export "{files}#live") (result i32) global.get $live))'''.encode())
    stage = root / "stage"
    stage.mkdir()
    embedded = exec_checked("wasm-tools", "component", "embed", "--world", "demo:resources/provider@1.0.0",
                            bridge / "wit", "-", input=core)
    put(stage / "files.wasm", exec_checked("wasm-tools", "component", "new", "-", input=embedded))
    serve(0, "build", "--target", "entry", "-o", stage / "relay.wasm")
    own, lent = "own<resource file>", "borrow<resource file>"
    publish_component(bridge, run, stage / "files.wasm", "files", files, [
        ("[constructor]file", f"(id: u32) -> {own}"),
        ("[method]file.id", f"(self: {lent}) -> u32"),
        ("[static]file.open", f"(name: string) -> result<{own}, u32>"),
        ("merge", f"(first: {own}, second: {lent}) -> {own}"),
        ("live", "() -> u32"),
    ])
    alias = f"type file = resource {files}#file"
    publish_component(bridge, run, stage / "relay.wasm", "relay", "demo:resources/relay@1.0.0", [
        ("inspect", f"(item: borrow<{alias}>, others: list<borrow<{alias}>>) -> u32"),
        ("pass", f"(item: own<{alias}>) -> option<own<{alias}>>"),
        ("reuse", "() -> u32"),
        ("discard", f"(item: borrow<{alias}>)"),
        ("describe", f"(item: borrow<{alias}>, codes: tuple<{', '.join(['u8'] * 17)}>) -> string"),
    ])
    binary = compose_bridge(root, run)
    check_invocations(binary, (("check(0)", "73"),))
    # Each mode reuses a returned borrow, drops a lent handle, reuses a transfer or drops twice.
    for mode in range(1, 5):
        failed = subprocess.run(("wasmtime", "run", "--invoke", f"check({mode})", binary), capture_output=True)
        assert failed.returncode == 134 and b"wasm `unreachable` instruction executed" in failed.stderr, (mode, failed)


def exported_resources(root):
    functions = [
        ("[constructor]file", "constructor(name: string);", "(name: string) -> own<resource file>"),
        ("[method]file.name", "name: func() -> string;", "(self: borrow<resource file>) -> string"),
        ("[method]file.rename", "rename: func(name: string) -> string;", "(self: borrow<resource file>, name: string) -> string"),
        ("[static]file.open", "open: static func(id: u32) -> result<file, string>;", "(id: u32) -> result<own<resource file>, string>"),
        ("nest", "nest: func(outer: file, inner: file) -> file;", "(outer: own<resource file>, inner: own<resource file>) -> own<resource file>"),
        ("names", "names: func(items: list<borrow<file>>) -> list<string>;", "(items: list<borrow<resource file>>) -> list<string>"),
        ("discard", "discard: func(item: file);", "(item: own<resource file>)"),
        ("save", "save: func(item: borrow<file>);", "(item: borrow<resource file>)"),
        ("reuse", "reuse: func() -> string;", "() -> string"),
        ("steal", "steal: func(item: borrow<file>) -> file;", "(item: borrow<resource file>) -> own<resource file>"),
        ("destroyed", "destroyed: func() -> list<string>;", "() -> list<string>"),
    ]
    members = " ".join(source for name, source, _ in functions if name.startswith("["))
    others = " ".join(source for name, source, _ in functions if not name.startswith("["))
    contract = f'''package demo:stored@1.0.0;
      interface wire {{ resource file {{ {members} }} {others} }}
      world provider {{ export wire; }}
      world bridge {{ import wire; export check: func(mode: u32) -> u32; }}'''.encode()
    packages = adapter_pair(root, "stored", contract)
    provider, _ = packages["provider"]
    bridge, _ = packages["bridge"]
    # The state module refers back to the generated types that import it.
    put(provider / "wit-state.dx", b'''(import std/option)
(import wit-type)
(export/struct file [(mut name text/T) (mut inner (option/T wit-type/resource--file))])''')
    put(provider / "logic.dx", b'''(import std/array)
(import std/option)
(import std/result)
(import std/text)
(import std/vector)
(import wit-state)
(import wit-type)
(global (mut saved) (Nullable wit-type/resource--file) (ref/null wit-type/resource--file))
(global (mut log) (array/T text/T) (array/literal text/T))
(export/fn wire--file--constructor [(name text/T)] wit-type/resource--file
  (wit-type/new--file (new wit-state/file name (variant _ None))))
(export/fn wire--file--destructor [(state wit-state/file)] unit/T
  (let/* [
    (count (array/length (global/get log)))
    (old (global/get log))]
    (do
      (global/set log (array/init (+ count 1) (lambda [at] (if (= at count) (get state name) (array/get old at)))))
      (match (get state inner) ((Some item) (wit-type/drop--file item)) (_ ())))))
(export/fn wire--file--name [(self wit-type/resource--file)] text/T (get (wit-type/state--file self) name))
(export/fn wire--file--rename [(self wit-type/resource--file) (name text/T)] text/T
  (let/* [
    (state (wit-type/state--file self))
    (old (get state name))]
    (do (set state name name) old)))
(export/fn wire--file--open [(id i32/T)] (result/T wit-type/resource--file text/T)
  (if (= id 0) (variant _ Err "missing") (variant _ Ok (wire--file--constructor (text/format "file-" id)))))
(export/fn wire--nest [(outer wit-type/resource--file) (inner wit-type/resource--file)] wit-type/resource--file
  (do (set (wit-type/state--file outer) inner (variant _ Some inner)) outer))
(export/fn wire--names [(items (array/T wit-type/resource--file))] (array/T text/T) (array/map items wire--file--name))
(export/fn wire--discard [(item wit-type/resource--file)] unit/T (wit-type/drop--file item))
(export/fn wire--save [(item wit-type/resource--file)] unit/T (global/set saved (ref/nullable item)))
(export/fn wire--reuse [] text/T (wire--file--name (ref/require-non-null (global/get saved))))
(export/fn wire--steal [(item wit-type/resource--file)] wit-type/resource--file item)
(export/fn wire--destroyed [] (array/T text/T) (global/get log))''')
    put(bridge / "logic.dx", b'''(import std/array)
(import std/result)
(import std/text)
(import incoming)
(import wit-type)
(fn joined [(items (array/T text/T))] text/T (text/join items ","))
(export/fn root--check [(mode i32/T)] i32/T
  (let/* [
    (outer (incoming/wire--file--constructor "outer"))
    (inner (incoming/wire--file--constructor "inner"))
    (listed (joined (incoming/wire--names (array/literal _ inner outer inner))))
    (old (incoming/wire--file--rename outer "renamed"))
    (_ (incoming/wire--save outer))
    (_ (match mode (1 (do (incoming/wire--reuse) ())) (2 (do (incoming/wire--steal outer) ())) (_ ())))
    (nested (incoming/wire--nest outer inner))
    (name (incoming/wire--file--name nested))
    (_ (wit-type/drop--file nested))
    (dropped (joined (incoming/wire--destroyed)))
    (many (array/init 40 (lambda [id] (match (incoming/wire--file--open (+ id 1)) ((Ok item) item) (_ (trap))))))
    (_ (array/for-each (array/init 20 (lambda [at] (* at 2))) (lambda [at]
      (do
        (incoming/wire--discard (array/get many at))
        (array/set many at (incoming/wire--file--constructor (text/format "new-" at)))))))
    (kept (joined (incoming/wire--names many)))
    (expected (joined (array/init 40 (lambda [at]
      (if (= (i32/& at 1) 0) (text/format "new-" at) (text/format "file-" (+ at 1)))))))
    (_ (array/for-each many wit-type/drop--file))
    (missing (match (incoming/wire--file--open 0) ((Err why) why) (_ (trap))))]
    (if (and (text/= listed "inner,outer,inner") (text/= old "outer") (text/= name "renamed")
          (text/= dropped "renamed,inner") (text/= kept expected) (text/= missing "missing")
          (= (array/length (incoming/wire--destroyed)) 62))
      73 (trap))))''')
    binary = compose_pair(root, "stored", packages, [(name, signature) for name, _, signature in functions])
    check_invocations(binary, (("check(0)", "73"),))
    # The provider reads a saved borrow in one mode and returns a borrow as owned in the other.
    for mode in (1, 2):
        failed = subprocess.run(("wasmtime", "run", "--invoke", f"check({mode})", binary), capture_output=True)
        assert failed.returncode == 134 and b"wasm `unreachable` instruction executed" in failed.stderr, (mode, failed)


def wrapped_resources(root):
    functions = [
        ("[constructor]file", "constructor(name: string);", "(name: string) -> own<resource file>"),
        ("[method]file.name", "name: func() -> string;", "(self: borrow<resource file>) -> string"),
        ("grow", "grow: func(value: entry) -> entry;",
         "(value: record entry { size: u32, item: own<resource file> }) -> record entry { size: u32, item: own<resource file> }"),
        ("move", "move: func(value: slot) -> slot;",
         "(value: variant slot { empty, full(own<resource file>) }) -> variant slot { empty, full(own<resource file>) }"),
        ("note", "note: func(value: label) -> label;",
         "(value: record label { text: string }) -> record label { text: string }"),
        ("join", "join: func(items: list<borrow<file>>) -> string;", "(items: list<borrow<resource file>>) -> string"),
        ("live", "live: func() -> u32;", "() -> u32"),
    ]
    members = " ".join(source for name, source, _ in functions if name.startswith("["))
    others = " ".join(source for name, source, _ in functions if not name.startswith("["))
    contract = f'''package demo:layered@1.0.0;
      interface wire {{
        resource file {{ {members} }}
        record entry {{ size: u32, item: file }}
        variant slot {{ empty, full(file) }}
        record label {{ text: string }}
        {others}
      }}
      world provider {{ export wire; }}
      world wrapper {{ import wire; export wire; }}
      world mixed {{ use wire.{{file}}; import wire; export wire; export peek: func(item: borrow<file>) -> string; }}
      world bridge {{ import wire; export check: func() -> u32; }}'''.encode()
    targets = ("provider", "wrapper", "mixed", "bridge")
    packages = adapter_pair(root, "layered", contract, targets)
    types = (packages["wrapper"][0] / "wit-type.dx").read_text()
    # Only the types that contain a resource need a version for each side.
    for name, count in (("record--entry", 1), ("record--export--entry", 1), ("variant--slot", 1), ("variant--export--slot", 1),
                        ("record--label", 1), ("record--export--label", 0), ("resource--file", 1), ("resource--export--file", 1)):
        assert len(re.findall(rf"(?m)^\(export/(?:struct|struct/opaque|enum) {name} ", types)) == count, (name, types)

    provider, serve = packages["provider"]
    put(provider / "wit-state.dx", b"(export/struct file [(name text/T)])")
    put(provider / "logic.dx", b'''(import std/array)
(import std/text)
(import wit-state)
(import wit-type)
(global (mut count) i32/T 0)
(export/fn wire--file--constructor [(name text/T)] wit-type/resource--file
  (do (global/set count (+ (global/get count) 1)) (wit-type/new--file (new wit-state/file name))))
(export/fn wire--file--destructor [(state wit-state/file)] unit/T (global/set count (- (global/get count) 1)))
(export/fn wire--file--name [(self wit-type/resource--file)] text/T (get (wit-type/state--file self) name))
(export/fn wire--grow [(value wit-type/record--entry)] wit-type/record--entry
  (new wit-type/record--entry (+ (get value size) 1) (get value item)))
(export/fn wire--move [(value wit-type/variant--slot)] wit-type/variant--slot value)
(export/fn wire--note [(value wit-type/record--label)] wit-type/record--label
  (new wit-type/record--label (text/format (get value text) "!")))
(export/fn wire--join [(items (array/T wit-type/resource--file))] text/T (text/join (array/map items wire--file--name) "+"))
(export/fn wire--live [] i32/T (global/get count))''')

    state = b'''(import std/option)
(import wit-type)
(export/struct export--file [(mut inner (option/T wit-type/resource--file))])'''
    logic = b'''(import std/array)
(import std/option)
(import std/text)
(import incoming)
(import wit-state)
(import wit-type)
(fn wrap [(item wit-type/resource--file)] wit-type/resource--export--file
  (wit-type/new--export--file (new wit-state/export--file (variant _ Some item))))
(fn inner [(item wit-type/resource--export--file)] wit-type/resource--file
  (match (get (wit-type/state--export--file item) inner) ((Some file) file) (_ (trap))))
; Moves the wrapped file out so that the destructor leaves it alone.
(fn unwrap [(item wit-type/resource--export--file)] wit-type/resource--file
  (let file (inner item)
    (do
      (set (wit-type/state--export--file item) inner (variant _ None))
      (wit-type/drop--export--file item)
      file)))
(export/fn wire--file--constructor [(name text/T)] wit-type/resource--export--file
  (wrap (incoming/wire--file--constructor (text/format "<" name ">"))))
(export/fn wire--file--destructor [(state wit-state/export--file)] unit/T
  (match (get state inner) ((Some file) (wit-type/drop--file file)) (_ ())))
(export/fn wire--file--name [(self wit-type/resource--export--file)] text/T (incoming/wire--file--name (inner self)))
(export/fn wire--grow [(value wit-type/record--export--entry)] wit-type/record--export--entry
  (let {:size :item} (incoming/wire--grow (new wit-type/record--entry (* (get value size) 10) (unwrap (get value item))))
    (new wit-type/record--export--entry size (wrap item))))
(export/fn wire--move [(value wit-type/variant--export--slot)] wit-type/variant--export--slot
  (match value
    ((case-empty) (variant _ case-full (wire--file--constructor "filled")))
    ((case-full item)
      (match (incoming/wire--move (variant wit-type/variant--slot case-full (unwrap item)))
        ((case-full file) (variant _ case-full (wrap file)))
        (_ (trap))))))
(export/fn wire--note [(value wit-type/record--label)] wit-type/record--label (incoming/wire--note value))
(export/fn wire--join [(items (array/T wit-type/resource--export--file))] text/T (incoming/wire--join (array/map items inner)))
(export/fn wire--live [] i32/T (incoming/wire--live))'''
    for target, extra in (("wrapper", b""), ("mixed", b'''
(export/fn root--peek [(item wit-type/resource--file)] text/T (incoming/wire--file--name item))''')):
        package, run = packages[target]
        put(package / "wit-state.dx", state)
        put(package / "logic.dx", logic + extra)
        run(0, "build", "--target", "entry", "-o", root / f"{target}.wasm")

    bridge, run = packages["bridge"]
    put(bridge / "logic.dx", b'''(import std/array)
(import std/text)
(import incoming)
(import wit-type)
(export/fn root--check [] i32/T
  (let/* [
    (first (incoming/wire--file--constructor "a"))
    (second (incoming/wire--file--constructor "b"))
    (joined (incoming/wire--join (array/literal _ first second first)))
    ({:size :item} (incoming/wire--grow (new wit-type/record--entry 4 first)))
    (grown (incoming/wire--file--name item))
    (moved (match (incoming/wire--move (variant wit-type/variant--slot case-full second)) ((case-full file) file) (_ (trap))))
    (filled (match (incoming/wire--move (variant wit-type/variant--slot case-empty)) ((case-full file) file) (_ (trap))))
    (names (text/join (array/map (array/literal _ moved filled) incoming/wire--file--name) ","))
    (note (get (incoming/wire--note (new wit-type/record--label "hi")) text))
    (live (incoming/wire--live))
    (_ (array/for-each (array/literal _ item moved filled) wit-type/drop--file))]
    (if (and (text/= joined "<a>+<b>+<a>") (= size 41) (text/= grown "<a>") (text/= names "<b>,<filled>")
          (text/= note "hi!") (= live 3) (= (incoming/wire--live) 0))
      73 (trap))))''')
    stage = root / "stage"
    stage.mkdir()
    signatures = [(name, signature) for name, _, signature in functions]
    serve(0, "build", "--target", "entry", "-o", stage / "inner.wasm")
    wrapper, wrap = packages["wrapper"]
    publish_component(wrapper, wrap, stage / "inner.wasm", "wire", "demo:layered/wire@1.0.0", signatures)
    # The linked wrapper has no imports left, so it can provide the same interface to the bridge.
    (stage / "outer.wasm").write_bytes(compose_bridge(root, wrap).read_bytes())
    (root / "composed.wasm").unlink()
    publish_component(bridge, run, stage / "outer.wasm", "wire", "demo:layered/wire@1.0.0", signatures)
    check_invocations(compose_bridge(root, run), (("check()", "73"),))


def async_functions(root):
    functions = [
        ("[constructor]store", "constructor(name: string);", "(name: string) -> own<resource store>"),
        ("[method]store.read", "read: async func(key: string) -> result<string, u32>;",
         "async (self: borrow<resource store>, key: string) -> result<string, u32>"),
        ("[static]store.open", "open: static async func(name: string) -> store;", "async (name: string) -> own<resource store>"),
        ("double", "double: async func(values: list<u32>) -> list<u32>;", "async (values: list<u32>) -> list<u32>"),
        ("size", "size: func(value: string) -> u32;", "(value: string) -> u32"),
    ]
    members = " ".join(source for name, source, _ in functions if name.startswith("["))
    others = " ".join(source for name, source, _ in functions if not name.startswith("["))
    contract = f'''package demo:later@1.0.0;
      interface wire {{ resource store {{ {members} }} {others} }}
      world provider {{ export wire; }}
      world bridge {{
        import wire;
        export check: async func() -> u32;
        export blocked: func() -> u32;
        export plain: func() -> u32;
      }}'''.encode()
    packages = adapter_pair(root, "later", contract)
    provider, _ = packages["provider"]
    bridge, run = packages["bridge"]
    put(provider / "wit-state.dx", b"(export/struct store [(name text/T)])")
    put(provider / "logic.dx", b'''(import std/array)
(import std/result)
(import std/text)
(import wit-state)
(import wit-type)
(export/fn wire--store--constructor [(name text/T)] wit-type/resource--store (wit-type/new--store (new wit-state/store name)))
(export/fn wire--store--open [(name text/T)] wit-type/resource--store (wire--store--constructor (text/format name "?")))
(export/fn wire--store--destructor [(state wit-state/store)] unit/T ())
(export/fn wire--store--read [(self wit-type/resource--store) (key text/T)] (result/T text/T i32/T)
  (if (text/= key "") (variant _ Err 7) (variant _ Ok (text/format (get (wit-type/state--store self) name) "/" key))))
(export/fn wire--double [(values (array/T i32/T))] (array/T i32/T) (array/map values (lambda [value] (* value 2))))
(export/fn wire--size [(value text/T)] i32/T (text/code-unit-length value))''')
    put(bridge / "logic.dx", b'''(import std/array)
(import std/pair)
(import std/result)
(import incoming)
(import wit-type)
(export/fn root--check [] i32/T
  (let/* [
    (store (incoming/wire--store--open "a"))
    (read (incoming/wire--store--read store "b"))
    (missing (incoming/wire--store--read store ""))
    (doubled (incoming/wire--double (array/literal _ 1 2 3)))
    (_ (wit-type/drop--store store))]
    (match (pair/make read missing)
      ([(Ok "a?/b") (Err 7)] :when (= (array/fold doubled 0 (lambda [sum value] (+ sum value))) 12) 73)
      (_ (trap)))))
(export/fn root--blocked [] i32/T (array/length (incoming/wire--double (array/literal _ 1))))
(export/fn root--plain [] i32/T (incoming/wire--size "four"))''')
    binary = compose_pair(root, "later", packages, [(name, signature) for name, _, signature in functions])
    check_invocations(binary, (("check()", "73"), ("plain()", "4")))
    failed = subprocess.run(("wasmtime", "run", "--invoke", "blocked()", binary), capture_output=True)
    assert failed.returncode == 134 and b"cannot block a synchronous task before returning" in failed.stderr, failed
    # A provider that declares a synchronous function does not satisfy the asynchronous contract or the reverse.
    manifest = bridge / "host/wire/provider.json"
    original = manifest.read_text()
    for name, old, new in (("double", "async (values", "(values"), ("size", '"(value: string)', '"async (value: string)')):
        assert original.count(old) == 1, original
        manifest.write_text(original.replace(old, new))
        message = run(1, "deps", "--wit", "--target", "entry", "--discover-providers")
        assert f"signature of {name} must be" in message, message


def byte_streams(root):
    functions = [
        ("source", "source: async func(count: u32) -> stream<u8>;", "async (count: u32) -> stream<u8>"),
        ("measure", "measure: async func(rest: option<stream<u8>>) -> tuple<u32, u32>;",
         "async (rest: option<stream<u8>>) -> tuple<u32, u32>"),
        ("stopped", "stopped: func() -> u32;", "() -> u32"),
    ]
    contract = f'''package demo:flow@1.0.0;
      interface wire {{ {" ".join(source for _, source, _ in functions)} }}
      interface idle {{ unused: func() -> stream<u8>; }}
      world peer {{ export wire; }}
      world wrapper {{ import idle; import wire; export wire; }}
      world bridge {{ import idle; import wire; export check: async func(mode: u32) -> u32; }}'''.encode()
    packages = adapter_pair(root, "flow", contract, ("wrapper", "bridge"))
    wire = "demo:flow/wire@1.0.0"
    # The producer returns the stream first and writes it from its callback, where a partial write continues.
    # Each writable end keeps its remaining count at eight times its handle.
    core = exec_checked("wasm-tools", "parse", "-", input=f'''(module
  (import "[export]{wire}" "[stream-new-0]source" (func $new (result i64)))
  (import "[export]{wire}" "[async-lower][stream-write-0]source" (func $write (param i32 i32 i32) (result i32)))
  (import "[export]{wire}" "[stream-drop-writable-0]source" (func $close (param i32)))
  (import "[export]{wire}" "[task-return]source" (func $return (param i32)))
  (import "$root" "[waitable-set-new]" (func $set (result i32)))
  (import "$root" "[waitable-join]" (func $join (param i32 i32)))
  (memory (export "memory") 4)
  (global $stopped (mut i32) (i32.const 0))
  (func $advance (param $end i32) (param $status i32) (result i32) (local $left i32) (local $set i32)
    (local.set $left (i32.load (i32.mul (local.get $end) (i32.const 8))))
    (loop $next
      (if (i32.ne (local.get $status) (i32.const -1)) (then
        (local.set $left (i32.sub (local.get $left) (i32.shr_u (local.get $status) (i32.const 4))))
        (i32.store (i32.mul (local.get $end) (i32.const 8)) (local.get $left))
        (if (i32.and (local.get $status) (i32.const 15)) (then
          (global.set $stopped (i32.add (global.get $stopped) (i32.const 1)))
          (local.set $left (i32.const 0))))
        (if (i32.eqz (local.get $left)) (then
          (call $join (local.get $end) (i32.const 0))
          (call $close (local.get $end))
          (return (i32.const 0))))
        (local.set $status (call $write (local.get $end) (i32.const 65536) (local.get $left)))
        (br $next))))
    (local.set $set (i32.load offset=4 (i32.mul (local.get $end) (i32.const 8))))
    (i32.or (i32.const 2) (i32.shl (local.get $set) (i32.const 4))))
  (func (export "[async-lift]{wire}#source") (param $count i32) (result i32) (local $ends i64) (local $end i32)
    (memory.fill (i32.const 65536) (i32.const 1) (i32.const 131072))
    (local.set $ends (call $new))
    (local.set $end (i32.wrap_i64 (i64.shr_u (local.get $ends) (i64.const 32))))
    (i32.store (i32.mul (local.get $end) (i32.const 8)) (local.get $count))
    (i32.store offset=4 (i32.mul (local.get $end) (i32.const 8)) (call $set))
    (call $join (local.get $end) (i32.load offset=4 (i32.mul (local.get $end) (i32.const 8))))
    (call $return (i32.wrap_i64 (local.get $ends)))
    (call $advance (local.get $end) (i32.const 0)))
  (func (export "[callback][async-lift]{wire}#source") (param $event i32) (param $end i32) (param $status i32) (result i32)
    (call $advance (local.get $end) (local.get $status)))
  (func (export "{wire}#measure") (param i32 i32) (result i32) unreachable)
  (func (export "{wire}#stopped") (result i32) (global.get $stopped)))'''.encode())
    stage = root / "stage"
    stage.mkdir()
    put(stage / "peer.wit", contract)
    put(stage / "peer.core.wasm", core)
    exec_checked("wasm-tools", "component", "embed", stage / "peer.wit", stage / "peer.core.wasm", "--world", "peer",
                 "-o", stage / "peer.embedded.wasm")
    exec_checked("wasm-tools", "component", "new", stage / "peer.embedded.wasm", "-o", stage / "peer.wasm")

    wrapper, wrap = packages["wrapper"]
    put(wrapper / "logic.dx", b'''(import std/byte-array)
(import std/option)
(import std/pair)
(import incoming)
(import wit-type)
(export/fn wire--source [(count i32/T)] wit-type/stream--u8 (incoming/wire--source count))
(fn measure [(rest wit-type/stream--u8) (bytes i32/T) (reads i32/T)] (pair/T i32/T i32/T)
  (match (wit-type/read--stream--u8 rest 1000)
    ((Some chunk) (measure rest (+ bytes (byte-array/length chunk)) (+ reads 1)))
    (_ (do (wit-type/drop--stream--u8 rest) (pair/make bytes reads)))))
(export/fn wire--measure [(rest (option/T wit-type/stream--u8))] (pair/T i32/T i32/T)
  (match rest ((Some stream) (measure stream 0 0)) (_ (pair/make 0 0))))
(export/fn wire--stopped [] i32/T (incoming/wire--stopped))''')
    bridge, run = packages["bridge"]
    put(bridge / "logic.dx", b'''(import std/array)
(import std/byte-array)
(import std/option)
(import std/pair)
(import incoming)
(import wit-type)
(fn size [(stream wit-type/stream--u8) (limit i32/T)] i32/T
  (match (wit-type/read--stream--u8 stream limit)
    ((Some bytes) (if (= (byte-array/get bytes (- (byte-array/length bytes) 1)) 1) (byte-array/length bytes) (trap)))
    (_ -1)))
(fn transferred [] i32/T
  (let/* [
    (stream (incoming/wire--source 100000))
    (first (size stream 7))
    ([bytes reads] (incoming/wire--measure (variant _ Some stream)))]
    (if (and (= first 7) (= bytes 99993) (= reads 100) (= (incoming/wire--stopped) 0)) 73 (trap))))
(fn ended [] i32/T
  (let/* [
    (stream (incoming/wire--source 5))
    (sizes (array/literal _ (size stream 3) (size stream 100000) (size stream 1) (size stream 1)))
    (_ (wit-type/drop--stream--u8 stream))]
    (match sizes ((:array 3 2 -1 -1) 74) (_ (trap)))))
(fn abandoned [] i32/T
  (let/* [
    (stream (incoming/wire--source 5))
    (read (size stream 2))
    (_ (wit-type/drop--stream--u8 stream))
    (other (incoming/wire--source 1))
    (last (size other 9))
    (closed (size other 9))]
    (if (and (= read 2) (= last 1) (= closed -1) (= (incoming/wire--stopped) 1)) 75 (trap))))
(export/fn root--check [(mode i32/T)] i32/T
  (match mode
    (0 (transferred))
    (1 (ended))
    (2 (abandoned))
    (_ (let stream (incoming/wire--source 5)
      (do (wit-type/drop--stream--u8 stream) (size stream 1))))))''')
    # The stream operations are named after the first function, but no program calls it or imports its interface.
    assert '"demo:flow/idle@1.0.0" "[async-lower][stream-read-0]unused"' in (bridge / "wit-type.dx").read_text()
    signatures = [(name, signature) for name, _, signature in functions]
    publish_component(wrapper, wrap, stage / "peer.wasm", "wire", wire, signatures)
    (stage / "outer.wasm").write_bytes(compose_bridge(root, wrap).read_bytes())
    (root / "composed.wasm").unlink()
    publish_component(bridge, run, stage / "outer.wasm", "wire", wire, signatures)
    binary = compose_bridge(root, run)
    check_invocations(binary, (("check(0)", "73"), ("check(1)", "74"), ("check(2)", "75")))
    assert b"demo:flow" not in exec_checked("wasm-tools", "component", "wit", binary)
    # Reading a stream after dropping it traps.
    failed = subprocess.run(("wasmtime", "run", "--invoke", "check(3)", binary), capture_output=True)
    assert failed.returncode == 134 and b"unreachable" in failed.stderr, failed


def typed_streams(root):
    record = "record label { id: u32, wide: u64, text: string, ids: list<u16> }"
    contract = f"""package demo:batches@1.0.0;
      interface wire {{
        {record}
        measure: async func(data: stream<s16>) -> u32;
        take: async func(data: stream, limit: u32) -> u32;
        labels: async func(batches: u32) -> stream<label>;
      }}
      world provider {{ export wire; }}
      world bridge {{ import wire; export check: async func(mode: u32) -> u32; }}""".encode()
    packages = adapter_pair(root, "batches", contract)
    fixtures = Path("tests/fixtures/typed-stream")
    for target, (folder, _) in packages.items():
        put(folder / "logic.dx", (fixtures / f"{target}.dx").read_bytes())
    binary = compose_pair(root, "batches", packages, [
        ("measure", "async (data: stream<s16>) -> u32"),
        ("take", "async (data: stream, limit: u32) -> u32"),
        ("labels", f"async (batches: u32) -> stream<{record}>"),
    ])
    # Both components must reclaim the strings and lists of each batch.
    # A count above the 28-bit copy limit must split without allocating a payload.
    for mode, expected in ((0, 22), (1, 0), (2, 60000), (4, 25), (5, 10), (6, 0), (8, 268435465)):
        result = subprocess.run(("wasmtime", "run", "-W", "max-memory-size=131072", "--invoke", f"check({mode})", binary),
                                capture_output=True, timeout=30)
        assert result.returncode == 0 and result.stdout.strip() == str(expected).encode(), result
    # Oversized reads of 32-byte records, negative event counts and invalid read limits must trap.
    for mode in (3, 7, 9, 10):
        failed = subprocess.run(("wasmtime", "run", "--invoke", f"check({mode})", binary), capture_output=True, timeout=30)
        assert failed.returncode == 134 and b"unreachable" in failed.stderr, failed


def received_futures(root):
    record = "record label { text: string, ids: list<u32> }"
    functions = [
        ("status", "status: func(fail: bool) -> tuple<future<result<_, code>>, stream<u8>>;",
         "(fail: bool) -> tuple<future<result<_, enum code { slow, broken }>>, stream<u8>>"),
        ("later", "later: async func() -> future<label>;", f"async () -> future<{record}>"),
        ("signal", "signal: func() -> future;", "() -> future"),
        ("relay", "relay: async func(value: option<future<label>>) -> string;", f"async (value: option<future<{record}>>) -> string"),
    ]
    contract = f'''package demo:promise@1.0.0;
      interface wire {{
        enum code {{ slow, broken }}
        {record}
        {" ".join(source for _, source, _ in functions)}
      }}
      world peer {{ export wire; }}
      world wrapper {{ import wire; export wire; }}
      world bridge {{ import wire; export check: async func(mode: u32) -> u32; }}'''.encode()
    packages = adapter_pair(root, "promise", contract, ("wrapper", "bridge"))
    wire = "demo:promise/wire@1.0.0"
    # A started write stays pending after a function returns, and `later` yields before it writes.
    core = exec_checked("wasm-tools", "parse", "-", input=f'''(module
  (import "[export]{wire}" "[future-new-0]status" (func $new-status (result i64)))
  (import "[export]{wire}" "[async-lower][future-write-0]status" (func $write-status (param i32 i32) (result i32)))
  (import "[export]{wire}" "[stream-new-1]status" (func $new-stream (result i64)))
  (import "[export]{wire}" "[async-lower][stream-write-1]status" (func $write-stream (param i32 i32 i32) (result i32)))
  (import "[export]{wire}" "[future-new-0]later" (func $new-later (result i64)))
  (import "[export]{wire}" "[async-lower][future-write-0]later" (func $write-later (param i32 i32) (result i32)))
  (import "[export]{wire}" "[task-return]later" (func $return-later (param i32)))
  (import "[export]{wire}" "[future-new-0]signal" (func $new-signal (result i64)))
  (import "[export]{wire}" "[async-lower][future-write-0]signal" (func $write-signal (param i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 64) "\\80\\00\\00\\00\\05\\00\\00\\00\\88\\00\\00\\00\\02\\00\\00\\00")
  (data (i32.const 128) "ready\\00\\00\\00\\04\\00\\00\\00\\05\\00\\00\\00")
  (global $end (mut i32) (i32.const 0))
  (global $turns (mut i32) (i32.const 0))
  (func $writable (param i64) (result i32) (i32.wrap_i64 (i64.shr_u (local.get 0) (i64.const 32))))
  (func (export "{wire}#status") (param $fail i32) (result i32) (local $future i64) (local $stream i64)
    (local.set $future (call $new-status))
    (local.set $stream (call $new-stream))
    (i32.store8 (i32.const 16) (local.get $fail))
    (i32.store8 offset=1 (i32.const 16) (local.get $fail))
    (drop (call $write-status (call $writable (local.get $future)) (i32.const 16)))
    (drop (call $write-stream (call $writable (local.get $stream)) (i32.const 128) (i32.const 5)))
    (i32.store (i32.const 24) (i32.wrap_i64 (local.get $future)))
    (i32.store (i32.const 28) (i32.wrap_i64 (local.get $stream)))
    (i32.const 24))
  (func (export "[async-lift]{wire}#later") (result i32) (local $ends i64)
    (local.set $ends (call $new-later))
    (global.set $end (call $writable (local.get $ends)))
    (global.set $turns (i32.const 5))
    (call $return-later (i32.wrap_i64 (local.get $ends)))
    (i32.const 1))
  (func (export "[callback][async-lift]{wire}#later") (param i32 i32 i32) (result i32)
    (global.set $turns (i32.sub (global.get $turns) (i32.const 1)))
    (if (global.get $turns) (then (return (i32.const 1))))
    (drop (call $write-later (global.get $end) (i32.const 64)))
    (i32.const 0))
  (func (export "{wire}#signal") (result i32) (local $ends i64)
    (local.set $ends (call $new-signal))
    (drop (call $write-signal (call $writable (local.get $ends)) (i32.const 0)))
    (i32.wrap_i64 (local.get $ends)))
  (func (export "cabi_realloc") (param i32 i32 i32 i32) (result i32) unreachable)
  (func (export "{wire}#relay") (param i32 i32) (result i32) unreachable))'''.encode())
    stage = root / "stage"
    stage.mkdir()
    put(stage / "peer.wit", contract)
    put(stage / "peer.core.wasm", core)
    exec_checked("wasm-tools", "component", "embed", stage / "peer.wit", stage / "peer.core.wasm", "--world", "peer",
                 "-o", stage / "peer.embedded.wasm")
    exec_checked("wasm-tools", "component", "new", stage / "peer.embedded.wasm", "-o", stage / "peer.wasm")

    wrapper, wrap = packages["wrapper"]
    status, label = "wit-type/future--result--unit--enum--code", "wit-type/future--record--label"
    put(wrapper / "logic.dx", f'''(import std/array)
(import std/option)
(import std/pair)
(import std/text)
(import incoming)
(import wit-type)
(export/fn wire--status [(fail bool/T)] (pair/T {status} wit-type/stream--u8) (incoming/wire--status fail))
(export/fn wire--later [] {label} (incoming/wire--later))
(export/fn wire--signal [] wit-type/future--unit (incoming/wire--signal))
(export/fn wire--relay [(value (option/T {label}))] text/T
  (match value
    ((Some future)
      (let {{:text :ids}} (wit-type/await--future--record--label future)
        (text/format text ":" (text/join (array/map ids text/of) ","))))
    (_ "none")))'''.encode())
    bridge, run = packages["bridge"]
    put(bridge / "logic.dx", b'''(import std/array)
(import std/byte-array)
(import std/option)
(import std/result)
(import std/text)
(import incoming)
(import wit-type)
(fn failed [(expected bool/T)] bool/T
  (let/* [
    ([status stream] (incoming/wire--status expected))
    (size (match (wit-type/read--stream--u8 stream 9) ((Some bytes) (byte-array/length bytes)) (_ 0)))
    (_ (wit-type/drop--stream--u8 stream))]
    (and (= size 5) (match (wit-type/await--future--result--unit--enum--code status)
      ((Ok _) (! expected))
      ((Err (case-broken)) expected)
      (_ false)))))
(fn repeated [(count i32/T)] unit/T
  (if (= count 0) ()
    (let {:text :ids} (wit-type/await--future--record--label (incoming/wire--later))
      (if (and (text/= text "ready") (= (array/length ids) 2) (= (array/get ids 1) 5)) (repeated (- count 1)) (trap)))))
(export/fn root--check [(mode i32/T)] i32/T
  (match mode
    (0 (if (and (failed true) (failed false)) 73 (trap)))
    (1 (do (repeated 200) 74))
    (2 (if (and (text/= (incoming/wire--relay (variant _ Some (incoming/wire--later))) "ready:4,5")
      (text/= (incoming/wire--relay (variant _ None)) "none")) 75 (trap)))
    (3 (do (wit-type/await--future--unit (incoming/wire--signal)) 76))
    (_ (let signal (incoming/wire--signal)
      (do (wit-type/await--future--unit signal) (wit-type/await--future--unit signal) 77)))))''')
    # The operations of the stream are numbered after those of the future.
    assert '"[async-lower][stream-read-1]status"' in (bridge / "wit-type.dx").read_text()
    signatures = [(name, signature) for name, _, signature in functions]
    publish_component(wrapper, wrap, stage / "peer.wasm", "wire", wire, signatures)
    (stage / "outer.wasm").write_bytes(compose_bridge(root, wrap).read_bytes())
    (root / "composed.wasm").unlink()
    publish_component(bridge, run, stage / "outer.wasm", "wire", wire, signatures)
    binary = compose_bridge(root, run)
    check_invocations(binary, (("check(0)", "73"), ("check(1)", "74"), ("check(2)", "75"), ("check(3)", "76")))
    # A future gives its value once.
    failed = subprocess.run(("wasmtime", "run", "--invoke", "check(4)", binary), capture_output=True)
    assert failed.returncode == 134 and b"unreachable" in failed.stderr, failed


def started_calls(root):
    functions = [
        ("total", "total: async func(data: stream<u8>, scale: u32) -> result<u32, string>;",
         "async (data: stream<u8>, scale: u32) -> result<u32, string>"),
        ("measure", "measure: async func(data: stream<u8>, label: string, scale: option<u32>) -> tuple<u32, u32>;",
         "async (data: stream<u8>, label: string, scale: option<u32>) -> tuple<u32, u32>"),
        ("add", "add: async func(left: u32, right: u32) -> u32;", "async (left: u32, right: u32) -> u32"),
        ("note", "note: async func(data: option<stream<u8>>);", "async (data: option<stream<u8>>)"),
        ("describe", "describe: async func(label: string, count: u32) -> list<string>;", "async (label: string, count: u32) -> list<string>"),
    ]
    contract = f'''package demo:begin@1.0.0;
      interface wire {{ {" ".join(source for _, source, _ in functions)} }}
      interface labels {{ collect: async func(data: stream<u8>) -> list<string>; }}
      world provider {{ export wire; }}
      world catalog {{ export labels; }}
      world bridge {{ import wire; import labels; export check: async func(mode: u32) -> u32; }}'''.encode()
    packages = adapter_pair(root, "begin", contract, ("provider", "catalog", "bridge"))
    fixtures = Path("tests/fixtures/started-call")
    for target, (folder, _) in packages.items():
        put(folder / "logic.dx", (fixtures / f"{target}.dx").read_bytes())
    bridge, run = packages["bridge"]
    _, catalog = packages["catalog"]
    catalog(0, "build", "--target", "entry", "-o", root / "catalog.wasm")
    publish_component(bridge, run, root / "catalog.wasm", "labels", "demo:begin/labels@1.0.0",
                      [("collect", "async (data: stream<u8>) -> list<string>")])
    generated = (bridge / "incoming.dx").read_text()
    # Every asynchronous import has both forms.
    assert "(export/fn wire--total [" in generated and "(export/fn wire--total--start [" in generated
    assert '"[async-lower]measure" [i32/T i32/T] i32/T' in generated and '"[async-lower]add" [i32/T i32/T i32/T] i32/T' in generated
    binary = compose_pair(root, "begin", packages, [(name, signature) for name, _, signature in functions])
    check_invocations(binary, (("check(0)", "73"), ("check(1)", "74"), ("check(2)", "75"), ("check(4)", "76")))
    # Reading a result twice or waiting on an empty array or a consumed call must trap.
    for mode in (3, 6, 7, 9):
        failed = subprocess.run(("wasmtime", "run", "--invoke", f"check({mode})", binary), capture_output=True, timeout=30)
        assert failed.returncode == 134 and b"unreachable" in failed.stderr, failed
    # Finished calls give their memory back, so thousands of them fit in a few pages.
    for invocation, expected in (("check(1)", b"74"), ("check(4)", b"76"), ("check(5)", b"77"),
                                 ("check(8)", b"78"), ("check(10)", b"79")):
        limited = subprocess.run(("wasmtime", "run", "-W", "max-memory-size=262144", "--invoke", invocation, binary),
                                 capture_output=True, timeout=30)
        assert limited.returncode == 0 and limited.stdout.strip() == expected, limited


def created_futures(root):
    record = "record label { text: string, ids: list<u32> }"
    functions = [
        ("relay", "relay: async func(value: future<label>, extra: future<result<_, string>>, done: future) -> string;",
         f"async (value: future<{record}>, extra: future<result<_, string>>, done: future) -> string"),
        ("ignore", "ignore: async func(value: future<label>);", f"async (value: future<{record}>)"),
    ]
    contract = f'''package demo:supply@1.0.0;
      interface wire {{ {record} {" ".join(source for _, source, _ in functions)} }}
      world provider {{ export wire; }}
      world bridge {{ import wire; export check: async func(mode: u32) -> u32; }}'''.encode()
    packages = adapter_pair(root, "supply", contract)
    provider, _ = packages["provider"]
    bridge, _ = packages["bridge"]
    label, extra = "wit-type/future--record--label", "wit-type/future--result--unit--string"
    put(provider / "logic.dx", f'''(import std/array)
(import std/result)
(import std/text)
(import wit-type)
(export/fn wire--relay [(value {label}) (extra {extra}) (done wit-type/future--unit)] text/T
  (let/* [
    ({{:text :ids}} (wit-type/await--future--record--label value))
    (more (match (wit-type/await--future--result--unit--string extra) ((Ok _) "ok") ((Err why) why)))
    (_ (wit-type/await--future--unit done))]
    (text/format text ":" (text/join (array/map ids text/of) ",") ":" more)))
(export/fn wire--ignore [(value {label})] unit/T (wit-type/drop--future--record--label value))'''.encode())
    put(bridge / "logic.dx", b'''(import std/array)
(import std/result)
(import std/text)
(import incoming)
(import wit-type)
(fn supplied [(left i32/T)] i32/T
  (if (= left 0) 73
    (let/* [
      ([value first] (wit-type/create--future--record--label))
      ([extra second] (wit-type/create--future--result--unit--string))
      ([done third] (wit-type/create--future--unit))
      (call (incoming/wire--relay--start first second third))
      (one (wit-type/write--future--record--label value (new wit-type/record--label "late" (array/literal _ left 5))))
      (two (wit-type/write--future--result--unit--string extra (variant _ Err "gone")))
      (three (wit-type/write--future--unit done ()))
      (reply (wit-type/await-call call))]
      (if (and one two three (text/= reply (text/format "late:" left ",5:gone"))) (supplied (- left 1)) (trap)))))
(fn write [(value wit-type/writer--future--record--label)] bool/T
  (wit-type/write--future--record--label value (new wit-type/record--label "unread" (array/literal _))))
(export/fn root--check [(mode i32/T)] i32/T
  (if (= mode 0) (supplied 5000)
    (let/* [
      ([value reader] (wit-type/create--future--record--label))
      (_ (incoming/wire--ignore reader))
      (taken (write value))]
      (if taken (trap) (if (= mode 1) 74 (if (write value) 75 76))))))''')
    binary = compose_pair(root, "supply", packages, [(name, signature) for name, _, signature in functions])
    check_invocations(binary, (("check(0)", "73"), ("check(1)", "74")))
    # A future takes one value.
    failed = subprocess.run(("wasmtime", "run", "--invoke", "check(2)", binary), capture_output=True)
    assert failed.returncode == 134 and b"unreachable" in failed.stderr, failed
    limited = subprocess.run(("wasmtime", "run", "-W", "max-memory-size=131072", "--invoke", "check(0)", binary), capture_output=True)
    assert limited.returncode == 0 and limited.stdout.strip() == b"73", limited


def returned_streams(root):
    names = [f"field-{chr(97 + index)}" for index in range(17)]
    wide = "record wide { " + ", ".join(f"{name}: u32" for name in names) + ", note: string }"
    functions = [
        ("produce", "produce: async func(count: u32) -> stream<u8>;", "async (count: u32) -> stream<u8>"),
        ("promise", "promise: async func(name: string) -> tuple<string, future<string>>;", "async (name: string) -> tuple<string, future<string>>"),
        ("spread", "spread: async func(seed: u32) -> wide;", f"async (seed: u32) -> {wide}"),
        ("log", "log: async func() -> string;", "async () -> string"),
        ("misplaced", "misplaced: func();", "()"),
    ]
    contract = f'''package demo:after@1.0.0;
      interface wire {{ {wide} {" ".join(source for _, source, _ in functions)} }}
      world provider {{ export wire; }}
      world bridge {{ import wire; export check: async func(mode: u32) -> u32; }}'''.encode()
    packages = adapter_pair(root, "after", contract)
    provider, _ = packages["provider"]
    bridge, _ = packages["bridge"]
    values = " ".join(f"(+ seed {index})" for index in range(17))
    put(provider / "logic.dx", f'''(import std/array)
(import std/byte-array)
(import std/pair)
(import std/text)
(import wit-type)
(global (mut events) text/T "")
(fn note [(event text/T)] unit/T (global/set events (text/format (global/get events) event ";")))
(fn send [(writer wit-type/writer--stream--u8) (left i32/T)] unit/T
  (if (= left 0) (do (wit-type/close--stream--u8 writer) (note "sent"))
    (if (wit-type/write--stream--u8 writer (byte-array/repeat (i32/& left 255) (if (< left 1000) left 1000)))
      (send writer (if (< left 1000) 0 (- left 1000)))
      (do (wit-type/close--stream--u8 writer) (note "stopped")))))
(export/fn wire--produce [(count i32/T)] wit-type/stream--u8
  (let [writer reader] (wit-type/create--stream--u8)
    (do
      (wit-type/after-return (lambda []
        (do (wit-type/after-return (lambda [] (note "nested"))) (send writer count))))
      (wit-type/after-return (lambda [] (note "second")))
      (note "returned")
      reader)))
(export/fn wire--promise [(name text/T)] (pair/T text/T wit-type/future--string)
  (let [writer reader] (wit-type/create--future--string)
    (do
      (wit-type/after-return (lambda [] (do (wit-type/write--future--string writer (text/format "later " name)) ())))
      (pair/make (text/format "now " name) reader))))
(export/fn wire--spread [(seed i32/T)] wit-type/record--wide (new wit-type/record--wide {values} "wide"))
(export/fn wire--log [] text/T (let all (global/get events) (do (global/set events "") all)))
(export/fn wire--misplaced [] unit/T (wit-type/after-return (lambda [] ())))'''.encode())
    put(bridge / "logic.dx", b'''(import std/byte-array)
(import std/option)
(import std/pair)
(import std/text)
(import incoming)
(import wit-type)
(fn length [(data wit-type/stream--u8) (sum i32/T)] i32/T
  (match (wit-type/read--stream--u8 data 700)
    ((Some bytes) (length data (+ sum (byte-array/length bytes))))
    (_ (do (wit-type/drop--stream--u8 data) sum))))
(fn promised [(left i32/T)] unit/T
  (if (= left 0) ()
    (let/* [
      ([now later] (incoming/wire--promise "word"))
      (value (wit-type/await--future--string later))]
      (if (and (text/= now "now word") (text/= value "later word")) (promised (- left 1)) (trap)))))
(export/fn root--check [(mode i32/T)] i32/T
  (match mode
    (0 (let/* [
      (size (length (incoming/wire--produce 123456) 0))
      (events (incoming/wire--log))]
      (if (and (= size 123456) (text/= events "returned;sent;second;nested;")) 73 (trap))))
    (1 (let/* [
      (data (incoming/wire--produce 5000))
      (_ (match (wit-type/read--stream--u8 data 10) ((Some _) ()) (_ (trap))))
      (_ (wit-type/drop--stream--u8 data))]
      (if (text/= (incoming/wire--log) "returned;stopped;second;nested;") 74 (trap))))
    (2 (do (promised 20000) 75))
    (3 (let wide (incoming/wire--spread 5)
      (if (and (= (get wide field-a) 5) (= (get wide field-q) 21) (text/= (get wide note) "wide")) 76 (trap))))
    ; The second call waits until the provider has finished writing the stream of the first.
    (4 (let/* [
      (first (incoming/wire--produce 5000))
      (second (incoming/wire--promise--start "x"))
      (size (length first 0))
      ([now _] (wit-type/await-call second))]
      (if (and (= size 5000) (text/= now "now x")) 77 (trap))))
    (_ (do (incoming/wire--misplaced) 78))))''')
    binary = compose_pair(root, "after", packages, [(name, signature) for name, _, signature in functions])
    check_invocations(binary, (("check(0)", "73"), ("check(1)", "74"), ("check(2)", "75"), ("check(3)", "76"), ("check(4)", "77")))
    # Only an asynchronous export can leave work for later.
    failed = subprocess.run(("wasmtime", "run", "--invoke", "check(5)", binary), capture_output=True)
    assert failed.returncode == 134 and b"unreachable" in failed.stderr, failed
    limited = subprocess.run(("wasmtime", "run", "-W", "max-memory-size=131072", "--invoke", "check(2)", binary), capture_output=True)
    assert limited.returncode == 0 and limited.stdout.strip() == b"75", limited


def created_streams(root):
    functions = [
        ("sink", "sink: async func(data: stream<u8>, limit: u32) -> future<u32>;", "async (data: stream<u8>, limit: u32) -> future<u32>"),
        ("sum", "sum: func() -> u32;", "() -> u32"),
    ]
    contract = f'''package demo:drain@1.0.0;
      interface wire {{ {" ".join(source for _, source, _ in functions)} }}
      world peer {{ export wire; }}
      world bridge {{ import wire; export check: async func(mode: u32) -> u32; }}'''.encode()
    packages = adapter_pair(root, "drain", contract, ("bridge",))
    wire = "demo:drain/wire@1.0.0"
    # The reader returns a future at once and then takes at most four bytes at a time.
    # It drops the stream after the limit and reports how many bytes it read.
    core = exec_checked("wasm-tools", "parse", "-", input=f'''(module
  (import "[export]{wire}" "[async-lower][stream-read-0]sink" (func $read (param i32 i32 i32) (result i32)))
  (import "[export]{wire}" "[stream-drop-readable-0]sink" (func $drop (param i32)))
  (import "[export]{wire}" "[future-new-1]sink" (func $new (result i64)))
  (import "[export]{wire}" "[async-lower][future-write-1]sink" (func $write (param i32 i32) (result i32)))
  (import "[export]{wire}" "[task-return]sink" (func $return (param i32)))
  (import "$root" "[waitable-set-new]" (func $set (result i32)))
  (import "$root" "[waitable-join]" (func $join (param i32 i32)))
  (memory (export "memory") 1)
  (global $stream (mut i32) (i32.const 0))
  (global $future (mut i32) (i32.const 0))
  (global $waiting (mut i32) (i32.const 0))
  (global $limit (mut i32) (i32.const 0))
  (global $total (mut i32) (i32.const 0))
  (global $sum (mut i32) (i32.const 0))
  (func $finish (result i32)
    (call $join (global.get $stream) (i32.const 0))
    (call $drop (global.get $stream))
    (i32.store (i32.const 32) (global.get $total))
    (drop (call $write (global.get $future) (i32.const 32)))
    (i32.const 0))
  (func $advance (param $status i32) (result i32) (local $at i32) (local $count i32)
    (loop $next
      (if (i32.ne (local.get $status) (i32.const -1)) (then
        (local.set $count (i32.shr_u (local.get $status) (i32.const 4)))
        (global.set $total (i32.add (global.get $total) (local.get $count)))
        (local.set $at (i32.const 0))
        (block $added (loop $add
          (br_if $added (i32.eq (local.get $at) (local.get $count)))
          (global.set $sum (i32.add (global.get $sum) (i32.load8_u offset=16 (local.get $at))))
          (local.set $at (i32.add (local.get $at) (i32.const 1)))
          (br $add)))
        (if (i32.or (i32.and (local.get $status) (i32.const 15)) (i32.ge_u (global.get $total) (global.get $limit)))
          (then (return (call $finish))))
        (local.set $status (call $read (global.get $stream) (i32.const 16) (i32.const 4)))
        (br $next))))
    (i32.or (i32.const 2) (i32.shl (global.get $waiting) (i32.const 4))))
  (func (export "[async-lift]{wire}#sink") (param $data i32) (param $limit i32) (result i32) (local $ends i64)
    (global.set $stream (local.get $data))
    (global.set $limit (local.get $limit))
    (global.set $total (i32.const 0))
    (global.set $sum (i32.const 0))
    (global.set $waiting (call $set))
    (call $join (local.get $data) (global.get $waiting))
    (local.set $ends (call $new))
    (global.set $future (i32.wrap_i64 (i64.shr_u (local.get $ends) (i64.const 32))))
    (call $return (i32.wrap_i64 (local.get $ends)))
    (call $advance (i32.const 0)))
  (func (export "[callback][async-lift]{wire}#sink") (param $event i32) (param $handle i32) (param $status i32) (result i32)
    (call $advance (local.get $status)))
  (func (export "{wire}#sum") (result i32) (global.get $sum)))'''.encode())
    stage = root / "stage"
    stage.mkdir()
    put(stage / "peer.wit", contract)
    put(stage / "peer.core.wasm", core)
    exec_checked("wasm-tools", "component", "embed", stage / "peer.wit", stage / "peer.core.wasm", "--world", "peer",
                 "-o", stage / "peer.embedded.wasm")
    exec_checked("wasm-tools", "component", "new", stage / "peer.embedded.wasm", "-o", stage / "peer.wasm")
    bridge, run = packages["bridge"]
    put(bridge / "logic.dx", b'''(import std/array)
(import std/byte-array)
(import incoming)
(import wit-type)
(fn bytes [] byte-array/T (byte-array/of-array (array/literal _ 1 2 3 4 5 6 7 8 9 10)))
(export/fn root--check [(mode i32/T)] i32/T
  (let/* [
    ([writer reader] (wit-type/create--stream--u8))
    (count (incoming/wire--sink reader (if (= mode 1) 12 1000)))
    (first (wit-type/write--stream--u8 writer (bytes)))
    (second (wit-type/write--stream--u8 writer (bytes)))
    (third (wit-type/write--stream--u8 writer (byte-array/repeat 0 0)))
    (_ (wit-type/close--stream--u8 writer))
    (_ (if (= mode 2) (wit-type/close--stream--u8 writer) ()))
    (total (wit-type/await--future--u32 count))
    (sum (incoming/wire--sum))]
    (if (= mode 1)
      (if (and first (! second) (! third) (= total 14) (= sum 65)) 73 (trap))
      (if (and first second third (= total 20) (= sum 110)) 74 (trap)))))''')
    publish_component(bridge, run, stage / "peer.wasm", "wire", wire, [(name, signature) for name, _, signature in functions])
    binary = compose_bridge(root, run)
    check_invocations(binary, (("check(0)", "74"), ("check(1)", "73")))
    # A stream can only be closed once.
    failed = subprocess.run(("wasmtime", "run", "--invoke", "check(2)", binary), capture_output=True)
    assert failed.returncode == 134 and b"unreachable" in failed.stderr, failed


def written_streams(root, contract):
    (root / "wit").mkdir(parents=True)
    put(root / "wit/cli.wit", contract)
    put(root / "lib.dx", b'''(library "writer"
  (target writer (component "adapter.dx")
    (world "wasi:cli/writer@0.3.0" (path "wit"))))''')
    put(root / "main.dx", b'''(import std/byte-array)
(import std/pair)
(import std/result)
(import incoming)
(import wit-type)
(fn numbered [(size i32/T)] byte-array/T
  (let bytes (byte-array/repeat 0 size)
    (do (fill bytes 0) bytes)))
(fn fill [(bytes byte-array/T) (at i32/T)] unit/T
  (if (= at (byte-array/length bytes)) ()
    (do (byte-array/set bytes at (i32/& (+ at (i32/>>> at 8)) 255)) (fill bytes (+ at 1)))))
; Stops early once the reader is gone.
(fn repeat [(writer wit-type/writer--stream--u8) (bytes byte-array/T) (left i32/T)] bool/T
  (or (= left 0) (and (wit-type/write--stream--u8 writer bytes) (repeat writer bytes (- left 1)))))
(export/fn run--run [] (result/T unit/T unit/T)
  (let/* [
    ([writer reader] (wit-type/create--stream--u8))
    (finished (incoming/stdout--write-via-stream reader))
    (accepted (and (repeat writer (numbered 3) 2) (wit-type/write--stream--u8 writer (numbered 0))
      (repeat writer (numbered 300000) 4)))
    (_ (wit-type/close--stream--u8 writer))
    (saved (wit-type/await--future--result--unit--enum--error-code finished))]
    (match (pair/make accepted saved)
      ([true (Ok _)] (variant _ Ok ()))
      (_ (variant _ Err ())))))''')
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    run(0, "deps", "--wit", "--target", "writer", "--write-adapters", "main")
    run(0, "fmt", "--check", "wit-type.dx")
    binary = root / "writer.wasm"
    run(0, "build", "--target", "writer", "-o", binary)
    command = ("wasmtime", "run", "-S", "p3", "-W", "gc=y,tail-call=y,function-references=y", binary)
    written = subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True)
    numbered = bytes((at + (at >> 8)) & 255 for at in range(300000))
    assert written.returncode == 0 and written.stdout == numbered[:3] * 2 + numbered * 4, (written.returncode, len(written.stdout), written.stderr)
    # A closed pipe makes the host drop the readable end.
    reader, writer = os.pipe()
    os.close(reader)
    with open(writer, "wb") as output:
        stopped = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.PIPE, timeout=60)
    assert stopped.returncode == 1 and b"trap" not in stopped.stderr, stopped


def documented_streams(root, contract):
    """Builds and runs each complete WASI 0.3 program in the component reference."""
    page = Path("docs/spec/components.md").read_text()
    programs = [text for text in re.findall(r"^```lisp\n(.*?)^```$", page, re.MULTILINE | re.DOTALL) if "--write-via-stream" in text]
    for index, (program, world, source, expected) in enumerate(zip(
            programs, ("writer", "filter"), (b"", b"one\ntwo\n"), (b"hello\n", b"one\ntwo\n"), strict=True)):
        package = root / str(index)
        (package / "wit").mkdir(parents=True)
        put(package / "wit/cli.wit", contract)
        put(package / "lib.dx", f'''(library "documented"
  (target command (component "adapter.dx")
    (world "wasi:cli/{world}@0.3.0" (path "wit"))))'''.encode())
        put(package / "main.dx", ("(import std/result)\n(import std/utf8)\n(import incoming)\n(import wit-type)\n" + program).encode())
        run = launcher(package, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
        run(0, "deps", "--wit", "--target", "command", "--write-adapters", "main")
        run(0, "build", "--target", "command", "-o", package / "program.wasm")
        printed = subprocess.run(("wasmtime", "run", "-S", "p3", "-W", "gc=y,tail-call=y,function-references=y", package / "program.wasm"),
                                 input=source, capture_output=True)
        assert printed.returncode == 0 and printed.stdout == expected, printed


def wasi_streams(root):
    # These declarations are the subset of WASI 0.3.0 that a filter needs.
    result = "future<result<_, error-code>>"
    contract = f'''package wasi:cli@0.3.0;
      interface types {{ enum error-code {{ io, illegal-byte-sequence, pipe }} }}
      interface stdin {{ use types.{{error-code}}; read-via-stream: func() -> tuple<stream<u8>, {result}>; }}
      interface stdout {{ use types.{{error-code}}; write-via-stream: func(data: stream<u8>) -> {result}; }}
      interface run {{ run: async func() -> result; }}
      world filter {{ import stdin; import stdout; export run; }}
      world writer {{ import stdout; export run; }}'''.encode()
    (root / "wit").mkdir(parents=True)
    put(root / "wit/cli.wit", contract)
    put(root / "lib.dx", b'''(library "filter"
  (target filter (component "adapter.dx")
    (world "wasi:cli/filter@0.3.0" (path "wit"))))''')
    written_streams(root / "writer", contract)
    documented_streams(root / "documented", contract)
    put(root / "main.dx", b'''(import std/byte-array)
(import std/option)
(import std/result)
(import incoming)
(import wit-type)
; Skips one line of at most 64 bytes and copies the rest.
(fn skip-line [(stream wit-type/stream--u8) (left i32/T)] bool/T
  (if (= left 0) false
    (match (wit-type/read--stream--u8 stream 1)
      ((Some bytes) (or (= (byte-array/get bytes 0) 10) (skip-line stream (- left 1))))
      (_ false))))
(export/fn run--run [] (result/T unit/T unit/T)
  (let [stream finished] (incoming/stdin--read-via-stream)
    (if (skip-line stream 64)
      (let written (incoming/stdout--write-via-stream stream)
        (do
          (try/result (wit-type/await--future--result--unit--enum--error-code written) :map-error (lambda [_] ()))
          (result/map-error (wit-type/await--future--result--unit--enum--error-code finished) (lambda [_] ()))))
      (variant _ Err ()))))''')
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    run(0, "deps", "--wit", "--target", "filter", "--write-adapters", "main")
    binary = root / "filter.wasm"
    run(0, "build", "--target", "filter", "-o", binary)
    command = ("wasmtime", "run", "-S", "p3", "-W", "gc=y,tail-call=y,function-references=y", binary)
    body = bytes(range(256)) * 4096
    copied = subprocess.run(command, input=b"heading\n" + body, capture_output=True)
    assert copied.returncode == 0 and copied.stdout == body and not copied.stderr, (copied.returncode, len(copied.stdout), copied.stderr)
    for source in (b"", b"no line ending", b"x" * 100 + b"\n"):
        failed = subprocess.run(command, input=source, capture_output=True)
        assert failed.returncode == 1 and not failed.stdout, failed


def adapter_files(root):
    app = root / "app"
    (app / "wit").mkdir(parents=True)
    (app / "src").mkdir()
    put(app / "lib.dx", b'''(library "files"
      (source "src")
      (target guest (component "src/entry.dx") (world "demo:files/guest@1.0.0"))
      (target plain (component "src/entry.dx") (world "demo:files/plain@1.0.0"))
      (target clash (component "src/incoming.dx") (world "demo:files/guest@1.0.0")))''')
    contract = b'''package demo:files@1.0.0;
      world guest { import read: func() -> string; export answer: func() -> string; }
      world plain { export answer: func(value: u32) -> u32; }'''
    put(app / "wit/api.wit", contract)
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    # Generated module paths use the physical workspace directory.
    source = (app / "src").resolve()

    def adapters(status, action, target="guest", module="logic"):
        return run(status, "deps", "--workspace", ".", "--wit", "--target", target, action, module, "app")

    def listing():
        return {path.name: path.read_bytes() for path in source.iterdir()}

    names = ("wit-type.dx", "incoming.dx", "entry.dx")
    missing = adapters(1, "--check-adapters")
    assert all(f"Missing generated module: {source / name}" in missing for name in names), missing
    assert listing() == {}
    assert adapters(0, "--write-adapters").splitlines() == [str(source / name) for name in names]
    written = listing()
    flags = ("deps", "--workspace", ".", "--wit", "--target", "guest")
    for name, options in zip(names, (("--type-declarations",), ("--import-declarations",), ("--export-adapters", "logic"))):
        assert written[name].decode() == run(0, *flags, *options, "app")
    put(source / "logic.dx", b"(import incoming)\n(export/fn root--answer [] text/T (incoming/root--read))")
    run(0, "check", "--workspace", ".", source / "entry.dx")
    times = {name: (source / name).stat().st_mtime_ns for name in names}
    assert adapters(0, "--write-adapters") == "" == adapters(0, "--check-adapters")
    assert times == {name: (source / name).stat().st_mtime_ns for name in names}

    # A new world version updates its generated files.
    (app / "wit/api.wit").write_bytes(contract.replace(b"@1.0.0", b"@1.1.0"))
    manifest = app / "lib.dx"
    manifest.write_bytes(manifest.read_bytes().replace(b"@1.0.0", b"@1.1.0"))
    outdated = adapters(1, "--check-adapters")
    assert all(f"Outdated generated module: {source / name}" in outdated for name in names), outdated
    assert {name: listing()[name] for name in names} == written
    adapters(0, "--write-adapters")
    adapters(0, "--check-adapters")

    # One refused destination leaves every other file alone.
    for name in names:
        kept = (source / name).read_bytes()
        for replacement in (b"", b"(fn main [] unit/T ())\n", b"; @module\n; Handles requests.\n"):
            (source / name).write_bytes(replacement)
            for other in names:
                if other != name:
                    (source / other).write_bytes(written[other])
            before = listing()
            assert "Refusing to replace a file that dX did not generate" in adapters(1, "--write-adapters")
            assert listing() == before
        (source / name).write_bytes(kept)
    entry = source / "entry.dx"
    target = root / "elsewhere.dx"
    saved = entry.read_bytes()
    target.write_bytes(saved)
    entry.unlink()
    entry.symlink_to(target)
    assert "Expected a readable regular file" in adapters(1, "--write-adapters")
    assert entry.is_symlink() and target.read_bytes() == saved
    entry.unlink()

    for path in source.iterdir():
        path.unlink()
    assert adapters(0, "--write-adapters", "plain").splitlines() == [str(entry)]
    for module in ("entry", "incoming", "wit-type"):
        assert "that file is generated" in adapters(1, "--write-adapters", module=module)
    assert "reserved for a generated module" in adapters(1, "--write-adapters", "clash")
    assert set(listing()) == {"entry.dx"}


def wasi_resources(root):
    """Writes through a host-owned stream and waits on a list of borrowed timers."""
    version = "0.2.6"
    packages = {
        "wit": f"""package demo:streams@1.0.0;
          world guest {{
            import wasi:io/streams@{version}; import wasi:io/poll@{version};
            import wasi:cli/stdout@{version}; import wasi:clocks/monotonic-clock@{version};
            export run: func() -> u32;
          }}""",
        "io": f"""package wasi:io@{version};
          interface error {{ resource error {{ to-debug-string: func() -> string; }} }}
          interface poll {{
            resource pollable {{ ready: func() -> bool; block: func(); }}
            poll: func(in: list<borrow<pollable>>) -> list<u32>;
          }}
          interface streams {{
            use error.{{error}};
            variant stream-error {{ last-operation-failed(error), closed }}
            resource output-stream {{
              blocking-write-and-flush: func(contents: list<u8>) -> result<_, stream-error>;
            }}
          }}""",
        "cli": f"package wasi:cli@{version}; interface stdout {{ use wasi:io/streams@{version}.{{output-stream}}; "
               "get-stdout: func() -> output-stream; }",
        "clocks": f"package wasi:clocks@{version}; interface monotonic-clock {{ use wasi:io/poll@{version}.{{pollable}}; "
                  "subscribe-duration: func(when: u64) -> pollable; }",
    }
    for name, source in packages.items():
        (root / name).mkdir(parents=True)
        put(root / name / "api.wit", source.encode())
    put(root / "lib.dx", b'''(library "streams" (target entry (component "adapter.dx")
      (world "demo:streams/guest@1.0.0" (depend (path "io")) (depend (path "cli")) (depend (path "clocks")))))''')
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    command = ("deps", "--wit", "--target", "entry")
    put(root / "wit-type.dx", run(0, *command, "--type-declarations").encode())
    put(root / "incoming.dx", run(0, *command, "--import-declarations").encode())
    put(root / "adapter.dx", run(0, *command, "--export-adapters", "logic").encode())
    put(root / "logic.dx", b'''(import std/array)
(import std/result)
(import std/utf8)
(import incoming)
(import wit-type)
(export/fn root--run [] i32/T
  (let/* [
    (out (incoming/stdout--get-stdout))
    (bytes (match (utf8/encode "stream ready\\n") ((Ok bytes) bytes) (_ (trap))))
    (written (result/is-ok (incoming/streams--output-stream--blocking-write-and-flush out bytes)))
    (slow (incoming/monotonic-clock--subscribe-duration (i64/literal "60000000000")))
    (fast (incoming/monotonic-clock--subscribe-duration (i64/literal "1000")))
    (ready (incoming/poll--poll (array/literal _ slow fast)))]
    (do
      (wit-type/drop--pollable slow)
      (wit-type/drop--pollable fast)
      (wit-type/drop--output-stream out)
      (if (and written (= (array/length ready) 1)) (+ 40 (array/get ready 0)) (trap)))))''')
    binary = root / "guest.wasm"
    run(0, "build", "--target", "entry", "-o", binary)
    assert exec_checked("wasmtime", "run", "--invoke", "run()", binary) == b"stream ready\n41\n"


def scalar_list_adapters(root):
    cases = {
        "s8": ("i32", "[-128, 127, -1, 0]", "[0,-1,127,-128]"),
        "s16": ("i32", "[-32768, 32767, -129, 1]", "[1,-129,32767,-32768]"),
        "u16": ("i32", "[0, 65535, 32768, 256]", "[256,32768,65535,0]"),
        "s32": ("i32", "[-2147483648, 2147483647, 0]", "[0,2147483647,-2147483648]"),
        "u32": ("i32", "[4294967295, 2147483648, 0]", "[0,2147483648,4294967295]"),
        "s64": ("i64", "[-9223372036854775808, 9223372036854775807, -1]", "[-1,9223372036854775807,-9223372036854775808]"),
        "u64": ("i64", "[18446744073709551615, 9223372036854775808, 0]", "[0,9223372036854775808,18446744073709551615]"),
        "f32": ("f32", "[1.25, -2.5, 3.75]", "[3.75,-2.5,1.25]"),
        "f64": ("f64", "[1.125, -2.25, 3.5]", "[3.5,-2.25,1.125]"),
        "bool": ("bool", "[true, false, false]", "[false,false,true]"),
        "char": ("i32", "['a', '🧪']", "['🧪','a']"),
    }
    declarations = "\n".join(f"turn-{tag}: func(value: list<{tag}>) -> list<{tag}>;" for tag in cases)
    exports = "\n".join(f"export {line}" for line in declarations.splitlines())
    fields = ", ".join(f"values-{tag}: list<{tag}>" for tag in cases)
    contract = f'''package demo:array@1.0.0;
      interface values {{
        {declarations}
        record payload {{ {fields} }}
        record packet {{ left: u32, inner: payload, right: u32 }}
        wide: func(value: packet) -> packet;
      }}
      world provider {{ export values; }}
      world bridge {{
        import values;
        {exports}
        export check: func() -> u32;
      }}'''.encode()
    packages = {}
    for target in ("provider", "bridge"):
        folder = root / target
        (folder / "wit").mkdir(parents=True)
        put(folder / "wit/api.wit", contract)
        put(folder / "lib.dx", f'''(library "arrays-{target}"
          (target entry (component "adapter.dx") (world "demo:array/{target}@1.0.0")))'''.encode())
        generate = launcher(folder, {**os.environ, "DX_CACHE_DIR": str(folder / "cache")})
        command = ("deps", "--wit", "--target", "entry")
        types = generate(0, *command, "--type-declarations")
        assert "(import std/array)" in types and "std/byte-array" not in types and "std/utf8" not in types, types
        put(folder / "wit-type.dx", types.encode())
        put(folder / "adapter.dx", generate(0, *command, "--export-adapters", "logic").encode())
        packages[target] = (folder, generate)

    provider, serve = packages["provider"]
    definitions = "\n".join(
        f"(export/fn values--turn-{tag} [(value (array/T {typ}/T))] (array/T {typ}/T) (reversed value))"
        for tag, (typ, _, _) in cases.items())
    put(provider / "logic.dx", f'''(import std/array)
(import wit-type)
(fn (reversed T) [(items (array/T T))] (array/T T)
  (let count (array/length items)
    (array/init count (lambda [index] (array/get items (- (- count 1) index))))))
{definitions}
(export/fn values--wide [(value wit-type/record--packet)] wit-type/record--packet
  (new wit-type/record--packet (get value right) (get value inner) (get value left)))'''.encode())
    bridge, run = packages["bridge"]
    put(bridge / "incoming.dx", run(0, "deps", "--wit", "--target", "entry", "--import-declarations").encode())
    definitions = "\n".join(
        f"(export/fn root--turn-{tag} [(value (array/T {typ}/T))] (array/T {typ}/T) (incoming/values--turn-{tag} value))"
        for tag, (typ, _, _) in cases.items())
    empty_fields = " ".join(
        "values" if tag == "s16" else f"(array/literal {typ}/T)" for tag, (typ, _, _) in cases.items())
    put(bridge / "logic.dx", f'''(import incoming)
(import wit-type)
{definitions}
(fn packet [(values (array/T i32/T))] wit-type/record--packet
  (new wit-type/record--packet 17 (new wit-type/record--payload {empty_fields}) 29))
(export/fn root--check [] i32/T
  (let/* [
    (mark (wit-type/area-mark))
    (input (array/literal i32/T -32768 32767))
    (first (incoming/values--wide (packet input)))
    (_ (array/set input 0 -257))
    (second (incoming/values--wide (packet input)))
    (empty (incoming/values--wide (packet (array/literal i32/T))))]
    (if (and (= mark (wit-type/area-mark))
             (= (get first left) 29) (= (get first right) 17)
             (= (array/get (get (get first inner) values-s16) 0) -32768)
             (= (array/get (get (get first inner) values-s16) 1) 32767)
             (= (array/get (get (get second inner) values-s16) 0) -257)
             (= (array/length (get (get empty inner) values-s16)) 0))
      61 (trap))))'''.encode())
    serve(0, "fmt", "--check", "wit-type.dx", "adapter.dx")
    run(0, "fmt", "--check", "wit-type.dx", "adapter.dx", "incoming.dx")
    stage = root / "stage"
    stage.mkdir()
    serve(0, "build", "--target", "entry", "-o", stage / "values.wasm")
    (bridge / "host/values").mkdir(parents=True)
    payload = f"record payload {{ {fields} }}"
    packet = f"record packet {{ left: u32, inner: {payload}, right: u32 }}"
    functions = [(f"turn-{tag}", f"(value: list<{tag}>) -> list<{tag}>") for tag in cases]
    functions.append(("wide", f"(value: {packet}) -> {packet}"))
    put(bridge / "host/values/provider.json", json.dumps({
        "id": "values", "module": "demo:array/values@1.0.0", "platform": "linux-x86-64",
        "abi": "component", "features": [],
        "functions": [{"name": name, "signature": sig, "grant": "values"} for name, sig in functions],
    }).encode())
    triple = "wasm32-unknown-unknown"
    inventory = stage / "values.json"
    put(inventory, json.dumps({
        "format": "dx-artifacts-v1",
        "provider": {"target": "entry", "triple": triple, "profile": "release", "id": "values"},
        "files": [{"role": "component", "path": "values.wasm"}],
    }).encode())
    run(0, "build", "--target", "entry", "--publish-provider", triple, "release", "values", inventory)
    binary = root / "composed.wasm"
    run(0, "build", "--target", "entry", "--compose-providers", "linux-x86-64", triple, "release",
        "--grant", "values", "-o", binary)
    assert exec_checked("wasmtime", "run", "--invoke", "check()", binary).strip() == b"61"
    for tag, (_, values, expected) in cases.items():
        for argument, result in ((values, expected), ("[]", "[]")):
            output = exec_checked("wasmtime", "run", "--invoke", f"turn-{tag}({argument})", binary)
            assert output.decode().replace(" ", "").strip() == result, (tag, output, result)

    serve(0, "build", "--module", "--target", "entry")
    image = "".join(f"\\{byte:02x}" for byte in (provider / "adapter.core.wasm").read_bytes())
    wast = root / "list-ranges.wast"
    put(wast, f'''(module binary "{image}")
(assert_trap (invoke "demo:array/values@1.0.0#turn-u64" (i32.const 1) (i32.const 0)) "unreachable")
(assert_trap (invoke "demo:array/values@1.0.0#turn-u64" (i32.const 65528) (i32.const 2)) "unreachable")
(assert_trap (invoke "demo:array/values@1.0.0#turn-u64" (i32.const 0) (i32.const 536870912)) "unreachable")
(assert_trap (invoke "demo:array/values@1.0.0#turn-u64" (i32.const 0) (i32.const -1)) "unreachable")
(assert_return (invoke "demo:array/values@1.0.0#turn-u64" (i32.const 65536) (i32.const 0)) (i32.const 0))
(assert_return (invoke "cabi_post_demo:array/values@1.0.0#turn-u64" (i32.const 0)))
(register "scalar-lists")
(module
  (import "scalar-lists" "memory" (memory 1))
  (import "scalar-lists" "demo:array/values@1.0.0#turn-bool" (func $bool (param i32 i32) (result i32)))
  (import "scalar-lists" "demo:array/values@1.0.0#turn-char" (func $char (param i32 i32) (result i32)))
  (import "scalar-lists" "demo:array/values@1.0.0#turn-f32" (func $f32 (param i32 i32) (result i32)))
  (import "scalar-lists" "demo:array/values@1.0.0#turn-f64" (func $f64 (param i32 i32) (result i32)))
  (import "scalar-lists" "cabi_post_demo:array/values@1.0.0#turn-bool" (func $post-bool (param i32)))
  (import "scalar-lists" "cabi_post_demo:array/values@1.0.0#turn-f32" (func $post-f32 (param i32)))
  (import "scalar-lists" "cabi_post_demo:array/values@1.0.0#turn-f64" (func $post-f64 (param i32)))
  (func (export "nonzero-bool") (result i32)
    (local $descriptor i32)
    i32.const 1024 i32.const 2 i32.store8
    i32.const 1024 i32.const 1 call $bool local.tee $descriptor
    i32.load i32.load8_u
    local.get $descriptor call $post-bool)
  (func (export "invalid-char") (result i32)
    i32.const 1024 i32.const 55296 i32.store
    i32.const 1024 i32.const 1 call $char)
  (func (export "nan32-bits") (result i32)
    (local $descriptor i32)
    i32.const 1024 i32.const -4194303 i32.store
    i32.const 1024 i32.const 1 call $f32 local.tee $descriptor
    i32.load i32.load
    local.get $descriptor call $post-f32)
  (func (export "nan64-bits") (result i64)
    (local $descriptor i32)
    i32.const 1024 i64.const -2251799813685247 i64.store
    i32.const 1024 i32.const 1 call $f64 local.tee $descriptor
    i32.load i64.load
    local.get $descriptor call $post-f64))
(assert_return (invoke "nonzero-bool") (i32.const 1))
(assert_trap (invoke "invalid-char") "unreachable")
(assert_return (invoke "nan32-bits") (i32.const 2143289344))
(assert_return (invoke "nan64-bits") (i64.const 9221120237041090560))
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", wast)


def byte_list_adapters(root):
    contract = b'''package demo:bytes@1.0.0;
      interface data {
        type bytes = list<u8>;
        record packet { prefix: u32, payload: bytes, suffix: u32 }
        echo: func(value: bytes) -> bytes;
        reflect: func(value: packet) -> packet;
      }
      world provider { export data; }
      world bridge {
        import data;
        export echo: func(value: list<u8>) -> list<u8>;
        export check: func() -> u32;
      }'''
    packages = {}
    for target in ("provider", "bridge"):
        folder = root / target
        (folder / "wit").mkdir(parents=True)
        put(folder / "wit/api.wit", contract)
        put(folder / "lib.dx", f'''(library "bytes-{target}"
          (target entry (component "adapter.dx") (world "demo:bytes/{target}@1.0.0")))'''.encode())
        generate = launcher(folder, {**os.environ, "DX_CACHE_DIR": str(folder / "cache")})
        command = ("deps", "--wit", "--target", "entry")
        types = generate(0, *command, "--type-declarations")
        assert "(import std/byte-array)" in types and "std/utf8" not in types, types
        put(folder / "wit-type.dx", types.encode())
        put(folder / "adapter.dx", generate(0, *command, "--export-adapters", "logic").encode())
        packages[target] = (folder, generate)

    provider, serve = packages["provider"]
    put(provider / "logic.dx", b'''(import std/byte-array)
(import wit-type)
(export/fn data--echo [(value byte-array/T)] byte-array/T value)
(export/fn data--reflect [(value wit-type/record--packet)] wit-type/record--packet
  (new wit-type/record--packet (get value suffix) (get value payload) (get value prefix)))''')
    bridge, run = packages["bridge"]
    put(bridge / "bytes.test.dx", b'''(import std/byte-array)
(import std/iter)
(import wit-type)

(fn pattern [(i i32/T)] i32/T (i32/& (* 157 i) 255))

(fn check-size [(size i32/T)] bool/T
  (let/* [
    (mark (wit-type/area-mark))
    (start (- (* 65536 (memory/size wit-type/abi-memory)) size))
    (_ (iter/for-each (iter/range 0 size) (lambda [i]
      (memory/store-byte wit-type/abi-memory (+ start i) (pattern i)))))
    (bytes (wit-type/read-bytes start size))
    (_ (memory/fill wit-type/abi-memory (- mark 1) 77 (+ size 2)))
    (part (wit-type/lower-bytes bytes))
    (valid (and (= (byte-array/length bytes) size) (= (get part size) size)
      (= (get part start) (if (= size 0) 0 mark))
      (= (memory/load-byte wit-type/abi-memory (- mark 1)) 77)
      (= (memory/load-byte wit-type/abi-memory (+ mark size)) 77)
      (iter/all (iter/range 0 size) (lambda [i]
        (and (= (byte-array/get bytes i) (pattern i))
          (= (memory/load-byte wit-type/abi-memory (+ mark i)) (pattern i)))))))]
    (do (wit-type/restore-areas mark) valid)))

(test "byte payloads at the end of memory preserve every byte and leave adjacent storage intact"
  (iter/all (iter/range 0 25) check-size))''')
    assert "1 passed, 0 failed" in run(0, "test", "bytes.test.dx")
    put(bridge / "incoming.dx", run(0, "deps", "--wit", "--target", "entry", "--import-declarations").encode())
    put(bridge / "logic.dx", b'''(import std/byte-array)
(import incoming)
(import wit-type)
(export/fn root--echo [(value byte-array/T)] byte-array/T (incoming/data--echo value))
(export/fn root--check [] i32/T
  (let/* [
    (mark (wit-type/area-mark))
    (input (byte-array/repeat 255 3))
    (_ (byte-array/set input 1 192))
    (_ (byte-array/set input 2 0))
    (first (incoming/data--reflect (new wit-type/record--packet 17 input 29)))
    (_ (byte-array/set input 0 128))
    (second (incoming/data--reflect (new wit-type/record--packet 31 input 43)))
    (empty (incoming/data--reflect (new wit-type/record--packet 47 (byte-array/repeat 0 0) 53)))]
    (if (and (= mark (wit-type/area-mark))
             (= (get first prefix) 29) (= (get first suffix) 17)
             (= (get second prefix) 43) (= (get second suffix) 31)
             (= (get empty prefix) 53) (= (get empty suffix) 47)
             (= (byte-array/length (get empty payload)) 0)
             (= (byte-array/length (get first payload)) 3)
             (= (byte-array/get (get first payload) 0) 255)
             (= (byte-array/get (get first payload) 1) 192)
             (= (byte-array/get (get first payload) 2) 0)
             (= (byte-array/get (get second payload) 0) 128))
      59 (trap))))''')
    serve(0, "fmt", "--check", "wit-type.dx", "adapter.dx")
    run(0, "fmt", "--check", "wit-type.dx", "adapter.dx", "incoming.dx")
    stage = root / "stage"
    stage.mkdir()
    serve(0, "build", "--target", "entry", "-o", stage / "data.wasm")
    (bridge / "host/data").mkdir(parents=True)
    alias = "type bytes = list<u8>"
    packet = f"record packet {{ prefix: u32, payload: {alias}, suffix: u32 }}"
    put(bridge / "host/data/provider.json", json.dumps({
        "id": "data", "module": "demo:bytes/data@1.0.0", "platform": "linux-x86-64",
        "abi": "component", "features": [], "functions": [
            {"name": "echo", "signature": f"(value: {alias}) -> {alias}", "grant": "data"},
            {"name": "reflect", "signature": f"(value: {packet}) -> {packet}", "grant": "data"},
        ],
    }).encode())
    triple = "wasm32-unknown-unknown"
    inventory = stage / "data.json"
    put(inventory, json.dumps({
        "format": "dx-artifacts-v1",
        "provider": {"target": "entry", "triple": triple, "profile": "release", "id": "data"},
        "files": [{"role": "component", "path": "data.wasm"}],
    }).encode())
    run(0, "build", "--target", "entry", "--publish-provider", triple, "release", "data", inventory)
    binary = root / "composed.wasm"
    run(0, "build", "--target", "entry", "--compose-providers", "linux-x86-64", triple, "release",
        "--grant", "data", "-o", binary)
    assert exec_checked("wasmtime", "run", "--invoke", "check()", binary).strip() == b"59"
    for values in ([], [0, 255, 192, 128, 0, 127], list(range(245, 256)) + list(range(8))):
        output = exec_checked("wasmtime", "run", "--invoke", f"echo({values})", binary)
        assert json.loads(output) == values, output


def string_export_adapters(root):
    (root / "wit").mkdir(parents=True)
    (root / "host/text").mkdir(parents=True)
    (root / "host/relay").mkdir()
    (root / "stage").mkdir()
    put(root / "lib.dx", b'''(library "strings"
      (target direct (component "direct.dx") (world "demo:strings/direct@1.0.0"))
      (target guest (component "guest.dx") (world "demo:strings/guest@1.0.0")))''')
    extra = ", ".join(f"extra-a{index}: u32" for index in range(11))
    wide = ", ".join(f"extra-a{index}: u32" for index in range(14))
    put(root / "wit/api.wit", f'''package demo:strings@1.0.0;
      interface text-api {{
        record message {{ value: string, code: u32, note: string }}
        join: func(first: string, second: string) -> string;
        identity: func(value: string) -> string;
        measure: func(value: string) -> u32;
        mirror: func(value: message) -> message;
        bulk: func(value: message, {wide}) -> message;
      }}
      interface relay {{ echo: func(value: string) -> string; invalid: func() -> u32; }}
      world direct {{
        type label = string;
        record envelope {{ label: label, sequence: u64, note: string, active: bool }}
        export join: func(first: string, second: string) -> string;
        export identity: func(value: label) -> label;
        export measure: func(value: label) -> u32;
        export mirror: func(value: envelope) -> envelope;
        export broken: func() -> envelope;
        export bulk: func(value: envelope, {extra}) -> envelope;
      }}
      world guest {{ import text-api; import relay; export check: func() -> u32; }}
      world bridge {{ import text-api; export relay; }}
      world provider {{ export text-api; }}'''.encode())
    run = launcher(root, {**os.environ, "DX_CACHE_DIR": str(root / "cache")})
    direct = ("--wit", "--target", "direct")
    put(root / "wit-type.dx", run(0, "deps", *direct, "--type-declarations").encode())
    put(root / "direct.dx", run(0, "deps", *direct, "--export-adapters", "logic").encode())
    run(0, "fmt", "--check", "wit-type.dx", "direct.dx")
    parameters = " ".join(f"(extra-a{index} i32/T)" for index in range(11))
    put(root / "logic.dx", f'''(import std/text)
(import wit-type)
(export/fn root--join [(first text/T) (second text/T)] text/T (text/format second "/" first))
(export/fn root--identity [(value text/T)] text/T value)
(export/fn root--measure [(value text/T)] i32/T (text/code-unit-length value))
(export/fn root--mirror [(value wit-type/record--envelope)] wit-type/record--envelope
  (new wit-type/record--envelope (get value note) (get value sequence) (get value label) (get value active)))
(export/fn root--broken [] wit-type/record--envelope
  (new wit-type/record--envelope "first payload" (i64/from-i32 7) (text/slice-code-units "🧪" 0 1) true))
(export/fn root--bulk [(value wit-type/record--envelope) {parameters}] wit-type/record--envelope
  (new wit-type/record--envelope (get value note) (i64/from-i32 (+ extra-a0 extra-a10)) (get value label) (get value active)))'''.encode())
    direct_binary = root / "direct.wasm"
    run(0, "build", "--target", "direct", "-o", direct_binary)
    for first, second in (("déjà 🧪", "東京"), ("", "é"), ("", ""), ("a\0b", "é"),
                          ("abcdefg\0ijklmnopq", "1234567éABC🧪"),
                          ("abcdefgh" * 16 + "X🍋\0é", "0123456789" * 16 + "東京")):
        arguments = ", ".join(json.dumps(value, ensure_ascii=False).replace(r"\u0000", r"\u{0}") for value in (first, second))
        result = exec_checked("wasmtime", "run", "--invoke", f"join({arguments})", direct_binary)
        assert json.loads(result.replace(br"\u{0}", br"\u0000")) == f"{second}/{first}", result
    assert exec_checked("wasmtime", "run", "--invoke", 'measure("\ufeffA")', direct_binary).strip() == b"2"
    assert json.loads(exec_checked("wasmtime", "run", "--invoke", 'identity("")', direct_binary)) == ""
    record = '{label: "東京", sequence: 4294967299, note: "é🧪", active: true}'
    extra_values = ", ".join(str(index + 1) for index in range(11))
    for invocation, sequence in ((f"mirror({record})", 4294967299), (f"bulk({record}, {extra_values})", 12)):
        result = exec_checked("wasmtime", "run", "--invoke", invocation, direct_binary).decode().strip()
        assert result.replace(" ", "") == f'{{label:"é🧪",sequence:{sequence},note:"東京",active:true}}', result

    module = "demo:strings/text-api@1.0.0"
    relay = "demo:strings/relay@1.0.0"
    triple = "wasm32-unknown-unknown"
    record_signature = "record message { value: string, code: u32, note: string }"
    put(root / "host/text/provider.json", json.dumps({
        "id": "text", "module": module, "platform": "linux-x86-64", "abi": "component", "features": [],
        "functions": [{"name": name, "signature": sig, "grant": "text"} for name, sig in [
            ("join", "(first: string, second: string) -> string"), ("identity", "(value: string) -> string"),
            ("measure", "(value: string) -> u32"), ("mirror", f"(value: {record_signature}) -> {record_signature}"),
            ("bulk", f"(value: {record_signature}, {wide}) -> {record_signature}"),
        ]],
    }).encode())
    put(root / "host/relay/provider.json", json.dumps({
        "id": "relay", "module": relay, "platform": "linux-x86-64", "abi": "component", "features": [],
        "functions": [{"name": name, "signature": sig, "grant": "relay"}
                      for name, sig in [("echo", "(value: string) -> string"), ("invalid", "() -> u32")]],
    }).encode())
    nul_text = int.from_bytes(b"a\x00\xc3\xa9", "little", signed=True)
    put(root / "guest.dx", f'''(module/exports explicit)
(memory page 1 1)
(export "memory" (memory page))
(global (mut cursor) i32/T 128)
(export/import/fn join "{module}" "join" [i32/T i32/T i32/T i32/T i32/T] unit/T)
(export/import/fn echo "{relay}" "echo" [i32/T i32/T i32/T] unit/T)
(fn allocate [(old i32/T) (old-size i32/T) (alignment i32/T) (length i32/T)] i32/T
  (let start (global/get cursor)
    (if (and (= old 0) (= old-size 0) (= alignment 1) (<= length (- 65536 start)))
      (do (global/set cursor (+ start length)) start)
      (trap))))
(export "cabi_realloc" allocate)
(fn check [] i32/T
  (do
    (memory/store-i16 page 0 43459)
    (memory/store-i32 page 16 -1431855120)
    (join 0 2 16 4 64)
    (join 0 0 0 2 72)
    (memory/store-i32 page 32 {nul_text})
    (echo 32 4 80)
    (echo 0 0 88)
    (if (and (= (memory/load-i32 page 68) 7) (= (memory/load-i32 page 76) 3)
             (= (memory/load-i32 page 84) 9) (= (memory/load-i32 page 92) 5)
             (= (memory/load-i32 page (memory/load-i32 page 64)) -1431855120)
             (= (memory/load-u16 page (+ (memory/load-i32 page 64) 5)) 43459)
             (= (memory/load-byte page (+ (memory/load-i32 page 72) 2)) 47)
             (= (memory/load-i32 page (+ (memory/load-i32 page 80) 5)) {nul_text})
             (= (memory/load-byte page (+ (memory/load-i32 page 88) 4)) 47))
      73 (trap))))
(export "check" check)'''.encode())
    packages = {}
    for target in ("provider", "bridge"):
        folder = root / target
        (folder / "wit").mkdir(parents=True)
        put(folder / "wit/api.wit", (root / "wit/api.wit").read_bytes())
        put(folder / "lib.dx", f'''(library "strings-{target}"
          (target entry (component "adapter.dx") (world "demo:strings/{target}@1.0.0")))'''.encode())
        generate = launcher(folder, {**os.environ, "DX_CACHE_DIR": str(folder / "cache")})
        contract = ("--wit", "--target", "entry")
        put(folder / "wit-type.dx", generate(0, "deps", *contract, "--type-declarations").encode())
        put(folder / "adapter.dx", generate(0, "deps", *contract, "--export-adapters", "logic").encode())
        packages[target] = (folder, generate)

    provider, serve = packages["provider"]
    params = " ".join(f"(extra-a{index} i32/T)" for index in range(14))
    put(provider / "logic.dx", f'''(import std/text)
(import wit-type)
(export/fn text-api--join [(first text/T) (second text/T)] text/T (text/format second "/" first))
(export/fn text-api--identity [(value text/T)] text/T value)
(export/fn text-api--measure [(value text/T)] i32/T (text/code-unit-length value))
(export/fn text-api--mirror [(value wit-type/record--message)] wit-type/record--message value)
(export/fn text-api--bulk [(value wit-type/record--message) {params}] wit-type/record--message
  (new wit-type/record--message (get value value) (+ (get value code) (+ extra-a0 extra-a13)) (get value note)))'''.encode())
    bridge, generate = packages["bridge"]
    put(bridge / "incoming.dx", generate(0, "deps", "--wit", "--target", "entry", "--import-declarations").encode())
    extra_values = " ".join(str(index + 1) for index in range(14))
    put(bridge / "logic.dx", f'''(import std/text)
(import incoming)
(import wit-type)
(export/fn relay--echo [(value text/T)] text/T
  (let/* [
    (mark (wit-type/area-mark))
    (joined (incoming/text-api--join value "🧪"))
    (length (incoming/text-api--measure value))
    (mirrored (incoming/text-api--mirror (new wit-type/record--message joined length "東京")))
    (wide (incoming/text-api--bulk mirrored {extra_values}))]
    (if (and (text/= (get wide value) joined) (= (get wide code) (+ length 15)) (text/= (get wide note) "東京")
             (text/= (incoming/text-api--identity "") "") (= (wit-type/area-mark) mark))
      (get wide value)
      (trap))))
(export/fn relay--invalid [] i32/T
  (text/code-unit-length (incoming/text-api--join "first payload" (text/slice-code-units "🧪" 0 1))))'''.encode())
    generate(0, "fmt", "--check", "incoming.dx", "adapter.dx", "wit-type.dx")
    serve(0, "build", "--target", "entry", "-o", root / "stage/text.wasm")
    generate(0, "build", "--target", "entry", "-o", root / "stage/relay.wasm")
    for identifier in ("text", "relay"):
        inventory = root / f"stage/{identifier}.json"
        put(inventory, json.dumps({
            "format": "dx-artifacts-v1",
            "provider": {"target": "guest", "triple": triple, "profile": "release", "id": identifier},
            "files": [{"role": "component", "path": f"{identifier}.wasm"}],
        }).encode())
        run(0, "build", "--target", "guest", "--publish-provider", triple, "release", identifier, inventory)
    binary = root / "composed.wasm"
    run(0, "build", "--target", "guest", "--compose-providers", "linux-x86-64", triple, "release", "--grant", "text", "--grant", "relay", "-o", binary)
    assert exec_checked("wasmtime", "run", "--invoke", "check()", binary).strip() == b"73"

    generate(0, "build", "--module", "--target", "entry")
    bridge_image = "".join(f"\\{byte:02x}" for byte in (bridge / "adapter.core.wasm").read_bytes())
    bridge_wast = root / "utf8-import-ownership.wast"
    put(bridge_wast, f'''(module $text
  (func (export "join") (param i32 i32 i32 i32 i32) unreachable)
  (func (export "identity") (param i32 i32 i32) unreachable)
  (func (export "measure") (param i32 i32) (result i32) unreachable)
  (func (export "mirror") (param i32 i32 i32 i32 i32 i32) unreachable)
  (func (export "bulk") (param i32 i32) unreachable))
(register "{module}" $text)
(module binary "{bridge_image}")
(assert_trap (invoke "{relay}#invalid") "unreachable")
(assert_return (invoke "cabi_realloc" (i32.const 0) (i32.const 0) (i32.const 1) (i32.const 1)) (i32.const 8))
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", bridge_wast)

    run(0, "build", "--module", "--target", "direct")
    image = "".join(f"\\{byte:02x}" for byte in (root / "direct.core.wasm").read_bytes())
    wast = root / "utf8-ownership.wast"
    # Try each byte of a mixed group and the last byte after five complete ASCII groups.
    lanes = "\n".join(f'(assert_trap (invoke "bad-lane" (i32.const {lane})) "unreachable")' for lane in range(33))
    put(wast, f'''(module binary "{image}")
(assert_return (invoke "join" (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 0)) (i32.const 0))
(assert_trap (invoke "cabi_realloc" (i32.const 0) (i32.const 0) (i32.const 1) (i32.const 1)) "unreachable")
(assert_trap (invoke "cabi_post_join" (i32.const 4)) "unreachable")
(assert_return (invoke "cabi_post_join" (i32.const 0)))
(assert_trap (invoke "measure" (i32.const -1) (i32.const 1)) "unreachable")
(assert_trap (invoke "measure" (i32.const 65537) (i32.const 0)) "unreachable")
(assert_trap (invoke "broken") "unreachable")
(register "utf8-core")
(module
  (import "utf8-core" "memory" (memory 1))
  (import "utf8-core" "cabi_realloc" (func $realloc (param i32 i32 i32 i32) (result i32)))
  (import "utf8-core" "measure" (func $measure (param i32 i32) (result i32)))
  (func (export "tail") (param $size i32) (result i32)
    i32.const 65536 local.get $size i32.sub local.get $size call $measure)
  (func (export "bad-lane") (param $lane i32) (result i32)
    i32.const 65375 i32.const 65 i32.const 161 memory.fill
    i32.const 65503 local.get $lane i32.add i32.const 128 i32.store8
    i32.const 65375 i32.const 161 call $measure)
  (func (export "bad-utf8") (result i32)
    (local $address i32)
    i32.const 0 i32.const 0 i32.const 1 i32.const 1 call $realloc local.tee $address
    i32.const 255 i32.store8
    local.get $address i32.const 1 call $measure)
  (func (export "valid-utf8") (result i32)
    (local $address i32)
    i32.const 0 i32.const 0 i32.const 1 i32.const 1 call $realloc local.tee $address
    i32.const 32 i32.ne if unreachable end
    local.get $address i32.const 97 i32.store8
    local.get $address i32.const 1 call $measure))
(assert_trap (invoke "bad-utf8") "unreachable")
(assert_return (invoke "valid-utf8") (i32.const 1))
(assert_return (invoke "tail" (i32.const 0)) (i32.const 0))
(assert_return (invoke "tail" (i32.const 31)) (i32.const 31))
(assert_return (invoke "tail" (i32.const 32)) (i32.const 32))
(assert_return (invoke "tail" (i32.const 161)) (i32.const 161))
{lanes}
'''.encode())
    exec_checked("wasmtime", "wast", "-W", "gc=y,function-references=y,tail-call=y", wast)


def check_composition(directory, selected):
    fixtures = (
        choice_adapters, variant_adapters, tuple_adapters, list_adapters,
        resource_adapters, exported_resources, wrapped_resources, async_functions,
        byte_streams, typed_streams, received_futures, started_calls,
        created_streams, returned_streams, created_futures,
    )
    checks = {check.__name__.replace("_", "-"): check for check in fixtures}
    if selected == ["--list"]:
        print(*checks, sep="\n")
        return
    for name in selected:
        if name not in checks:
            sys.exit(f"Unknown composition check {name!r}. Use --list for available checks.")
    for name, check in checks.items():
        if not selected or name in selected:
            check(directory / name.replace("-", " "))


def check_all(directory):
    wit_index(directory)
    wit_batches(directory / "large WIT package")
    wit = Path("wit/motion/0.1.0")
    world = "dx:motion/simulation@0.1.0"
    core = directory / "motion.wasm"
    component = directory / "simulation.wasm"
    exec_checked("./dx", "build", "--module", "tests/fixtures/component/motion/motion.dx", "-o", core)
    embedded = exec_checked("wasm-tools", "component", "embed", "--world", world, wit, core)
    exec_checked("wasm-tools", "component", "new", "-", "-o", component, input=embedded)
    exec_checked("wasm-tools", "validate", component)
    input_batches(directory / "many inputs 🌱", wit)
    targets(directory, wit, world, component)
    pinned_target(directory / "pinned", wit, world, component)
    package_wit_dependencies(directory / "package WIT dependencies")
    pinned_wit_directories(directory / "pinned WIT directories")
    scalar_import_declarations(directory / "scalar imports")
    scalar_export_adapters(directory / "scalar exports")
    enum_adapters(directory / "enum adapters")
    flags_adapters(directory / "flags adapters")
    record_adapters(directory / "record adapters")
    record_result_adapters(directory / "record result adapters")
    string_export_adapters(directory / "string export adapters")
    byte_list_adapters(directory / "byte list adapters")
    scalar_list_adapters(directory / "scalar list adapters")
    check_composition(directory, [])
    wasi_streams(directory / "wasi streams")
    adapter_files(directory / "adapter files")
    wasi_resources(directory / "WASI resources")


with tempfile.TemporaryDirectory(prefix="dx component ") as name:
    if sys.argv[1:]:
        check_composition(Path(name), sys.argv[1:])
    else:
        check_all(Path(name))
PYTHON
