# A single read keeps the module and all its checksums on the same revision.
# Write WAT to stdout and compiler and WAT headers followed
# by GNU sha256sum input to stderr. The caller discards
# both files on a jq error. Unsupported path spellings use the Node launcher.
def check($file; $digest):
  if ($file | test("[[:cntrl:]\\\\]") | not) and
     ($digest | length == 64 and test("^[a-f0-9]+$"))
  then ("\($digest)  \($file)\n" | stderr | empty)
  else error("invalid cache entry") end;

if length != 1 then error("expected one record") else .[0] end |
if (.inputs | has($entry)) and (.wat | type == "string")
then
  check("compiler"; .compiler),
  check("command.wat"; .digest),
  (.inputs | to_entries[] | select(.key | startswith("/") | not) | error("relative input")),
  (.inputs | to_entries[] | select(.value != null or .key != $missing) | check(.key; .value)),
  .wat
else error("incomplete cache entry") end
