# A single read keeps the module and all its checksums on the same revision.
# Write WAT to stdout and a header with both hashes and host needs followed
# by GNU sha256sum input to stderr. The caller discards
# both files on a jq error. Unsupported path spellings use the Node launcher.
def valid_digest: type == "string" and length == 64 and test("^[a-f0-9]+$");

def check($file; $digest):
  if ($file | test("[[:cntrl:]\\\\]") | not) and
     ($digest | valid_digest)
  then ("\($digest)  \($file)\n" | stderr | empty)
  else error("invalid cache entry") end;

if length != 1 then error("expected one record") else .[0] end |
if (.inputs | has($entry)) and (.wat | type == "string")
then
  (if (.compiler | valid_digest) and (.digest | valid_digest)
   then [.compiler, .digest, (.wat | contains($clock)), (.wat | contains($process))]
     | join(" ") + "\n" | stderr | empty
   else error("invalid header") end),
  check("command.wat"; .digest),
  (.inputs | to_entries[] | select(.key | startswith("/") | not) | error("relative input")),
  (.inputs | to_entries[] | select(.value != null or .key != $missing) | check(.key; .value)),
  .wat
else error("incomplete cache entry") end
