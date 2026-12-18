//! Draws a dX scene in a single instanced WebGPU pass.

use dx_frame::Rectangle;

const STRIDE: usize = 20;
const LIMIT: usize = 3276;

fn check_viewport(target: [u32; 2], origin: [u32; 2], size: [u32; 2]) -> Result<(), &'static str> {
  if !size.iter().all(|n| (1..=16_384).contains(n)) {
    return Err("invalid dX viewport size");
  }
  for i in 0..2 {
    if size[i] > target[i] || origin[i] > target[i] - size[i] {
      return Err("dX viewport exceeds target");
    }
  }
  Ok(())
}

/// Reuses one pipeline and its upload buffers across frames.
pub struct Renderer {
  device: wgpu::Device,
  queue: wgpu::Queue,
  format: wgpu::TextureFormat,
  pipeline: wgpu::RenderPipeline,
  viewport: wgpu::Buffer,
  bindings: wgpu::BindGroup,
  instances: wgpu::Buffer,
}

impl Renderer {
  /// Creates a renderer for a single-sample target of the supplied format.
  /// Use a non-sRGB normalized target for blending in the frame's color space.
  pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, format: wgpu::TextureFormat) -> Self {
    let shader = device.create_shader_module(wgpu::include_wgsl!("../rectangle.wgsl"));
    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
      label: Some("dX rectangle pipeline"),
      layout: None,
      vertex: wgpu::VertexState {
        module: &shader,
        entry_point: Some("vertex"),
        compilation_options: Default::default(),
        buffers: &[Some(wgpu::VertexBufferLayout {
          array_stride: STRIDE as u64,
          step_mode: wgpu::VertexStepMode::Instance,
          attributes: &wgpu::vertex_attr_array![0 => Sint32x2, 1 => Uint32x2, 2 => Unorm8x4],
        })],
      },
      primitive: wgpu::PrimitiveState {
        topology: wgpu::PrimitiveTopology::TriangleStrip,
        ..Default::default()
      },
      depth_stencil: None,
      multisample: Default::default(),
      fragment: Some(wgpu::FragmentState {
        module: &shader,
        entry_point: Some("fragment"),
        compilation_options: Default::default(),
        targets: &[Some(wgpu::ColorTargetState {
          format,
          blend: Some(wgpu::BlendState::ALPHA_BLENDING),
          write_mask: wgpu::ColorWrites::ALL,
        })],
      }),
      multiview_mask: None,
      cache: None,
    });
    let viewport = device.create_buffer(&wgpu::BufferDescriptor {
      label: Some("dX viewport"),
      size: 8,
      usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
      mapped_at_creation: false,
    });
    let bindings = device.create_bind_group(&wgpu::BindGroupDescriptor {
      label: Some("dX frame bindings"),
      layout: &pipeline.get_bind_group_layout(0),
      entries: &[wgpu::BindGroupEntry {
        binding: 0,
        resource: viewport.as_entire_binding(),
      }],
    });
    let instances = device.create_buffer(&wgpu::BufferDescriptor {
      label: Some("dX rectangle instances"),
      size: (STRIDE * LIMIT) as u64,
      usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
      mapped_at_creation: false,
    });
    Self {
      device: device.clone(),
      queue: queue.clone(),
      format,
      pipeline,
      viewport,
      bindings,
      instances,
    }
  }

  /// Clears the first layer of the base image and draws a frame at the full texture size.
  pub fn draw(&mut self, target: &wgpu::Texture, frame: &[Rectangle]) -> Result<(), &'static str> {
    self.draw_at(target, [0, 0], [target.width(), target.height()], frame)
  }

  /// Clears the first layer of the base image to transparent black and draws inside the viewport.
  /// Supply the top left origin and size in pixels of a single-sample 2D target on this device.
  /// Pass the same size to the guest so rectangle coordinates are relative to the viewport.
  pub fn draw_at(
    &mut self,
    target: &wgpu::Texture,
    origin: [u32; 2],
    size: [u32; 2],
    frame: &[Rectangle],
  ) -> Result<(), &'static str> {
    check_viewport([target.width(), target.height()], origin, size)?;
    if target.format() != self.format
      || target.dimension() != wgpu::TextureDimension::D2
      || target.sample_count() != 1
      || !target
        .usage()
        .contains(wgpu::TextureUsages::RENDER_ATTACHMENT)
    {
      return Err("incompatible dX render target");
    }
    if frame.len() > LIMIT {
      return Err("too many rectangles in dX frame");
    }
    let view = target.create_view(&wgpu::TextureViewDescriptor {
      dimension: Some(wgpu::TextureViewDimension::D2),
      mip_level_count: Some(1),
      array_layer_count: Some(1),
      ..Default::default()
    });
    if let Some(length) = wgpu::BufferSize::new((frame.len() * STRIDE) as u64) {
      let mut upload = self
        .queue
        .write_buffer_with(&self.instances, 0, length)
        .ok_or("failed to stage dX frame")?;
      for (i, r) in frame.iter().enumerate() {
        let words = [r.x as u32, r.y as u32, r.width, r.height, r.rgba];
        let bytes = words.map(u32::to_le_bytes);
        upload
          .slice(i * STRIDE..(i + 1) * STRIDE)
          .copy_from_slice(bytes.as_flattened());
      }
    }
    self
      .queue
      .write_buffer(&self.viewport, 0, size.map(u32::to_le_bytes).as_flattened());
    let mut encoder = self.device.create_command_encoder(&Default::default());
    {
      let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("dX frame"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
          view: &view,
          depth_slice: None,
          resolve_target: None,
          ops: wgpu::Operations {
            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
            store: wgpu::StoreOp::Store,
          },
        })],
        ..Default::default()
      });
      pass.set_viewport(
        origin[0] as f32,
        origin[1] as f32,
        size[0] as f32,
        size[1] as f32,
        0.0,
        1.0,
      );
      pass.set_pipeline(&self.pipeline);
      pass.set_bind_group(0, &self.bindings, &[]);
      pass.set_vertex_buffer(0, self.instances.slice(..));
      pass.draw(0..4, 0..frame.len() as u32);
    }
    self.queue.submit([encoder.finish()]);
    Ok(())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn fits_half_open_edges_without_wrapping() {
    let target = [20_000, 800];
    assert!(check_viewport(target, [3_616, 0], [16_384, 800]).is_ok());
    assert!(check_viewport(target, [19_999, 799], [1, 1]).is_ok());
    for (origin, size) in [
      ([0, 0], [16_385, 800]),
      ([0, 0], [1, 0]),
      ([3_617, 0], [16_384, 800]),
      ([0, 1], [1, 800]),
      ([0, 0], [1, 801]),
      ([u32::MAX, 0], [1, 1]),
      ([0, u32::MAX], [1, 1]),
    ] {
      assert!(check_viewport(target, origin, size).is_err());
    }
  }
}
