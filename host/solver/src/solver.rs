//! Adapts one bounded QF_BV term to one isolated Z3 process.

use super::Answer;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

// Accept one expression without quoting, comments or additional commands.
// Z3 checks the arities and sorts of the remaining terms.
fn valid(term: &str, widths: &[u8]) -> bool {
  if !(1..=8).contains(&widths.len())
    || widths.iter().any(|&n| n != 32 && n != 64)
    || term.len() > 2048
    || !term.starts_with('(')
  {
    return false;
  }
  let mut depth = 0;
  for (i, b) in term.bytes().enumerate() {
    match b {
      b'(' if depth < 64 => depth += 1,
      b')' if depth > 0 => {
        depth -= 1;
        if depth == 0 && i + 1 != term.len() {
          return false;
        }
      }
      b'a'..=b'z' | b'0'..=b'9' | b' ' | b'_' | b'#' | b'=' => {}
      _ => return false,
    }
  }
  depth == 0
    && term.split(['(', ')', ' ']).all(|token| {
      matches!(
        token,
        "" | "and"
          | "not"
          | "="
          | "concat"
          | "ite"
          | "_"
          | "extract"
          | "zero_extend"
          | "sign_extend"
          | "bvadd"
          | "bvsub"
          | "bvslt"
          | "bvult"
          | "31"
          | "0"
          | "32"
      ) || token
        .strip_prefix('x')
        .is_some_and(|s| s.len() == 1 && s.parse::<usize>().is_ok_and(|i| i < widths.len()))
        || token
          .strip_prefix("#x")
          .is_some_and(|s| matches!(s.len(), 8 | 16) && s.bytes().all(|b| b.is_ascii_hexdigit()))
    })
}

fn model(reply: &str, widths: &[u8]) -> Option<Vec<u64>> {
  let body = reply.trim().strip_prefix('(')?.strip_suffix(')')?;
  let mut rest = body;
  let mut words = Vec::new();
  for (i, width) in widths.iter().enumerate() {
    let (pair, tail) = rest.trim_start().strip_prefix('(')?.split_once(')')?;
    rest = tail;
    let mut fields = pair.split_ascii_whitespace();
    if fields.next()? != format!("x{i}") {
      return None;
    }
    let digits = fields.next()?.strip_prefix("#x")?;
    if fields.next().is_some()
      || digits.len() != usize::from(*width / 4)
      || !digits.bytes().all(|b| b.is_ascii_hexdigit())
    {
      return None;
    }
    words.push(u64::from_str_radix(digits, 16).ok()?);
  }
  rest.trim().is_empty().then_some(words)
}

fn exchange(
  mut input: impl Write,
  output: impl Read,
  term: &str,
  widths: &[u8],
) -> io::Result<Answer> {
  let mut reader = BufReader::new(output.take(4097));
  writeln!(input, "(set-logic QF_BV)")?;
  for (i, width) in widths.iter().enumerate() {
    writeln!(input, "(declare-const x{i} (_ BitVec {width}))")?;
  }
  writeln!(input, "(assert {term})\n(check-sat)")?;
  input.flush()?;
  let mut status = String::new();
  reader.read_line(&mut status)?;
  if status == "sat\n" {
    write!(input, "(get-value (")?;
    for i in 0..widths.len() {
      write!(input, " x{i}")?;
    }
    writeln!(input, "))")?;
  }
  writeln!(input, "(exit)")?;
  drop(input);
  let mut rest = String::new();
  reader.read_to_string(&mut rest)?;
  if status.len() + rest.len() > 4096 {
    return Ok(Answer::Failure);
  }
  Ok(match status.as_str() {
    "unsat\n" if rest.trim().is_empty() => Answer::Unsat,
    "unknown\n" if rest.trim().is_empty() => Answer::Unknown,
    "sat\n" => model(&rest, widths).map_or(Answer::Failure, Answer::Sat),
    _ => Answer::Failure,
  })
}

fn run(command: &mut Command, term: &str, widths: &[u8], limit: Duration) -> io::Result<Answer> {
  let deadline = Instant::now() + limit;
  let mut child = command
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::null())
    .spawn()?;
  let input = child.stdin.take().unwrap();
  let output = child.stdout.take().unwrap();
  // Keep the deadline independent of blocked writes, reads and solver shutdown.
  thread::scope(|scope| {
    let worker = scope.spawn(move || exchange(input, output, term, widths));
    loop {
      match child.try_wait() {
        Ok(Some(status)) => {
          if Instant::now() >= deadline {
            return Ok(Answer::Timeout);
          }
          if !status.success() {
            return Ok(Answer::Failure);
          }
          return worker.join().unwrap_or(Ok(Answer::Failure));
        }
        Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(1)),
        result => {
          let _ = child.kill();
          child.wait()?;
          result?;
          return Ok(Answer::Timeout);
        }
      }
    }
  })
}

/// Enforces the host bounds before starting the optional solver.
pub(super) fn check(term: &str, widths: &[u8], timeout_ms: u32) -> Answer {
  if !(1..=5000).contains(&timeout_ms) || !valid(term, widths) {
    return Answer::Failure;
  }
  let mut solver = Command::new("z3");
  solver.args(["-in", "-smt2", "-memory:128"]);
  run(
    &mut solver,
    term,
    widths,
    Duration::from_millis(timeout_ms.into()),
  )
  .unwrap_or(Answer::Failure)
}

#[cfg(test)]
mod tests {
  use super::*;

  const TERM: &str = "(= x0 #x00000000)";

  #[test]
  fn accepts_one_bounded_formula_without_extra_commands() {
    assert!(valid(TERM, &[32]));
    for bad in [
      "",
      "(= x0 x0) (= x0 x0)",
      "(= x0 x0)) (exit) (assert (= x0 x0)",
      "(= x1 x1)",
      "(= x0 x0);",
      "(= x0 |x0|)",
      "(= x0 x0",
      "(check-sat)",
      "(= x0 x0)\n",
      "(= x0 (_ bv0 999999999))",
    ] {
      assert!(!valid(bad, &[32]), "{bad:?}");
    }
    assert!(!valid(&format!("({})", " ".repeat(2047)), &[64]));
    assert!(!valid(
      &format!("{}{}", "(".repeat(65), ")".repeat(65)),
      &[32]
    ));
    for widths in [&[][..], &[31], &[64; 9]] {
      assert!(!valid(TERM, widths));
    }
    for timeout in [0, 5001] {
      assert!(matches!(check(TERM, &[32], timeout), Answer::Failure));
    }
  }

  #[test]
  fn accepts_complete_models_in_order_and_at_the_requested_widths() {
    let reply = "((x0 #xffffffff)\n (x1 #x0000000100000000))\n";
    assert_eq!(model(reply, &[32, 64]), Some(vec![0xffff_ffff, 1 << 32]));
    for bad in [
      "()",
      "((x0 #x0))",
      "((x0 #xFFFFFFFFFFFFFFFF))",
      "((x1 #x00000000))",
      "((x0 #x+0000001))",
      "((x0 #x00000000) (x0 #x00000000))",
      "((x0 #x00000000)) 0",
    ] {
      assert!(model(bad, &[32]).is_none(), "{bad:?}");
    }
  }

  #[test]
  fn requires_an_unambiguous_answer() {
    let parse = |s: &str| exchange(Vec::new(), s.as_bytes(), TERM, &[32]).unwrap();
    assert!(matches!(parse("unsat\n"), Answer::Unsat));
    assert!(matches!(parse("unknown\n"), Answer::Unknown));
    assert!(matches!(parse("sat\n((x0 #x00000000))\n"), Answer::Sat(v) if v == [0]));
    for bad in [
      "",
      "unsat",
      "sat\n",
      "unsat\nsat\n",
      "error\nunsat\n",
      "unsat\n(error)\n",
    ] {
      assert!(matches!(parse(bad), Answer::Failure), "{bad:?}");
    }
    assert!(matches!(
      parse(&format!("unsat\n{}", " ".repeat(4096))),
      Answer::Failure
    ));
  }

  #[cfg(unix)]
  #[test]
  fn failed_processes_and_deadlines_are_inconclusive() {
    let limit = Duration::from_secs(1);
    let mut failed = Command::new("sh");
    failed.args(["-c", "read -r first; echo unsat; exit 1"]);
    assert!(matches!(
      run(&mut failed, TERM, &[32], limit),
      Ok(Answer::Failure)
    ));
    let mut stalled = Command::new("sleep");
    stalled.arg("3");
    assert!(matches!(
      run(&mut stalled, TERM, &[32], Duration::from_millis(25)),
      Ok(Answer::Timeout)
    ));
  }
}
