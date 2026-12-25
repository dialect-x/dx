(rec
  (type $read (func (result i32)))
  (type $run (func (param (ref null $read)) (result i32)))
  (type $keep (func (param (ref null $read)) (result (ref null $read)))))
