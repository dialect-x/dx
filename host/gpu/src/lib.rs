//! Draws a dX scene in a single instanced WebGPU pass.

use dx_frame::Rectangle;

const STRIDE: usize = 20;
const LIMIT: usize = 3276;

/// Reuses one pipeline and its upload buffers across frames.
pub struct Renderer {
  device: wgpu::Device,
  queue: wgpu::Queue,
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
      pipeline,
      viewport,
      bindings,
      instances,
    }
  }

  /// Clears to transparent black and draws the supplied frame in order.
  /// The target must match the dimensions and format selected by the caller.
  pub fn draw(
    &mut self,
    target: &wgpu::TextureView,
    size: [u32; 2],
    frame: &[Rectangle],
  ) -> Result<(), &'static str> {
    if !size.iter().all(|n| (1..=16_384).contains(n)) {
      return Err("invalid dX viewport size");
    }
    if frame.len() > LIMIT {
      return Err("too many rectangles in dX frame");
    }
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
          view: target,
          depth_slice: None,
          resolve_target: None,
          ops: wgpu::Operations {
            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
            store: wgpu::StoreOp::Store,
          },
        })],
        ..Default::default()
      });
      pass.set_pipeline(&self.pipeline);
      pass.set_bind_group(0, &self.bindings, &[]);
      pass.set_vertex_buffer(0, self.instances.slice(..));
      pass.draw(0..4, 0..frame.len() as u32);
    }
    self.queue.submit([encoder.finish()]);
    Ok(())
  }
}
