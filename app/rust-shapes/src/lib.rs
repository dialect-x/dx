//! Moves rectangles using the WIT contract exported by the dX library.

wit_bindgen::generate!({
    world: "layout",
    path: "../shapes/wit",
});

use exports::example::shapes::bounds::{Box as Bounds, Guest};

struct Shapes;

impl Guest for Shapes {
  /// Translates both corners without changing their vertical coordinates.
  fn move_(mut value: Bounds, by: i32) -> Bounds {
    value.min.x = value.min.x.wrapping_add(by);
    value.max.x = value.max.x.wrapping_add(by);
    value
  }
}

export!(Shapes);
