//! Runs a dX scene without granting access to host devices.
//!
//! Use trusted components.
//! The resource limits apply to guest execution and do not bound compilation time or memory.

use wasmtime::component::{Component, Linker};
use wasmtime::error::Context;
use wasmtime::{Config, Engine, Result, Store, StoreLimits, StoreLimitsBuilder, ensure};

mod bindings {
  wasmtime::component::bindgen!({
    path: "../../support/vendor/frame/wit",
    world: "scene",
  });
}

pub use bindings::Rectangle;

const FUEL: u64 = 5_000_000;
const PAGE: u64 = 65_536;
const HEAP: usize = 4 * 1024 * 1024;

/// Keeps a single scene instance alive across frames.
pub struct Player {
  store: Store<StoreLimits>,
  scene: bindings::Scene,
}

impl Player {
  /// Instantiates a trusted scene with an empty linker and one page of linear memory.
  pub fn new(bytes: &[u8]) -> Result<Self> {
    ensure!(bytes.len() <= 1024 * 1024, "component exceeds 1 MiB");
    let mut config = Config::new();
    // Keep the result page fixed while allowing GC records to occupy a separate heap.
    config
      .wasm_component_model(true)
      .consume_fuel(true)
      .memory_reservation(PAGE)
      .memory_may_move(false)
      .gc_heap_reservation(HEAP as u64);
    let engine = Engine::new(&config)?;
    let component = Component::new(&engine, bytes).context("compile scene")?;
    // A nonmoving reservation prevents growth but can still start larger than one page.
    let resources = component
      .resources_required()
      .context("unknown scene memory requirements")?;
    ensure!(
      resources.max_initial_memory_size.unwrap_or(0) <= 1,
      "scene memory exceeds one page"
    );
    let limits = StoreLimitsBuilder::new()
      // This ceiling also applies to growth of the WasmGC heap.
      .memory_size(HEAP)
      .memories(1)
      .table_elements(4096)
      .tables(4)
      .instances(8)
      .build();
    let mut store = Store::new(&engine, limits);
    store.limiter(|limits| limits);
    store.set_fuel(FUEL)?;
    let scene = bindings::Scene::instantiate(&mut store, &component, &Linker::new(&engine))
      .context("instantiate scene")?;
    Ok(Self { store, scene })
  }

  /// Renders one tick and returns an owned snapshot in paint order.
  /// Pass viewport dimensions from 1 through 16,384 pixels.
  /// Discard the player after a guest trap.
  pub fn render(&mut self, width: u32, height: u32, tick: u32) -> Result<Vec<Rectangle>> {
    ensure!(
      (1..=16_384).contains(&width) && (1..=16_384).contains(&height),
      "viewport dimensions must be between 1 and 16384 pixels"
    );
    self.store.set_fuel(FUEL)?;
    let items = self
      .scene
      .call_render(&mut self.store, width, height, tick)?;
    ensure!(items.len() <= 3276, "frame exceeds 3276 rectangles");
    Ok(items)
  }
}
