[(comment) (shebang)] @comment
(string) @string
(escape_sequence) @string.escape
(number) @number
(boolean) @boolean
(null) @constant.builtin
(keyword) @property
["(" ")" "[" "]" "{" "}"] @punctuation.bracket

(symbol) @variable

(list head: (symbol) @function.call)

((list head: (symbol) @operator)
  (#any-of? @operator "|>" "+" "-" "*" "/" "=" "!=" "<" ">" "<=" ">=" "!" "and" "or"))

((symbol) @type
  (#match? @type "(^|/)[A-Z]"))

((symbol) @type.builtin
  (#any-of? @type.builtin
    "i32/T" "i64/T" "f32/T" "f64/T" "v128/T" "bool/T" "unit/T" "text/T"
    "array/T" "immutable-array/T" "byte-array/T" "u16-array/T"
    "immutable-byte-array/T" "immutable-u16-array/T"
    "recursive-array/T" "recursive-array/Required"
    "immutable-recursive-array/T" "immutable-recursive-array/Required"
    "i31/T" "extern/T" "eq/T" "any/T" "none/T" "noextern/T" "nofunc/T"
    "noexn/T" "nocont/T" "contref/T" "cont/T" "funcref" "non-null-funcref"
    "arrayref" "structref" "exception" "FnRef" "Nullable" "->"))

((list head: (symbol) @keyword)
  (#any-of? @keyword "if" "if/likely" "if/unlikely" "match" "do" "let" "let/*"
    "lambda" "loop" "recur" "return" "raise" "try/result" "try/option" "new"
    "with" "get" "variant" "impl" "namespace" "import/fn" "export/import/fn" "export" "export/*" "test"))

((list head: (symbol) @keyword
  . (brackets (list head: (symbol) @variable)))
  (#eq? @keyword "let/*"))

((list head: (symbol) @keyword
  . (symbol) @variable)
  (#eq? @keyword "let"))

((list head: (symbol) @keyword.type
  . [(symbol) @type (list head: (symbol) @type)]
  . (brackets (list head: (symbol) @property)*)?)
  (#match? @keyword.type "^(export/)?struct(/|$)"))

((list head: (symbol) @keyword.type
  . [(symbol) @type (list head: (symbol) @type)])
  (#match? @keyword.type "^((export/)?(enum|trait)|type/alias|export/type)(/|$)"))

((list head: (symbol) @keyword.function . (brackets (symbol) @variable.parameter))
  (#eq? @keyword.function "lambda"))

((list head: (symbol) @keyword.function
  . [(symbol) @function (list head: (symbol) @function)]
  . (brackets (list head: (symbol) @variable.parameter)*)?)
  (#any-of? @keyword.function "fn" "export/fn"))

((list head: (symbol) @keyword.import . (symbol) @module)
  (#eq? @keyword.import "import"))
