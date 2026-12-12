///|
test "monotonic clock command imports follow reachable reads" {
  let prefix =
    #|(import std/clock)
    #|(import std/duration)
    #|(fn sample [] clock/T (clock/now))
  let pure = @dx.compile_source_with_loader(
    prefix + "(fn main [] unit/T (do (duration/of-milliseconds 1) ()))",
    _ => "",
    command=true,
  )
  assert_false(pure.contains("(import "))
  let timed = @dx.compile_source_with_loader(
    prefix + "(fn main [] unit/T (do (clock/since (sample)) ()))",
    _ => "",
    command=true,
  )
  assert_true(
    timed.contains("(import \"wasi:clocks/monotonic-clock@0.2.0\" \"now\""),
  )
  assert_false(timed.contains("wasi_snapshot_preview1"))
}
