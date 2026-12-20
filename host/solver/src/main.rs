//! Runs a trusted integer verification component with a single solver capability.

use std::env;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use wasmtime::component::types::ComponentItem;
use wasmtime::component::{Component, HasSelf, Linker};
use wasmtime::{Config, Engine, Result, Store, StoreLimits, StoreLimitsBuilder, bail, ensure};

mod solver;

mod bindings {
  wasmtime::component::bindgen!({
    path: "../../wit/solver/0.1.0",
    world: "integer",
  });
}

use bindings::dx::solver::bit_vector::{Answer, Host};
use bindings::{Integer, Property};

struct State {
  limits: StoreLimits,
  available: bool,
}

impl Host for State {
  fn check(&mut self, predicate: String, widths: Vec<u8>, timeout_ms: u32) -> Answer {
    if !std::mem::take(&mut self.available) {
      return Answer::Failure;
    }
    solver::check(&predicate, &widths, timeout_ms)
  }
}

fn read(path: &Path, limit: u64) -> Result<Vec<u8>> {
  let mut bytes = Vec::new();
  File::open(path)?.take(limit + 1).read_to_end(&mut bytes)?;
  ensure!(bytes.len() as u64 <= limit, "file exceeds {limit} bytes");
  Ok(bytes)
}

fn property(name: &str) -> Result<Property> {
  Ok(match name {
    "signed" => Property::Signed,
    "unsigned" => Property::Unsigned,
    "round-trip" => Property::RoundTrip,
    "signed-low" => Property::SignedLow,
    "unsigned-low" => Property::UnsignedLow,
    "add" => Property::Add,
    "subtract" => Property::Subtract,
    _ => bail!("unknown property: {name}"),
  })
}

fn main() -> Result<()> {
  let mut args = env::args_os().skip(1);
  ensure!(
    args.next().is_some_and(|arg| arg == "--allow-solver"),
    "solver requires --allow-solver"
  );
  ensure!(
    args.len() >= 3 && args.len() % 2 == 1,
    "usage: dx-solver --allow-solver COMPONENT PROPERTY WASM ..."
  );
  let bytes = read(Path::new(&args.next().unwrap()), 1024 * 1024)?;
  let mut config = Config::new();
  let heap = 16 * 1024 * 1024;
  config
    .wasm_component_model(true)
    .consume_fuel(true)
    .memory_reservation(65536)
    .memory_may_move(false)
    .gc_heap_reservation(heap);
  let engine = Engine::new(&config)?;
  let component = Component::new(&engine, bytes)?;
  // Require the declared interface even when the linker could satisfy a different patch release.
  let interface = "dx:solver/bit-vector@0.1.0";
  let contract = component.component_type();
  let providers = contract.imports(&engine).filter_map(|(name, item)| {
    matches!(item.ty, ComponentItem::ComponentInstance(_)).then_some(name)
  });
  ensure!(providers.eq([interface]), "expected exactly {interface}");
  let limits = StoreLimitsBuilder::new()
    .memory_size(heap as usize)
    .memories(1)
    .tables(4)
    .table_elements(4096)
    .instances(8)
    .build();
  let mut store = Store::new(
    &engine,
    State {
      limits,
      available: false,
    },
  );
  store.limiter(|s| &mut s.limits);
  store.set_fuel(10_000_000)?;
  let mut linker = Linker::new(&engine);
  Integer::add_to_linker::<_, HasSelf<_>>(&mut linker, |s| s)?;
  let guest = Integer::instantiate(&mut store, &component, &linker)?;
  while let Some(target) = args.next() {
    let target = property(&target.to_string_lossy())?;
    let module = read(Path::new(&args.next().unwrap()), 4096)?;
    store.set_fuel(10_000_000)?;
    store.data_mut().available = true;
    let result = guest.call_prove(&mut store, target, &module, 5000)?;
    match result {
      Err(()) => bail!("unsupported module"),
      Ok(_) if store.data().available => bail!("missing solver call"),
      Ok(Answer::Failure) => bail!("invalid request, unavailable solver or invalid solver reply"),
      Ok(Answer::Timeout) => bail!("solver timed out"),
      Ok(Answer::Unknown) => bail!("solver returned unknown"),
      Ok(Answer::Unsat) => println!("unsat"),
      Ok(Answer::Sat(values)) => {
        print!("sat");
        for word in values {
          print!(" {word}");
        }
        println!();
      }
    }
  }
  Ok(())
}
