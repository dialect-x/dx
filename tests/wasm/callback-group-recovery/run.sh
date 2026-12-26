source "$work/recovery.sh" --batch
build_checker variance.dx
"${engine[@]}" --dir "$work::." "$work/check.wasm" generate
source "$fixtures/variance.sh"
prepare_variance
source "$fixtures/group.sh"
prepare_groups
source "$fixtures/mixed.sh"
prepare_mixed
source "$fixtures/member.sh"
prepare_members
source "$fixtures/earlier.sh"
prepare_earlier
source "$fixtures/storage.sh"
prepare_storage
source "$fixtures/subtype.sh"
prepare_subtypes
source "$fixtures/record.sh"
prepare_records
source "$fixtures/visitor.sh"
prepare_visitors
compile_recovered "${group_builds[@]}" "${mixed_builds[@]}" "${member_builds[@]}" \
  "${earlier_builds[@]}" outside-f storage-all storage-run "${subtype_builds[@]}" \
  visitor-all keep-required keep-optional records-all records-client-all plain-is "${variance_builds[@]}"
for name in earlier member mixed storage subtype records visitor; do
  queue_recovery "$name-all" "$name-again"
done
compile_recovered earlier-again member-again mixed-again storage-again subtype-again records-again visitor-again

"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  check_groups
  check_mixed
  check_members
  check_earlier
  check_storage
  check_subtypes
  check_records
  check_variance
  check_visitors
} >"$work/check.wast"
wasmtime wast "$work/check.wast"
