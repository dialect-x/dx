(module
  (global (export "seed") nullfuncref (ref.null nofunc))
  (table (export "items") 1 nullfuncref)
  (func (export "identity") (param i32) (result i32) local.get 0))
