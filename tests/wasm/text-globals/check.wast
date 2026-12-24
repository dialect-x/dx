(assert_return (invoke $provider "length") (i32.const 1))
(assert_return (invoke $consumer "length") (i32.const 3))
(assert_return (invoke $consumer "initial") (i32.const 3))

(assert_return (invoke $checks "ready") (i32.const 1))

;; A writer cannot bind the immutable title or store null through the mutable alias.
(assert_unlinkable
  (module
    (type $text (array (mut i16)))
    (import "client" "title" (global (mut (ref $text)))))
  "incompatible import type for `client::title`")
(assert_unlinkable
  (module
    (type $text (array (mut i16)))
    (import "client" "current" (global (mut (ref null $text)))))
  "incompatible import type for `client::current`")

(invoke $consumer "_start")
(assert_return (invoke $provider "length") (i32.const 3))
(invoke $provider "_start")
(assert_return (invoke $consumer "shared") (i32.const 1))
