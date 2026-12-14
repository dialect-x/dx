import assert from 'node:assert/strict'
import {foreignText} from './utf8.mjs'

export function checkArgs(compile, work) {
  const pack = foreignText(work)
  const module = new WebAssembly.Module(compile(`
(import std/argument)
(import std/option)
(import std/text)
(fn digits [(a i32/T :default 1) (b i32/T :default 2) (c i32/T :default 3)] i32/T
  (+ (* 100 a) (+ (* 10 b) c)))
(fn defaults [] i32/T (digits))
(fn supplied [] i32/T (digits 4 :c 7))
(fn passed [] i32/T (let f digits (f 5 6 7)))
(fn/private (pick A) [(value A) (active bool/T :default true) (fallback i32/T :default 7)] i32/T
  (if active fallback 0))
(fn generic [] i32/T (+ (pick false) ((pick i32/T) 2 :fallback 35)))
(fn/private wide [(x i64/T :default (i64/literal "9007199254740993"))] i64/T x)
(fn large [] i64/T (wide))
(fn/private fraction [(x f64/T :default (f64/literal 0.25))] f64/T x)
(fn decimal [] f64/T (fraction))
(fn/private count [(name text/T :default "λ") (unused unit/T :default ())] i32/T
  (text/code-unit-length name))
(fn characters [] i32/T (count))
(fn make [(n i32/T)] (array/T text/T) (array/repeat "" n))
(fn put [(a (array/T text/T)) (i i32/T) (v text/T)] unit/T (array/set a i v))
(fn/private specs [(mode i32/T)] (array/T argument/Spec)
  (let flag (argument/flag "verbose" "v" "Trace work.")
    (match mode
      (1 (array/literal argument/Spec flag flag))
      (2 (array/literal argument/Spec flag (argument/option "val" "v" "N")))
      (3 (array/literal argument/Spec (argument/flag "help")))
      (4 (array/literal argument/Spec (argument/optional "a") (argument/required "b")))
      (5 (array/literal argument/Spec (argument/rest "a") (argument/optional "b")))
      (6 (array/literal argument/Spec (argument/flag "halt" "h")))
      (7 (array/literal argument/Spec (argument/flag "bad name")))
      (8 (array/literal argument/Spec (argument/flag "name" "ab")))
      (9 (array/literal argument/Spec))
      (10 (array/literal argument/Spec (argument/integer "jobs" "j" :min -2 :max 8 :fallback 3 "Workers.")))
      (11 (array/literal argument/Spec (argument/integer "jobs" "j" :min 1 :max 2 :fallback 3 "Workers.")))
      (_ (array/literal argument/Spec
        flag
        (argument/option "tag" "t" "TEXT" "Add a tag.")
        (argument/one-of (argument/option "color" :label "WHEN" :help "Color.") (array/literal text/T "auto" "never"))
        (argument/required "file" "Input.")
        (argument/rest "other" "Remaining inputs."))))))
(fn parse [(mode i32/T) (argv (array/T text/T))] text/T
  (match (argument/parse "demo" "A sample command." (specs mode) argv)
    ((Err error) (argument/diagnostic "demo" error))
    ((Ok (:or (Help value) (Version value))) value)
    ((Ok (Run opts)) :when (= mode 10)
      (text/format (argument/expect-number opts "jobs") "|" (argument/count opts "jobs")))
    ((Ok (Run opts))
      (text/format (argument/count opts "verbose") "|"
        (text/join (argument/values opts "tag") ",") "|" (option/value-or (argument/value opts "tag") "?") "|"
        (option/value-or (argument/value opts "file") "?") "|" (text/join (argument/values opts "other") ",")))))
(fn route [(mode i32/T) (argv (array/T text/T))] text/T
  (let/* [(run (argument/command 1 "run" "Run a file." (specs 0)))
    (other (argument/command 2 (if (= mode 14) "bad key" "build") "Build." (specs (match mode (15 1) (23 10) (_ 9)))))
    (shared (match mode
      (17 (array/literal argument/Spec (argument/flag "verbose")))
      (18 (array/literal argument/Spec (argument/flag "trace" "v")))
      (19 (array/literal argument/Spec (argument/flag "file")))
      (20 (array/literal argument/Spec (argument/optional "oops")))
      (21 (array/literal argument/Spec (argument/flag "help")))
      (22 (array/literal argument/Spec
        (argument/flag "quiet" "q" "Quiet.")
        (argument/option "include" "I" "PATH" "Add a path.")
        (argument/integer "jobs" "j" :min 1 :max 8 :fallback 3 "Workers.")))
      (_ (array/literal argument/Spec))))
    (commands (match mode
      (12 (array/literal (argument/Command i32/T)))
      (13 (array/literal (argument/Command i32/T) run run))
      (_ (array/literal (argument/Command i32/T) run other))))]
    (match (argument/dispatch "demo" "Tools." shared commands argv)
      ((Err error) (argument/diagnostic "demo" error))
      ((Ok (:or (Usage message) (Version message))) message)
      ((Ok (Selected tag opts)) :when (= mode 23)
        (text/format (option/value-or (argument/number opts "jobs") -1)))
      ((Ok (Selected tag opts)) :when (= mode 22)
        (text/format tag "|" (argument/count opts "quiet") "|" (text/join (argument/values opts "include") ",")
          "|" (option/value-or (argument/number opts "jobs") -1) "|" (argument/count opts "jobs")
          "|" (option/value-or (argument/value opts "file") "?") "|" (text/join (argument/values opts "other") ",")))
      ((Ok (Selected tag opts))
        (text/format tag "|" (text/join (argument/values opts "other") ","))))))
(fn complete [(multiple bool/T) (words (array/T text/T))] (array/T text/T)
  (if multiple
    (argument/complete-commands (array/literal _)
      (array/literal _ (argument/command 1 "run" "" (specs 0))) words)
    (argument/complete (specs 0) words)))
(fn size [(words (array/T text/T))] i32/T (array/length words))
(fn word [(words (array/T text/T)) (i i32/T)] text/T (array/get words i))
(fn units [(s text/T)] i32/T (text/code-unit-length s))
(fn unit [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))`))
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.digits.length, 3)
  assert.equal(api.digits(7, 8, 9), 789)
  assert.equal(api.defaults(), 123)
  assert.equal(api.supplied(), 427)
  assert.equal(api.passed(), 567)
  assert.equal(api.generic(), 42)
  assert.equal(api.large(), 9007199254740993n)
  assert.equal(api.decimal(), 0.25)
  assert.equal(api.characters(), 1)
  function argv(args) {
    const words = api.make(args.length)
    args.forEach((v, i) => api.put(words, i, pack(v)))
    return words
  }
  function unpack(s) {
    return Array.from({length: api.units(s)}, (_, i) => String.fromCharCode(api.unit(s, i))).join('')
  }
  function parse(args, mode = 0) {
    return unpack((mode >= 12 ? api.route : api.parse)(mode, argv(args)))
  }
  assert.equal(parse(['-vvtλ', 'a', '--verbose', '--tag=b=c', '-t', '-1', '--', '-h', '--', '🙂']), '3|λ,b=c,-1|-1|a|-h,--,🙂')
  assert.equal(parse(['-', '-t=', '--color=auto']), '0|||-|')
  assert.equal(parse(['--tag=', '-t=x', 'y']), '0|,x|x|y|')
  assert.equal(parse(['--', '--help']), '0||?|--help|')
  assert.equal(parse(['-h']), parse(['--help']))
  assert.match(parse(['-vh']), /^Usage: demo \[OPTIONS\] <file> \[other\.\.\.\]/)
  assert.match(parse(['--help']), /-t, --tag <TEXT>/)
  assert.match(parse(['--color', 'bad', 'file']), /expected one of auto, never/)
  assert.match(parse(['--tag']), /missing value for --tag/)
  assert.match(parse(['-t', '--']), /missing value for --tag/)
  assert.match(parse([]), /missing argument <file>/)
  assert.match(parse(['--verbose=1']), /does not take a value/)
  assert.match(parse(['--help=x']), /does not take a value/)
  // Generate every edit position independently of the parser's comparison.
  const word = 'verbose'
  const typos = new Set()
  for (let i = 0; i <= word.length; i++) {
    const left = word.slice(0, i)
    const right = word.slice(i)
    typos.add(left + 'x' + right)
    typos.add(left + '🍋' + right)
    if (right.length) {
      typos.add(left + right.slice(1))
      typos.add(left + 'x' + right.slice(1))
      typos.add(left + '🍋' + right.slice(1))
    }
    if (right.length >= 2) typos.add(left + right[1] + right[0] + right.slice(2))
  }
  for (const typo of typos) assert.match(parse(['--' + typo]), /Did you mean '--verbose'\?/, typo)
  for (const typo of ['--ver🍋oXe', '--verboXX', '--xverbos', '--verbsoeX', '-q', '--v', '--', '--missing']) {
    assert.doesNotMatch(parse([typo]), /Did you mean/, typo)
  }
  for (const arg of ['-🙂', '-q', '--missing']) assert.match(parse([arg]), /unknown option/)
  for (let i = 1; i <= 8; i++) assert.match(parse(['--help'], i), /invalid argument declaration/)
  assert.match(parse(['extra'], 9), /unexpected argument/)
  assert.equal(parse([], 10), '3|0')
  assert.equal(parse(['-j-2', '--jobs=8'], 10), '8|2')
  assert.equal(parse(['-j', '-2'], 10), '-2|1')
  for (const value of ['-3', '9', 'blue', '2147483648', '']) {
    assert.match(parse(['--jobs=' + value], 10), /expected an integer in -2\.\.8/)
  }
  assert.match(parse(['-h'], 10), /range: -2\.\.8, default: 3/)
  assert.match(parse(['-h'], 11), /invalid argument declaration/)
  for (let i = 12; i <= 15; i++) assert.match(parse(['-h'], i), /invalid argument declaration/)
  const route = (...argv) => parse(argv, 16)
  assert.match(route(), /missing argument <COMMAND>/)
  assert.match(route('-h'), /Commands:[\s\S]*run[\s\S]*build/)
  assert.match(route('run', '--help'), /^Usage: demo run .*<file>/)
  assert.match(route('-v', 'run'), /unknown option '-v'/)
  assert.match(route('build', '-v'), /demo build: unknown option '-v'/)
  assert.match(route('run'), /missing argument <file>.*\nTry 'demo run --help'/)
  assert.match(route('oops'), /unknown command 'oops'/)
  assert.equal(route('run', 'file', '--', '-h', '--verbose', '--'), '1|-h,--verbose,--')
  assert.equal(route('build'), '2|')
  for (let i = 17; i <= 21; i++) assert.match(parse(['build'], i), /invalid argument declaration/)
  const shared = (...argv) => parse(argv, 22)
  assert.equal(shared('build'), '2|0||3|0|?|')
  assert.equal(shared('-qqIrun', '-j2', 'run', '-vq', '--include=b', 'f', '-Ic', '-j', '8'), '1|3|run,b,c|8|2|f|')
  assert.equal(shared('--jobs=4', '--include', 'run', 'build'), '2|0|run|4|1|?|')
  assert.equal(shared('-q', '--', 'run', '--help', '-q', '--'), '1|1||3|0|--help|-q,--')
  assert.equal(shared('run', '--', '-q', '--help'), '1|0||3|0|-q|--help')
  assert.match(shared('-qh'), /-j, --jobs <N>/)
  assert.match(shared('run', '-qh'), /Shared options:[\s\S]*-I, --include/)
  assert.match(shared('-j0', 'run'), /^demo: invalid --jobs/)
  assert.match(shared('run', '-j0'), /^demo run: invalid --jobs/)
  assert.match(shared('-I', '--'), /missing value for --include/)
  assert.match(shared('-v', 'run'), /unknown option '-v'/)
  assert.match(shared('-q'), /missing argument <COMMAND>/)
  // Preparing every route must not install defaults for an unselected command.
  assert.equal(parse(['run', 'file'], 23), '-1')
  assert.equal(parse(['build'], 23), '3')
  assert.equal(parse(['build', '-j8'], 23), '8')
  // Check the returned WasmGC array against host prefix filtering.
  for (const prefix of ['', 'a', 'au', 'auto', 'n', 'never', 'x']) {
    const expected = ['auto', 'never'].filter(value => value.startsWith(prefix))
    for (const multiple of [0, 1]) {
      const input = multiple ? ['run', '--color', prefix] : ['--color', prefix]
      const words = api.complete(multiple, argv(input))
      assert.deepEqual(Array.from({length: api.size(words)}, (_, i) => unpack(api.word(words, i))), expected)
    }
  }
}
