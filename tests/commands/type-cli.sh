# Checks one-shot inspection arguments, path resolution and later source errors.
type_sample() (
  cd sample
  NODE_OPTIONS=--dx-inspection-must-skip-node invoke 0 type --help
  cp actual cli-help
  NODE_OPTIONS=--dx-inspection-must-skip-node invoke 2 type --with-definition --with-definition sample.dx --offsets 4
  awk '/^Usage:/ { n++ } !/^(Usage:|    )/ { exit } n == 3' cli-help | diff -u - error
  NODE_OPTIONS=--dx-inspection-must-skip-node invoke 2 type sample.dx --sexp --select '(atom answer)'
  awk 'NR > 1 && !/^    / { done=1 } !done' cli-help | diff -u - error

  if [[ $OSTYPE == linux* ]]; then
    mkdir layout
    ln -s sample.dx linked.dx
    NODE_OPTIONS=--dx-inspection-must-skip-node invoke 0 type linked.dx 2 5
    cp actual cli-linked
    check cli-linked type --workspace layout/.. linked.dx 2 5
    ln -s ../sample.dx layout/escape.dx
    NODE_OPTIONS=--dx-inspection-must-skip-node invoke 1 type layout/escape.dx 2 5
    cp error cli-escape
    invoke 1 type --workspace layout/.. layout/escape.dx 2 5
    diff -u cli-escape error
    NODE_OPTIONS=--dx-inspection-must-skip-node invoke 1 definition absent.dx 1 5
    printf '%s\n' 'absent.dx: not found' | diff -u - error
  fi

  # Checks that an inspection on a valid type still reports a later source error.
  cp sample.dx cli-sample.dx
  printf '(export/struct T [])\n(export/fn bad [(x T)] bool/T 42)' >|sample.dx
  invoke 1 definition sample.dx 2 13
  cp error cli-diagnostic
  invoke 1 check sample.dx
  diff -u cli-diagnostic error
  cp cli-sample.dx sample.dx
  printf '\n(export/fn broken [] bool/T 1)' >>sample.dx
  invoke 1 check sample.dx
  cp error cli-diagnostic
  invoke 1 type sample.dx 2 14
  diff -u cli-diagnostic error
  invoke 1 definition sample.dx 4 13
  diff -u cli-diagnostic error
  reject 1 missing.dx type missing.dx 1 1
)

# Checks that only the installed standard library grants its files a standard namespace.
type_map() (
  mkdir std
  map_file=$work/std/map.dx
  printf '%s' '(export/fn get [] i32/T missing)' >"$map_file"
  reject 1 "'get' is reserved for a built-in form" type --compiler "$compiler" "$map_file" 1 12
  [[ ! -e dx && ! -e tools ]] || false
  cp "$query_dx" dx
  cp -R "$repo/tools" tools
  query_dx=$work/dx
  reject 1 "$map_file:1:25: unbound name 'missing'" check --compiler "$compiler" "$map_file"
  cp error cli-map-diagnostic
  invoke 1 type --compiler "$compiler" "$map_file" 1 12
  diff -u cli-map-diagnostic error
  invoke 1 definition --compiler "$compiler" "$map_file" 1 12
  diff -u cli-map-diagnostic error
  printf '%s' '(export/fn get [] i32/T 1)' >|"$map_file"
  invoke 0 check --compiler "$compiler" "$map_file"
  printf '%s\n' '(-> i32/T)' >cli-map-type
  check cli-map-type type --compiler "$compiler" "$map_file" 1 12
)
