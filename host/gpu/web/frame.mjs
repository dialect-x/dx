const stride = 20
const limit = 3276

function checkSize(width, height) {
  for (const value of [width, height]) {
    if (!Number.isInteger(value) || value < 1 || value > 16384) {
      throw new RangeError('Expected viewport dimensions between 1 and 16384 pixels')
    }
  }
}

function region(target, bytes, bounds = {x: 0, y: 0, width: target.width, height: target.height}) {
  const {x, y, width, height} = bounds
  checkSize(width, height)
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 ||
      x > target.width - width || y > target.height - height) {
    throw new RangeError('Viewport exceeds the render target')
  }
  if (!(bytes instanceof Uint8Array) || bytes.byteLength % stride || bytes.byteLength > limit * stride) {
    throw new RangeError('Invalid dX rectangle batch')
  }
  // Detached and out-of-bounds views also report zero bytes.
  // Creating an iterator checks the view without copying a frame.
  if (bytes.byteLength === 0) {
    try { bytes.values() } catch { throw new RangeError('Invalid dX rectangle batch') }
  }
  return {x, y, width, height}
}

/** Reads an ordered frame from a trusted dX core module until its next render call. */
export function frame({memory, render}, width, height, tick) {
  checkSize(width, height)
  const descriptor = render(width, height, tick) >>> 0
  const view = new DataView(memory.buffer)
  if (descriptor % 4 || descriptor + 8 > view.byteLength) {
    throw new RangeError('Invalid dX frame descriptor')
  }
  const offset = view.getUint32(descriptor, true)
  const count = view.getUint32(descriptor + 4, true)
  if (offset % 4 || count > limit || offset + count * stride > view.byteLength) {
    throw new RangeError('Invalid dX rectangle list')
  }
  return new Uint8Array(view.buffer, offset, count * stride)
}

/** Creates a WebGPU renderer that consumes one borrowed frame per draw. */
export async function renderer(device, format, code) {
  const module = device.createShaderModule({code})
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: {
      module, entryPoint: 'vertex',
      buffers: [{
        arrayStride: stride, stepMode: 'instance',
        attributes: [
          {shaderLocation: 0, offset: 0, format: 'sint32x2'},
          {shaderLocation: 1, offset: 8, format: 'uint32x2'},
          {shaderLocation: 2, offset: 16, format: 'unorm8x4'},
        ],
      }],
    },
    primitive: {topology: 'triangle-strip'},
    fragment: {
      module, entryPoint: 'fragment',
      targets: [{
        format,
        blend: {
          color: {srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha'},
          alpha: {srcFactor: 'one', dstFactor: 'one-minus-src-alpha'},
        },
      }],
    },
  })
  const viewport = device.createBuffer({size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST})
  const instances = device.createBuffer({size: stride * limit, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST})
  const bindings = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{binding: 0, resource: {buffer: viewport}}],
  })
  return (texture, bytes, bounds) => {
    const {x, y, width, height} = region(texture, bytes, bounds)
    if (texture.format !== format || texture.dimension !== '2d' || texture.sampleCount !== 1 ||
        !(texture.usage & GPUTextureUsage.RENDER_ATTACHMENT)) {
      throw new RangeError('Incompatible dX render target')
    }
    const view = texture.createView({dimension: '2d', mipLevelCount: 1, arrayLayerCount: 1})
    if (bytes.byteLength) {
      device.queue.writeBuffer(viewport, 0, new Uint32Array([width, height]))
      device.queue.writeBuffer(instances, 0, bytes)
    }
    const commands = device.createCommandEncoder()
    const pass = commands.beginRenderPass({
      colorAttachments: [{view, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store'}],
    })
    // An empty frame only needs the clear.
    if (bytes.byteLength) {
      pass.setViewport(x, y, width, height, 0, 1)
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bindings)
      pass.setVertexBuffer(0, instances)
      pass.draw(4, bytes.byteLength / stride)
    }
    pass.end()
    device.queue.submit([commands.finish()])
  }
}

/** Draws the same ordered batch on a 2D canvas when WebGPU is unavailable. */
export function software(canvas) {
  const context = canvas.getContext('2d')
  return (bytes, bounds) => {
    const box = region(canvas, bytes, bounds)
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    context.clearRect(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < bytes.length; i += stride) {
      const r = bytes[i + 16], g = bytes[i + 17], b = bytes[i + 18], a = bytes[i + 19] / 255
      context.fillStyle = `rgba(${r},${g},${b},${a})`
      const x = data.getInt32(i, true), y = data.getInt32(i + 4, true)
      const left = Math.max(x, 0), top = Math.max(y, 0)
      const right = Math.min(box.width, x + data.getUint32(i + 8, true))
      const bottom = Math.min(box.height, y + data.getUint32(i + 12, true))
      if (left < right && top < bottom) {
        context.fillRect(box.x + left, box.y + top, right - left, bottom - top)
      }
    }
  }
}
