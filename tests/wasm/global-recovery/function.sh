wasm-tools parse - -o "$work/inc.wasm" <<'WAT'
(module
  (func $inc (export "inc") (param i32) (result i32) local.get 0 i32.const 1 i32.add)
  (global (export "seed") funcref (ref.func $inc)))
WAT
binary_module inc >>"$work/check.wast"
echo '(register "env")' >>"$work/check.wast"

callbacks=()
for scenario in empty seed direct void pair; do
  name=callback-$scenario
  case $scenario in
    empty) source='(global $slot (mut funcref) (ref.null func))' ;;
    seed) source='(import "env" "seed" (global $seed funcref)) (global $slot (mut funcref) (global.get $seed))' ;;
    direct) source='(import "env" "inc" (func $inc (param i32) (result i32))) (global $slot (mut funcref) (ref.func $inc))' ;;
    void) source='' ;;
    pair) source='(result i32 i32) i32.const 20 i32.const 22' ;;
  esac
  case $scenario in
    void|pair)
      wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (func \$f $source)
  (global (export "slot") (ref func) (ref.func \$f)))
WAT
      ;;
    *)
      wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module $source
  (export "slot" (global \$slot)) (export "alias" (global \$slot))
  (func (export "swap") (param funcref) (result funcref)
    global.get \$slot local.get 0 global.set \$slot))
WAT
      ;;
  esac
  recover_source "$name" "$name-selected" slot
  recover_source "$name" "$name-all"
  callbacks+=("$name-selected" "$name-all")
done
compile_recovered "${callbacks[@]}"

for scenario in empty seed direct; do
  name=callback-$scenario
  for module in "$name" "$name-selected" "$name-all"; do
    mode=all
    if [[ $module == "$name-selected" ]]; then mode=selected; fi
    inspect "$module" --callback "$mode"
    case $scenario in
      empty) inspect "$module" --imports env ;;
      seed) inspect "$module" --imports env seed ;;
      direct) inspect "$module" --imports env inc ;;
    esac
    {
      for instance in '$subject' '$fresh'; do
        binary_module "$module" "$instance"
        echo '(register "subject")'
        cat "$fixtures/function.wast"
        if [[ $scenario == empty ]]; then
          echo "(assert_return (get $instance \"slot\") (ref.null func))"
        else
          echo '(assert_return (invoke "read") (i32.const 42))'
        fi
        if [[ $instance == '$subject' ]]; then
          echo '(assert_return (invoke "write"))'
          echo '(assert_return (invoke "read") (i32.const 42))'
          if [[ $mode == all ]]; then cat "$fixtures/swap.wast"; fi
        fi
      done
      echo '(assert_return (invoke "seed") (i32.const 42))'
    } >>"$work/check.wast"
  done
done

for scenario in void pair; do
  name=callback-$scenario
  result='' expected=''
  if [[ $scenario == pair ]]; then
    result='(result i32 i32)'
    expected='(i32.const 20) (i32.const 22)'
  fi
  for module in "$name" "$name-selected" "$name-all"; do
    {
      binary_module "$module"
      cat <<WAST
(register "subject")
(module
  (type \$t (func $result))
  (import "subject" "slot" (global (ref func)))
  (func (export "read") $result global.get 0 ref.cast (ref \$t) call_ref \$t))
(assert_return (invoke "read") $expected)
WAST
    } >>"$work/check.wast"
  done
done

while IFS='|' read -r name index declaration; do
  echo "(module $declaration)" | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" slot
  echo "unsupported global type at index $index" | cmp - "$work/$name.err"
done <<'WAT'
null-slot|0|(global (export "slot") (ref func) (ref.null func))
extern-slot|0|(global (export "slot") funcref (ref.null extern))
mutable-seed|1|(global $seed (mut funcref) (ref.null func)) (global (export "slot") funcref (global.get $seed))
nullable-seed|1|(global $seed funcref (ref.null func)) (global (export "slot") (ref func) (global.get $seed))
WAT
