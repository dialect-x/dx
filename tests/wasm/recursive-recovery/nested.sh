# Keeps every combination of mutability and nullability in one producer.
tree_kinds=(mutable required immutable fixed)
nested_names=(matrix-all matrix-read deep-depth trees-all)
prepare_nested() {
  local name label
  queue_recovery matrix matrix-all
  queue_recovery matrix matrix-read read
  recover_queued
  count_forms matrix-all '(type/alias ' 3
  count_forms matrix-all '(type/alias/private ' 2
  recover_source deep deep-depth depth
  count_forms deep-depth '(type/alias ' 161
  grep -Fq '(type/alias R0000000160 (array/T (Nullable R0000000159)))' "$work/deep-depth.dx"
  queue_recovery trees trees-all
  for name in "${tree_kinds[@]}"; do
    recover_source trees "tree-$name" "$name"
    label=recursive-array/
    case $name in immutable|fixed) label=immutable-$label ;; esac
    case $name in mutable|immutable) label+=T ;; *) label+=Required ;; esac
    grep -Fq " $label)" "$work/tree-$name.dx"
    nested_names+=("tree-$name")
  done
}

check_nested() {
  local make use name other storage slot optional writable
  binary_module matrix-read
  echo '(register "single")'
  for make in matrix matrix-all; do
    binary_module "$make"
    echo '(register "make")'
    for use in matrix matrix-all; do
      binary_module "$use"
      echo '(register "use")'
      cat "$fixtures/matrix.wast"
    done
  done
  binary_module trees '$original'
  echo '(register "original")'
  binary_module trees-all '$rebuilt'
  echo '(register "rebuilt")'
  for name in "${tree_kinds[@]}"; do
    slot='(ref $a)'
    optional=''
    writable=''
    case $name in
      mutable|immutable) slot='(ref null $a)'; optional='s/;; optional: //' ;;
    esac
    storage=$slot
    case $name in
      mutable|required) storage="(mut $slot)"; writable='s/;; writable: //' ;;
    esac
    binary_module "tree-$name" '$selected'
    for make in original rebuilt selected; do
      echo "(register \"make\" \$$make)"
      sed "s/@storage@/$storage/g;s/@slot@/$slot/g;s/@name@/$name/g;$optional;$writable" "$fixtures/tree.wast.in"
    done
    for other in "${tree_kinds[@]}"; do
      if [[ $other != "$name" ]]; then
        echo "(assert_unlinkable (module (type \$a (array $storage))"
        echo "  (import \"rebuilt\" \"$other\" (func (result (ref \$a))))) \"incompatible import type\")"
      fi
    done
  done
}
