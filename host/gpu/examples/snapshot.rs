//! Captures a trusted scene as a PNG using an offscreen target.

use dx_frame::{Player, Rectangle};
use dx_gpu::Renderer;
use std::error::Error;
use std::fs::File;
use std::io::{BufWriter, Read};
use std::sync::mpsc;

const WIDTH: u32 = 960;
const HEIGHT: u32 = 600;
const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn pixels(rectangles: &[Rectangle]) -> Result<Vec<u8>> {
  capture(1, 1, |renderer, texture| {
    Ok(renderer.draw(texture, rectangles)?)
  })
}

fn capture(
  layers: u32,
  mip_level_count: u32,
  draw: impl FnOnce(&mut Renderer, &wgpu::Texture) -> Result<()>,
) -> Result<Vec<u8>> {
  let instance = wgpu::Instance::default();
  let adapter = pollster::block_on(instance.request_adapter(&Default::default()))?;
  let info = adapter.get_info();
  eprintln!("{} ({:?}, {:?})", info.name, info.backend, info.device_type);
  let (device, queue) = pollster::block_on(adapter.request_device(&Default::default()))?;
  let mut renderer = Renderer::new(&device, &queue, FORMAT);
  let size = wgpu::Extent3d {
    width: WIDTH,
    height: HEIGHT,
    depth_or_array_layers: 1,
  };
  let texture = device.create_texture(&wgpu::TextureDescriptor {
    label: Some("dX snapshot"),
    size: wgpu::Extent3d {
      depth_or_array_layers: layers,
      ..size
    },
    mip_level_count,
    sample_count: 1,
    dimension: wgpu::TextureDimension::D2,
    texture_binding_view_dimension: None,
    format: FORMAT,
    usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
    view_formats: &[],
  });
  draw(&mut renderer, &texture)?;
  // A 960-pixel row occupies exactly fifteen 256-byte copy blocks.
  let readback = device.create_buffer(&wgpu::BufferDescriptor {
    label: Some("dX snapshot readback"),
    size: u64::from(WIDTH * HEIGHT * 4),
    usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
    mapped_at_creation: false,
  });
  let mut encoder = device.create_command_encoder(&Default::default());
  encoder.copy_texture_to_buffer(
    texture.as_image_copy(),
    wgpu::TexelCopyBufferInfo {
      buffer: &readback,
      layout: wgpu::TexelCopyBufferLayout {
        offset: 0,
        bytes_per_row: Some(WIDTH * 4),
        rows_per_image: None,
      },
    },
    size,
  );
  queue.submit([encoder.finish()]);
  let (send, receive) = mpsc::channel();
  readback
    .slice(..)
    .map_async(wgpu::MapMode::Read, move |result| {
      let _ = send.send(result);
    });
  device.poll(wgpu::PollType::wait_indefinitely())?;
  receive.recv()??;
  let pixels = readback.slice(..).get_mapped_range()?.to_vec();
  readback.unmap();
  Ok(pixels)
}

// PNG stores straight color channels while the render target holds premultiplied colors.
fn straighten(pixels: &mut [u8]) {
  for pixel in pixels.as_chunks_mut::<4>().0 {
    let alpha = u32::from(pixel[3]);
    if alpha > 0 && alpha < 255 {
      for channel in &mut pixel[..3] {
        *channel = ((u32::from(*channel) * 255 + alpha / 2) / alpha).min(255) as u8;
      }
    }
  }
}

fn main() -> Result<()> {
  let args: Vec<_> = std::env::args_os().skip(1).collect();
  let [source, tick, destination] = args.as_slice() else {
    return Err("usage: snapshot SCENE.wasm TICK OUTPUT.png".into());
  };
  let tick = tick.to_str().ok_or("expected an unsigned tick")?.parse()?;
  let mut bytes = Vec::new();
  File::open(source)?
    .take(1024 * 1024 + 1)
    .read_to_end(&mut bytes)?;
  let mut player = Player::new(&bytes).map_err(|e| format!("{e:#}"))?;
  let frame = player
    .render(WIDTH, HEIGHT, tick)
    .map_err(|e| format!("{e:#}"))?;
  let mut image = pixels(&frame)?;
  straighten(&mut image);
  let file = BufWriter::new(File::create_new(destination)?);
  let mut encoder = png::Encoder::new(file, WIDTH, HEIGHT);
  encoder.set_color(png::ColorType::Rgba);
  encoder.set_depth(png::BitDepth::Eight);
  let mut writer = encoder.write_header()?;
  writer.write_image_data(&image)?;
  writer.finish()?;
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn straightens_partial_alpha_without_overflow() {
    let mut bytes = [25, 50, 128, 128, 255, 1, 0, 255, 0, 0, 0, 0];
    straighten(&mut bytes);
    assert_eq!(bytes, [50, 100, 255, 128, 255, 1, 0, 255, 0, 0, 0, 0]);
  }

  #[test]
  #[ignore = "requires a WebGPU adapter"]
  fn places_clipped_rectangles_inside_an_offset_viewport() -> Result<()> {
    let background = Rectangle {
      x: i32::MIN,
      y: i32::MIN,
      width: u32::MAX,
      height: u32::MAX,
      rgba: 0xff032211,
    };
    let dot = Rectangle {
      x: -1,
      y: 0,
      width: 2,
      height: 1,
      rgba: 0xff0044bb,
    };
    // A default view of this texture would select multiple layers and mip levels.
    let output = capture(2, 2, |renderer, texture| {
      renderer.draw(texture, &[background])?;
      renderer.draw_at(texture, [37, 89], [801, 493], &[background, dot])?;
      // A refused draw must leave both the image and the upload buffers alone.
      assert!(
        renderer
          .draw_at(texture, [37, 108], [801, 493], &[])
          .is_err()
      );
      assert!(
        renderer
          .draw_at(texture, [u32::MAX, 0], [1, 1], &[])
          .is_err()
      );
      Ok(())
    })?;
    for (index, pixel) in output.as_chunks::<4>().0.iter().enumerate() {
      let (x, y) = (index as u32 % WIDTH, index as u32 / WIDTH);
      let expected = match (x, y) {
        (37, 89) => [187, 68, 0, 255],
        (37..838, 89..582) => [17, 34, 3, 255],
        _ => [0; 4],
      };
      assert_eq!(pixel, &expected, "at ({x}, {y})");
    }
    Ok(())
  }

  #[test]
  #[ignore = "requires a WebGPU adapter"]
  fn clips_at_integer_edges_and_blends_in_paint_order() -> Result<()> {
    let fill = |x, y, width, height, rgba| Rectangle {
      x,
      y,
      width,
      height,
      rgba,
    };
    let frame = [
      fill(i32::MIN, -1, 2_147_483_649, 3, 0xff0000ff),
      fill(0, 1, 2, 1, 0x8000ff00),
      fill(2, 1, 0, 1, 0xffffffff),
      fill(i32::MAX, 1, u32::MAX, u32::MAX, 0xffffffff),
      fill(
        WIDTH as i32 - 1,
        HEIGHT as i32 - 1,
        u32::MAX,
        u32::MAX,
        0xffff0000,
      ),
    ];
    let output = pixels(&frame)?;
    for (index, pixel) in output.as_chunks::<4>().0.iter().enumerate() {
      let (x, y) = (index as u32 % WIDTH, index as u32 / WIDTH);
      let expected = match (x, y) {
        (0, 0) => [255, 0, 0, 255],
        (0, 1) => [127, 128, 0, 255],
        (1, 1) => [0, 128, 0, 128],
        _ if x == WIDTH - 1 && y == HEIGHT - 1 => [0, 0, 255, 255],
        _ => [0; 4],
      };
      let tolerance = u8::from(y == 1 && x < 2);
      assert!(
        pixel
          .iter()
          .zip(expected)
          .all(|(a, b)| a.abs_diff(b) <= tolerance),
        "at ({x}, {y}) expected {expected:?} but found {pixel:?}"
      );
    }
    Ok(())
  }
}
