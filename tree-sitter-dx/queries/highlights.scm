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
  (#any-of? @operator "+" "-" "*" "/" "=" "!=" "<" ">" "<=" ">=" "!" "and" "or"))

((symbol) @type
  (#match? @type "(^|/)[A-Z]"))

((symbol) @type.builtin
  (#match? @type.builtin "^(i32|i64|f32|f64|v128|bool|text|array)/T$"))

((list head: (symbol) @keyword)
  (#any-of? @keyword "if" "if/likely" "if/unlikely" "match" "do" "let" "let/*"
    "lambda" "loop" "recur" "return" "raise" "try/result" "try/option" "new"
    "with" "get" "variant" "impl" "namespace" "import/fn" "export" "test"))

((list head: (symbol) @keyword
  . (brackets (list head: (symbol) @variable)))
  (#eq? @keyword "let/*"))

((list head: (symbol) @keyword
  . (symbol) @variable)
  (#eq? @keyword "let"))

((list head: (symbol) @keyword.type
  . [(symbol) @type (list head: (symbol) @type)]
  . (brackets (list head: (symbol) @property)*)?)
  (#match? @keyword.type "^struct(/|$)"))

((list head: (symbol) @keyword.type
  . [(symbol) @type (list head: (symbol) @type)])
  (#match? @keyword.type "^(enum|trait|type/alias)(/|$)"))

((list head: (symbol) @keyword.function . (brackets (symbol) @variable.parameter))
  (#eq? @keyword.function "lambda"))

((list head: (symbol) @keyword.function
  . [(symbol) @function (list head: (symbol) @function)]
  . (brackets (list head: (symbol) @variable.parameter)*)?)
  (#any-of? @keyword.function "fn" "fn/private"))

((list head: (symbol) @keyword.import . (symbol) @module)
  (#eq? @keyword.import "import"))
