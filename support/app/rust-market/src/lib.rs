//! Supplies the price through two interfaces using only the exported WIT.

wit_bindgen::generate!({
    world: "shop",
    path: "wit",
});

use exports::example::market::{
  read, sale,
  types::{Price, Problem},
};

struct Market;

impl read::Guest for Market {
  /// Returns the same listed price as the dX implementation.
  fn get() -> Price {
    Price {
      amount: 4_294_967_338,
    }
  }
}

impl sale::Guest for Market {
  /// Retrieves the amount despite the type and function sharing a name.
  fn price(value: Price) -> i64 {
    value.amount
  }

  /// Preserves the rejected price in a typed error.
  fn quote(item: Price) -> Result<Price, Problem> {
    if item.amount > 0 {
      Ok(item)
    } else {
      Err(Problem::Bad(item))
    }
  }
}

export!(Market);
