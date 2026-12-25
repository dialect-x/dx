(module
  (type $token (struct))
  (global (export "seed") (ref extern) (extern.convert_any (struct.new $token))))
(register "host")
