//! Checks the solver boundary without requiring an installed solver.
#![cfg(unix)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::Command;

#[test]
fn requires_permission_and_reuses_model_storage() {
  let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
    .join("../..")
    .canonicalize()
    .unwrap();
  let work = tempfile::tempdir().unwrap();
  let path = work.path();
  let guest = path.join("integer.wasm");
  let wasm = path.join("signed.wasm");
  let source = path.join("signed.dx");
  fs::write(&source, "(fn check [(x i32/T)] i64/T (i64/from-i32 x))").unwrap();
  let mut build = Command::new(repo.join("dx"));
  build
    .current_dir(repo.join("verify/integer"))
    .args(["build", "--workspace"])
    .arg(&repo)
    .args(["--target", "verify", "-o"])
    .arg(&guest);
  assert!(build.status().unwrap().success());
  assert!(
    Command::new(repo.join("dx"))
      .current_dir(&repo)
      .args(["build", "--module"])
      .arg(&source)
      .arg("-o")
      .arg(&wasm)
      .status()
      .unwrap()
      .success()
  );

  let driver = env!("CARGO_BIN_EXE_dx-solver");
  let denied = Command::new(driver)
    .env("PATH", path)
    .arg(&guest)
    .arg("signed")
    .arg(&wasm)
    .output()
    .unwrap();
  assert!(!denied.status.success());
  assert!(denied.stdout.is_empty());
  assert!(String::from_utf8_lossy(&denied.stderr).contains("requires --allow-solver"));

  // A different patch version has the same call ABI and must still fail before solving.
  let previous = b"dx:solver/bit-vector@0.1.0";
  let mut bytes = fs::read(&guest).unwrap();
  let mut changed = false;
  for i in 0..=bytes.len() - previous.len() {
    if bytes[i..].starts_with(previous) {
      bytes[i + previous.len() - 1] = b'1';
      changed = true;
    }
  }
  assert!(changed);
  let newer = path.join("different.wasm");
  fs::write(&newer, bytes).unwrap();
  let rejected = Command::new(driver)
    .env("PATH", path)
    .arg("--allow-solver")
    .arg(newer)
    .arg("signed")
    .arg(&wasm)
    .output()
    .unwrap();
  assert!(!rejected.status.success());
  assert!(rejected.stdout.is_empty());
  assert!(
    String::from_utf8_lossy(&rejected.stderr)
      .contains("expected exactly dx:solver/bit-vector@0.1.0")
  );

  let executable = path.join("z3");
  fs::write(
    &executable,
    r#"#!/bin/sh
while read -r line; do
  case "$line" in
    '(check-sat)') echo sat ;;
    '(get-value '*) echo '((x0 #xffffffff) (x1 #xffffffffffffffff) (x2 #x00000000ffffffff))' ;;
  esac
done
"#,
  )
  .unwrap();
  fs::set_permissions(&executable, fs::Permissions::from_mode(0o700)).unwrap();

  // Lift two models through the same page before rejecting an incompatible signature.
  let mut allowed = Command::new(driver);
  allowed.env("PATH", path).arg("--allow-solver").arg(&guest);
  for target in ["unsigned", "unsigned", "unsigned-low"] {
    allowed.arg(target).arg(&wasm);
  }
  let out = allowed.output().unwrap();
  assert!(!out.status.success());
  assert!(String::from_utf8_lossy(&out.stderr).contains("unsupported module"));
  assert_eq!(
    out.stdout,
    b"sat 4294967295 18446744073709551615 4294967295\n".repeat(2)
  );
}
