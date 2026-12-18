// Receives one canonical rectangle as a 20-byte instance.
@group(0) @binding(0) var<uniform> viewport: vec2<u32>;

struct Vertex {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
}

@vertex
fn vertex(@builtin(vertex_index) index: u32,
  @location(0) origin: vec2<i32>,
  @location(1) extent: vec2<u32>,
  @location(2) color: vec4<f32>) -> Vertex {
  // Clip in integers before converting large opposite edges to floats.
  let begin = vec2<u32>(clamp(origin, vec2<i32>(0), vec2<i32>(viewport)));
  let skipped = vec2<u32>(0) - bitcast<vec2<u32>>(min(origin, vec2<i32>(0)));
  let size = min(extent - min(skipped, extent), viewport - begin);
  let corner = vec2<u32>(index & 1u, index >> 1u);
  let pixel = vec2<f32>(begin + corner * size);
  let position = (pixel / vec2<f32>(viewport)) * vec2<f32>(2, -2) + vec2<f32>(-1, 1);
  return Vertex(vec4<f32>(position, 0, 1), color);
}

@fragment
fn fragment(input: Vertex) -> @location(0) vec4<f32> {
  return input.color;
}
