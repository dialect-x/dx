source "$work/recovery.sh"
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
compile_recovered "${group_builds[@]}" "${mixed_builds[@]}" "${member_builds[@]}" \
  "${earlier_builds[@]}" outside-f storage-all storage-run "${subtype_builds[@]}" \
  records-all records-client-all plain-is
for name in earlier member mixed storage subtype records; do
  recover_source "$name-all" "$name-again"
done
compile_recovered earlier-again member-again mixed-again storage-again subtype-again records-again

build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  check_groups
  check_mixed
  check_members
  check_earlier
  check_storage
  check_subtypes
  check_records
} >"$work/check.wast"
wasmtime wast "$work/check.wast"
