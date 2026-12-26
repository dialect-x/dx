(module
  (rec
    (type $base (sub (descriptor $meta) (struct)))
    (type $meta (sub (describes $base) (struct))))
  (rec
    (type $child (sub final $base (descriptor $extra) (struct (field i32))))
    (type $extra (sub final $meta (describes $child) (struct (field f32)))))
  (type (func)))
