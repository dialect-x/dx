(module
  (type $text (array (mut i16)))
  (import "expr" "value" (func $value (result (ref $text))))
  (func $unit (param $s (ref $text)) (param $i i32) (result i32)
    (if (result i32) (i32.lt_u (local.get $i) (array.len (local.get $s)))
      (then (array.get_u $text (local.get $s) (local.get $i)))
      (else (i32.const 0))))
  ;; Returns the length and 128 zero-padded unsigned UTF-16 units from a single call.
  ;; Keep each read explicit so grouping does not add calls to the fuel budget.
  (func (export "value") (result i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (local $s (ref $text))
    (array.len (local.tee $s (call $value)))
    local.get $s i32.const 0 call $unit    local.get $s i32.const 1 call $unit
    local.get $s i32.const 2 call $unit    local.get $s i32.const 3 call $unit
    local.get $s i32.const 4 call $unit    local.get $s i32.const 5 call $unit
    local.get $s i32.const 6 call $unit    local.get $s i32.const 7 call $unit
    local.get $s i32.const 8 call $unit    local.get $s i32.const 9 call $unit
    local.get $s i32.const 10 call $unit    local.get $s i32.const 11 call $unit
    local.get $s i32.const 12 call $unit    local.get $s i32.const 13 call $unit
    local.get $s i32.const 14 call $unit    local.get $s i32.const 15 call $unit
    local.get $s i32.const 16 call $unit    local.get $s i32.const 17 call $unit
    local.get $s i32.const 18 call $unit    local.get $s i32.const 19 call $unit
    local.get $s i32.const 20 call $unit    local.get $s i32.const 21 call $unit
    local.get $s i32.const 22 call $unit    local.get $s i32.const 23 call $unit
    local.get $s i32.const 24 call $unit    local.get $s i32.const 25 call $unit
    local.get $s i32.const 26 call $unit    local.get $s i32.const 27 call $unit
    local.get $s i32.const 28 call $unit    local.get $s i32.const 29 call $unit
    local.get $s i32.const 30 call $unit    local.get $s i32.const 31 call $unit
    local.get $s i32.const 32 call $unit    local.get $s i32.const 33 call $unit
    local.get $s i32.const 34 call $unit    local.get $s i32.const 35 call $unit
    local.get $s i32.const 36 call $unit    local.get $s i32.const 37 call $unit
    local.get $s i32.const 38 call $unit    local.get $s i32.const 39 call $unit
    local.get $s i32.const 40 call $unit    local.get $s i32.const 41 call $unit
    local.get $s i32.const 42 call $unit    local.get $s i32.const 43 call $unit
    local.get $s i32.const 44 call $unit    local.get $s i32.const 45 call $unit
    local.get $s i32.const 46 call $unit    local.get $s i32.const 47 call $unit
    local.get $s i32.const 48 call $unit    local.get $s i32.const 49 call $unit
    local.get $s i32.const 50 call $unit    local.get $s i32.const 51 call $unit
    local.get $s i32.const 52 call $unit    local.get $s i32.const 53 call $unit
    local.get $s i32.const 54 call $unit    local.get $s i32.const 55 call $unit
    local.get $s i32.const 56 call $unit    local.get $s i32.const 57 call $unit
    local.get $s i32.const 58 call $unit    local.get $s i32.const 59 call $unit
    local.get $s i32.const 60 call $unit    local.get $s i32.const 61 call $unit
    local.get $s i32.const 62 call $unit    local.get $s i32.const 63 call $unit
    local.get $s i32.const 64 call $unit    local.get $s i32.const 65 call $unit
    local.get $s i32.const 66 call $unit    local.get $s i32.const 67 call $unit
    local.get $s i32.const 68 call $unit    local.get $s i32.const 69 call $unit
    local.get $s i32.const 70 call $unit    local.get $s i32.const 71 call $unit
    local.get $s i32.const 72 call $unit    local.get $s i32.const 73 call $unit
    local.get $s i32.const 74 call $unit    local.get $s i32.const 75 call $unit
    local.get $s i32.const 76 call $unit    local.get $s i32.const 77 call $unit
    local.get $s i32.const 78 call $unit    local.get $s i32.const 79 call $unit
    local.get $s i32.const 80 call $unit    local.get $s i32.const 81 call $unit
    local.get $s i32.const 82 call $unit    local.get $s i32.const 83 call $unit
    local.get $s i32.const 84 call $unit    local.get $s i32.const 85 call $unit
    local.get $s i32.const 86 call $unit    local.get $s i32.const 87 call $unit
    local.get $s i32.const 88 call $unit    local.get $s i32.const 89 call $unit
    local.get $s i32.const 90 call $unit    local.get $s i32.const 91 call $unit
    local.get $s i32.const 92 call $unit    local.get $s i32.const 93 call $unit
    local.get $s i32.const 94 call $unit    local.get $s i32.const 95 call $unit
    local.get $s i32.const 96 call $unit    local.get $s i32.const 97 call $unit
    local.get $s i32.const 98 call $unit    local.get $s i32.const 99 call $unit
    local.get $s i32.const 100 call $unit    local.get $s i32.const 101 call $unit
    local.get $s i32.const 102 call $unit    local.get $s i32.const 103 call $unit
    local.get $s i32.const 104 call $unit    local.get $s i32.const 105 call $unit
    local.get $s i32.const 106 call $unit    local.get $s i32.const 107 call $unit
    local.get $s i32.const 108 call $unit    local.get $s i32.const 109 call $unit
    local.get $s i32.const 110 call $unit    local.get $s i32.const 111 call $unit
    local.get $s i32.const 112 call $unit    local.get $s i32.const 113 call $unit
    local.get $s i32.const 114 call $unit    local.get $s i32.const 115 call $unit
    local.get $s i32.const 116 call $unit    local.get $s i32.const 117 call $unit
    local.get $s i32.const 118 call $unit    local.get $s i32.const 119 call $unit
    local.get $s i32.const 120 call $unit    local.get $s i32.const 121 call $unit
    local.get $s i32.const 122 call $unit    local.get $s i32.const 123 call $unit
    local.get $s i32.const 124 call $unit    local.get $s i32.const 125 call $unit
    local.get $s i32.const 126 call $unit    local.get $s i32.const 127 call $unit))
