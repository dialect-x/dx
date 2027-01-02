/** Preserves the source forms read by std/reader.dx before expansion. */
module.exports = grammar({
  name: "dx",

  extras: $ => [/[\p{White_Space},]/u, $.comment],

  rules: {
    source_file: $ => seq(optional($.shebang), repeat($._form)),
    shebang: _ => token.immediate(prec(1, /#![^\r\n]*/)),
    comment: _ => /;[^\r\n]*/,

    _form: $ => choice(
      $.list, $.brackets, $.braces, $.string,
      $.boolean, $.null, $.number, $.keyword, $.symbol,
    ),

    list: $ => seq("(", optional(seq(field("head", $._form), repeat($._form))), ")"),
    brackets: $ => seq("[", repeat($._form), "]"),
    braces: $ => seq("{", repeat($._form), "}"),

    string: $ => seq(
      '"',
      repeat(choice(token.immediate(prec(1, /[^"\\\x00-\x1f]+/)), $.escape_sequence)),
      token.immediate('"'),
    ),
    escape_sequence: _ => token.immediate(/\\(["\\/bfnrt]|u[0-9a-fA-F]{4})/),

    // Longest match keeps 1x, 01 and true? intact as symbols.
    boolean: _ => choice("true", "false"),
    null: _ => "null",
    number: _ => /0x[0-9a-fA-F]+|-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/,
    keyword: _ => /:[^\p{White_Space},()\[\]{}";]+/u,
    symbol: _ => /[^:\p{White_Space},()\[\]{}";][^\p{White_Space},()\[\]{}";]*/u,
  },
});
