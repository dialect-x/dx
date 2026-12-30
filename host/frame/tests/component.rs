use dx_frame::{Player, Rectangle};
use std::path::Path;
use std::process::Command;

/// Builds each fixture with the checkout's ordinary target resolution and WIT checks.
fn build(directory: &str, target: &str) -> Vec<u8> {
  let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
    .join("../..")
    .canonicalize()
    .unwrap();
  let work = tempfile::tempdir().unwrap();
  let path = work.path().join("scene.wasm");
  let result = Command::new(repo.join("dx"))
    .current_dir(repo.join(directory))
    .args(["build", "--workspace"])
    .arg(&repo)
    .args(["--target", target, "-o"])
    .arg(&path)
    .output()
    .unwrap();
  assert!(
    result.status.success(),
    "{}",
    String::from_utf8_lossy(&result.stderr)
  );
  std::fs::read(path).unwrap()
}

fn words(frame: &[Rectangle]) -> Vec<(i32, i32, u32, u32, u32)> {
  frame
    .iter()
    .map(|r| (r.x, r.y, r.width, r.height, r.rgba))
    .collect()
}

#[test]
fn lifts_frames_in_paint_order_and_reuses_the_instance() {
  let mut player = Player::new(&build("examples/dusk", "dusk")).unwrap();
  let first = player.render(320, 200, 0).unwrap();
  let expected = words(&first);
  assert_eq!(expected[0], (0, 0, 320, 3, 0xff461714));
  assert_eq!(expected[1], (0, 3, 320, 3, 0xff47191a));
  let later = player.render(640, 400, 48).unwrap();
  assert_eq!(words(&later)[0], (0, 0, 640, 6, 0xff461714));
  assert_eq!(words(&first), expected);
  assert!(player.render(0, 1, 0).is_err());
  assert!(player.render(1, 16_385, 0).is_err());
  assert_ne!(words(&player.render(320, 200, 48).unwrap()), expected);
  for tick in 0..1440 {
    player
      .render(320, 200, tick)
      .unwrap_or_else(|error| panic!("tick {tick}: {error:#}"));
  }
  assert_eq!(words(&player.render(320, 200, 1440).unwrap()), expected);
}

#[test]
fn replays_the_calibration_scene_at_every_tick_and_viewport_extreme() {
  let mut player = Player::new(&build("support/vendor/frame", "calibration")).unwrap();
  for (width, height) in [(1, 1), (317, 201), (960, 600), (16_384, 16_384)] {
    let first = words(&player.render(width, height, 0).unwrap());
    for tick in 0..3 {
      let frame = player
        .render(width, height, tick)
        .unwrap_or_else(|error| panic!("{width} by {height} at tick {tick}: {error:#}"));
      assert!(!frame.is_empty());
      for item in &frame {
        assert!(item.width > 0 && item.height > 0);
        assert!(item.x >= 0 && item.width <= width.saturating_sub(item.x as u32));
        assert!(item.y >= 0 && item.height <= height.saturating_sub(item.y as u32));
      }
      if width == 960 && tick > 0 {
        assert_ne!(words(&frame), first);
      }
    }
    assert_eq!(words(&player.render(width, height, 3).unwrap()), first);
  }
}

#[test]
fn declines_a_component_with_a_required_viewport_import() {
  let component = build("tests/fixtures/component/viewport", "widget");
  let error = Player::new(&component).err().unwrap();
  assert!(format!("{error:#}").contains("width"), "{error:#}");
}

#[test]
fn rejects_oversized_input_before_compilation() {
  let error = Player::new(&vec![0; 1024 * 1024 + 1]).err().unwrap();
  assert!(error.to_string().contains("1 MiB"));
}

#[test]
fn keeps_linear_memory_within_one_page_at_load_and_render() {
  let error = Player::new(&build("host/frame/tests", "large"))
    .err()
    .unwrap();
  assert!(error.to_string().contains("one page"), "{error:#}");
  let mut player = Player::new(&build("host/frame/tests", "grow")).unwrap();
  assert!(player.render(1, 1, 1).unwrap().is_empty());
}

#[test]
fn lifts_full_and_empty_lists_and_reports_guest_traps() {
  let bytes = build("host/frame/tests", "probe");
  let mut player = Player::new(&bytes).unwrap();
  let frame = player.render(1, 9, 3276).unwrap();
  assert_eq!(frame.len(), 3276);
  assert!(player.render(1, 9, 0).unwrap().is_empty());
  for (i, item) in frame.iter().enumerate() {
    assert_eq!(item.x, i as i32 - 1);
    assert_eq!(
      (item.y, item.width, item.height, item.rgba),
      (-2, 1, 9, 0xff030201)
    );
  }
  // Across these ticks the guest must reclaim prior batches to stay within its heap.
  let expected = words(&frame);
  for _ in 0..32 {
    assert_eq!(words(&player.render(1, 9, 3276).unwrap()), expected);
  }
  let error = player.render(1, 9, 1_048_576).unwrap_err();
  assert!(
    error
      .downcast_ref::<wasmtime::GcHeapOutOfMemory<()>>()
      .is_some(),
    "{error:#}"
  );

  // A trapped component instance cannot be reused to test a second failure.
  for (width, length) in [(1, 3277), (256, 1)] {
    let mut fresh = Player::new(&bytes).unwrap();
    let error = fresh.render(width, 9, length).unwrap_err();
    assert_eq!(
      error.downcast_ref::<wasmtime::Trap>(),
      Some(&wasmtime::Trap::UnreachableCodeReached),
      "{error:#}"
    );
  }
}
