import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {fileURLToPath} from 'node:url'
import {frame, renderer, software} from './frame.mjs'

test('borrows only the live records and forwards the viewport and tick', () => {
  const memory = new WebAssembly.Memory({initial: 1})
  const words = new DataView(memory.buffer)
  const render = (width, height, tick) => {
    assert.deepEqual([width, height], [640, 400])
    words.setUint32(4, 16, true)
    words.setUint32(8, tick, true)
    words.setInt32(16, -23, true)
    words.setUint32(32, 0x7f030201, true)
    return 4
  }
  const scene = {memory, render}
  const bytes = frame(scene, 640, 400, 1)
  assert.equal(bytes.buffer, memory.buffer)
  assert.equal(bytes.byteLength, 20)
  assert.equal(new DataView(bytes.buffer, bytes.byteOffset).getInt32(0, true), -23)
  assert.deepEqual([...bytes.subarray(16)], [1, 2, 3, 127])
  assert.equal(frame(scene, 640, 400, 3276).byteLength, 65520)
  assert.equal(frame(scene, 640, 400, 0).byteLength, 0)
  assert.throws(() => frame(scene, 0, 400, 1), /dimensions/)
  assert.throws(() => frame(scene, 640, 16385, 1), /dimensions/)
})

test('rejects misaligned, oversized and out-of-bounds guest data', () => {
  const memory = new WebAssembly.Memory({initial: 2})
  for (const descriptor of [-1, -4, 1, 131068]) {
    assert.throws(() => frame({memory, render: () => descriptor}, 1, 1, 0), /descriptor/)
  }
  for (const [offset, length] of [[9, 1], [8, 3277], [131056, 1], [0xfffffffc, 1], [8, 0xffffffff]]) {
    const view = new DataView(memory.buffer)
    view.setUint32(0, offset, true)
    view.setUint32(4, length, true)
    assert.throws(() => frame({memory, render: () => 0}, 1, 1, 0), /rectangle list/)
  }
})

test('the fallback clips in integers before handing coordinates to the browser', () => {
  const calls = []
  const context = {
    clearRect() {},
    fillRect(...box) { calls.push([this.fillStyle, ...box]) },
  }
  const draw = software({width: 960, height: 600, getContext: () => context})
  const bytes = new Uint8Array(40)
  const view = new DataView(bytes.buffer)
  const words = [-2147483648, -1, 2147483649, 2, 0xff030201, 1000, 0, 10, 10, 0xffffffff]
  words.forEach((value, i) => view.setUint32(i * 4, value, true))
  draw(bytes)
  assert.deepEqual(calls, [['rgba(1,2,3,1)', 0, 0, 1, 1]])
})

function invalidBatches() {
  const memory = new WebAssembly.Memory({initial: 1})
  const borrowed = new Uint8Array(memory.buffer, 0, 20)
  memory.grow(0)
  const buffer = new ArrayBuffer(20, {maxByteLength: 20})
  const resized = new Uint8Array(buffer, 0, 20)
  buffer.resize(0)
  return [borrowed, resized]
}

test('clears the whole target and clips in local pixels before placing a frame', () => {
  const calls = []
  const context = {
    clearRect(...box) { calls.push(['clear', ...box]) },
    fillRect(...box) { calls.push([this.fillStyle, ...box]) },
  }
  const draw = software({width: 960, height: 600, getContext: () => context})
  const bytes = new Uint8Array(64).subarray(4)
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  const words = [
    -2147483648, -2147483648, 0xffffffff, 0xffffffff, 0xff032211,
    -1, 0, 2, 1, 0xff0044bb,
    801, 492, 1, 1, 0xffffffff,
  ]
  words.forEach((word, i) => view.setUint32(i * 4, word, true))
  const bounds = {x: 37, y: 89, width: 801, height: 493}
  draw(bytes, bounds)
  assert.deepEqual(calls, [
    ['clear', 0, 0, 960, 600],
    ['rgba(17,34,3,1)', 37, 89, 801, 493],
    ['rgba(187,68,0,1)', 37, 89, 1, 1],
  ])
  calls.length = 0
  for (const invalid of [{x: -1}, {x: 160}, {y: 108}, {x: 1.5}, {y: NaN}, {height: 0}, {width: 16385}]) {
    assert.throws(() => draw(bytes, {...bounds, ...invalid}), RangeError)
  }
  for (const invalid of [view, bytes.subarray(1), new Uint8Array(3277 * 20), ...invalidBatches()]) {
    assert.throws(() => draw(invalid, bounds), /rectangle batch/)
  }
  assert.deepEqual(calls, [])
  draw(new Uint8Array(), {...bounds, x: 159, y: 107})
  assert.deepEqual(calls, [['clear', 0, 0, 960, 600]])
})

test('sends local dimensions to the shader and the offset to the render pass', async t => {
  for (const [name, flags] of Object.entries({
    GPUBufferUsage: {COPY_DST: 8, VERTEX: 32, UNIFORM: 64},
    GPUTextureUsage: {RENDER_ATTACHMENT: 16},
  })) {
    if (name in globalThis) continue
    globalThis[name] = flags
    t.after(() => { delete globalThis[name] })
  }
  const calls = []
  const pass = {
    setViewport(...args) { calls.push(['viewport', ...args]) },
    setPipeline() {}, setBindGroup() {}, setVertexBuffer() {},
    draw(...args) { calls.push(['draw', ...args]) },
    end() {},
  }
  const device = {
    createShaderModule() {}, createBuffer() {}, createBindGroup() {},
    createRenderPipelineAsync: async () => ({getBindGroupLayout() {}}),
    createCommandEncoder: () => ({beginRenderPass: () => pass, finish() {}}),
    queue: {
      writeBuffer(_, offset, bytes) { calls.push(['write', offset, ...bytes]) },
      submit() { calls.push(['submit']) },
    },
  }
  const texture = {
    width: 960, height: 600, format: 'rgba8unorm', dimension: '2d', sampleCount: 1,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
    createView(options) { calls.push(['view', options]) },
  }
  const draw = await renderer(device, texture.format, '')
  const empty = new Uint8Array()
  for (const invalid of [{dimension: '3d'}, {format: 'bgra8unorm'}, {sampleCount: 4}, {usage: 0}]) {
    assert.throws(() => draw({...texture, ...invalid}, empty), /render target/)
  }
  assert.throws(() => draw(texture, empty, {x: 0, y: 1, width: 960, height: 600}), RangeError)
  for (const bytes of [new Uint8Array(19), ...invalidBatches()]) {
    assert.throws(() => draw(texture, bytes), /rectangle batch/)
  }
  assert.deepEqual(calls, [])
  const view = ['view', {dimension: '2d', mipLevelCount: 1, arrayLayerCount: 1}]
  const bounds = {x: 37, y: 89, width: 801, height: 493}
  draw(texture, empty, bounds)
  assert.deepEqual(calls, [view, ['submit']])
  calls.length = 0
  const batch = new Uint8Array(40)
  draw(texture, batch, bounds)
  assert.deepEqual(calls, [
    view,
    ['write', 0, 801, 493],
    ['write', 0, ...batch],
    ['viewport', 37, 89, 801, 493, 0, 1],
    ['draw', 4, 2],
    ['submit'],
  ])
})

// Run the bundled controls with a deterministic clock and no browser or GPU.
async function checkControls(page) {
  const [, script] = page.match(/<script type="module">\s*import .*\n([\s\S]*?)<\/script>/)
  const position = {max: '1439', get valueAsNumber() { return Number(this.value) }}
  const toggle = {}, reset = {}, error = {hidden: true}, backend = {}
  const texture = {configure() {}, getCurrentTexture: () => ({createView() {}})}
  const canvas = {width: 960, height: 600, getContext: () => texture, cloneNode() {}, replaceWith() {}}
  const controls = {canvas, input: position, output: {}, '#toggle': toggle, '#reset': reset, '#error': error, '#backend': backend}
  const lost = Promise.withResolvers()
  const adapter = {requestDevice: async () => ({lost: lost.promise})}
  const calls = []
  let advance, last, redrawn
  await runInNewContext(script, {
    document: {querySelector: selector => controls[selector]},
    navigator: {gpu: {requestAdapter: async () => adapter, getPreferredCanvasFormat() {}}},
    atob, WebAssembly, performance: {now: () => 2000}, matchMedia: () => ({matches: true}),
    requestAnimationFrame: next => { advance = next },
    cancelAnimationFrame: () => { advance = undefined },
    frame(scene, width, height, tick) {
      if (tick === 7) throw new Error('failed tick')
      calls.push(tick)
      return frame(scene, width, height, tick)
    },
    renderer: async () => (_, bytes) => { last = bytes },
    software: () => bytes => { redrawn = bytes },
  })
  assert.equal(backend.textContent, 'WebGPU')
  assert.equal(toggle.textContent, 'Play')
  position.value = 40
  position.oninput()
  toggle.onclick()
  advance(1997)
  assert.equal(position.valueAsNumber, 40)
  toggle.onclick()
  lost.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(backend.textContent, 'Canvas 2D')
  assert.deepEqual(calls, [0, 40])
  assert.equal(redrawn, last)
  reset.onclick()
  assert.equal(position.valueAsNumber, 0)
  position.value = 7
  position.oninput()
  assert.equal(error.hidden, false)
  assert.equal(error.textContent, 'failed tick')
  assert.ok(toggle.disabled && reset.disabled && position.disabled)
  assert.equal(advance, undefined)
}

test('bundles a core module and replays every tick of Dusk through its exported memory', async t => {
  const cwd = fileURLToPath(new URL('../../../', import.meta.url))
  const work = mkdtempSync(join(tmpdir(), 'dx frame '))
  t.after(() => rmSync(work, {recursive: true, force: true}))
  const options = {cwd, env: {...process.env, DX_CACHE_DIR: join(work, 'cache')}}
  const path = join(work, 'dusk.wasm')
  execFileSync('./dx', ['build', '--workspace', '.', '--module', 'examples/dusk/scene.dx', '-o', path], options)
  const bytes = readFileSync(path)
  // Exercise both binary assets beyond the first 4 KiB read.
  const root = join(work, 'assets')
  mkdirSync(join(root, 'web'), {recursive: true})
  for (const asset of ['web/view.html', 'web/icon-dark.svg', 'web/dx-wordmark-dark.svg', 'rectangle.wgsl', 'web/frame.mjs']) {
    const source = readFileSync(join(cwd, 'host/gpu', asset))
    const suffix = /[.](html|svg)$/.test(asset) ? '' : '\n// ' + asset + ' '.repeat(4096) + 'end\n'
    writeFileSync(join(root, asset), Buffer.concat([source, Buffer.from(suffix)]), {flag: 'wx'})
  }
  const args = ['run', '--read-dir', root, 'host/gpu/web/page.dx']
  const page = execFileSync('./dx', [...args, '--ticks', '1440', '--rate', '30'], {...options, input: bytes}).toString()
  for (const [attribute, name] of [['href', 'icon-dark.svg'], ['src', 'dx-wordmark-dark.svg']]) {
    const svg = readFileSync(join(root, 'web', name)).toString('base64')
    assert.ok(page.includes(attribute + '="data:image/svg+xml;base64,' + svg + '"'), name)
  }
  assert.match(page, /max="1439"/)
  assert.match(page, /const rate = 30\b/)
  assert.doesNotMatch(page, /@[A-Z_]+@/)
  assert.ok(page.includes(bytes.toString('base64')))
  for (const asset of ['rectangle.wgsl', 'web/frame.mjs']) {
    assert.ok(page.includes(readFileSync(join(root, asset)).toString('base64')), asset)
  }
  await t.test('pauses, resumes, redraws on device loss and reports seek failures', () => checkControls(page))
  const {instance} = await WebAssembly.instantiate(bytes)
  const first = frame(instance.exports, 960, 600, 0).slice()
  assert.ok(first.length)
  for (let tick = 1; tick < 1440; tick++) {
    assert.ok(frame(instance.exports, 960, 600, tick).length, 'tick ' + tick)
  }
  assert.deepEqual(frame(instance.exports, 960, 600, 1440), first)

  const rejected = spawnSync('./dx', args, {...options, input: Buffer.from([0, 97, 115, 109, 13, 0, 1, 0])})
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr.toString(), /Expected an import-free scene module/)
  assert.equal(rejected.stdout.length, 0)

  writeFileSync(join(root, 'rectangle.wgsl'), Buffer.alloc(1048577))
  const oversized = spawnSync('./dx', args, {...options, input: bytes})
  assert.equal(oversized.status, 1)
  assert.match(oversized.stderr.toString(), /rectangle\.wgsl exceeds 1 MiB/)
  assert.equal(oversized.stdout.length, 0)
})

// Use the offline bootstrap, a controllable worker and two different display rates.
async function checkFerryControls(page, player) {
  const [, script] = page.match(/<script type="module">([\s\S]*?)<\/script>/)
  const elements = Object.fromEntries(Array.from(page.matchAll(/ id="(\w+)"/g), ([, id]) =>
    [id, {classList: {toggle() {}}, focus() {}, setAttribute() {}, children: []}]))
  elements.pilot.value = 'glide'
  const events = {}
  const listen = (name, fn) => { events[name] = fn }
  let worker, advance, alarm
  const url = 'data:text/javascript;base64,' + player.toString('base64')
  const context = {
    atob, WebAssembly, AbortController, performance: {now: () => 0},
    window: {addEventListener: listen}, matchMedia: () => ({matches: true, addEventListener() {}}),
    document: {getElementById: id => elements[id], querySelector: () => ({width: 960, height: 600}), addEventListener: listen},
    requestAnimationFrame: next => { advance = next }, cancelAnimationFrame: () => { advance = undefined },
    setTimeout: fn => { alarm = fn }, clearTimeout: () => { alarm = undefined },
    Worker: class {
      constructor(source, options) {
        assert.equal(source, url)
        assert.equal(options.type, 'module')
        worker = this
      }
      postMessage(data) { this.input = data }
      terminate() { this.stopped = true }
    },
    load(source) {
      if (source === url) return runInNewContext(player.toString().replace(/^export /gm, '') + '\n({play})', context)
      return {frame, software: () => () => {}}
    },
  }
  await runInNewContext('(async () => {' + script.replaceAll('import(', 'load(') + '})()', context)
  assert.equal(elements.notice.textContent, '')
  const watch = () => elements.watch.onclick()
  const pending = watch()
  assert.ok(worker.input.pilot.length)
  assert.equal(elements.watch.disabled, true)
  events.blur()
  assert.equal(worker.stopped, true)
  assert.equal(alarm, undefined)
  await pending
  assert.equal(elements.watch.disabled, false)
  assert.equal(advance, undefined)
  const slow = watch()
  alarm()
  await slow
  assert.match(elements.notice.textContent, /too long/)
  assert.equal(worker.stopped, true)
  for (const hz of [24, 120]) {
    const playing = watch()
    worker.onmessage({data: {tape: 'R'.repeat(60)}})
    await playing
    for (let i = 1; i <= hz; i++) advance(i * 1001 / hz)
    assert.equal(elements.clock.textContent, '24.00')
    assert.equal(elements.title.textContent, 'Paused')
    assert.equal(advance, undefined)
  }
}

// Exercise the developer entry point and the bytes embedded in the offline file.
test('replays both pilots through the browser and Wasmtime with the same ferry', async t => {
  const cwd = fileURLToPath(new URL('../../../', import.meta.url))
  const dir = mkdtempSync(join(tmpdir(), 'dx ferry '))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  const options = {cwd, env: {...process.env, DX_CACHE_DIR: join(dir, 'cache')}}
  for (const file of ['frame.mjs', 'dusk.html', 'icon-dark.svg', 'voyage.mjs']) {
    writeFileSync(join(dir, file), readFileSync(new URL(file, import.meta.url)), {flag: 'wx'})
  }
  function build(name, entry, ...flags) {
    execFileSync('./dx', ['build', '--workspace', '.', ...flags, entry, '-o', join(dir, name + '.wasm')], options)
  }
  build('ferry', 'examples/dusk/ferry.dx', '--module')
  build('glide', 'examples/dusk/adapter.dx', '--module')
  build('brake', 'examples/dusk/brake.dx', '--module')
  build('replay', 'examples/dusk/replay.dx')
  const bundle = ['run', '--read-dir', dir, 'host/gpu/web/dusk.dx']
  const page = execFileSync('./dx', bundle, {...options, encoding: 'utf8'})
  assert.doesNotMatch(page, /@[A-Z_]+@/)
  const check = path => {
    const data = readFileSync(join(dir, path))
    assert.equal(page.split(data.toString('base64')).length, 2, path)
    return data
  }
  assert.ok(page.includes('href="data:image/svg+xml;base64,' + check('icon-dark.svg').toString('base64') + '"'))
  check('frame.mjs')
  const player = check('voyage.mjs')
  await checkFerryControls(page, player)
  const {record, validate} = await import('data:text/javascript;base64,' + player.toString('base64'))
  const ferry = new WebAssembly.Module(check('ferry.wasm'))
  const boat = new WebAssembly.Instance(ferry).exports
  const initial = '0 1024 0 0 0 3776 0'
  const snapshot = () => [boat.tick(), boat.position(), boat.speed(), boat.lit(), boat.hold(), boat.goal(), boat.status()].join(' ')
  const header = frame(boat, 960, 600, 0).slice()
  const run = ['run', '-W', 'gc=y,function-references=y,tail-call=y', '--preload', 'ferry=ferry.wasm', 'replay.wasm']
  function compare(tape, result) {
    assert.equal(boat.reset(), 0)
    assert.equal(snapshot(), initial)
    assert.deepEqual(frame(boat, 960, 600, 0), header)
    const rows = [initial]
    for (const ch of tape) {
      assert.notEqual(boat.step('L.R'.indexOf(ch) - 1), -1)
      const row = snapshot()
      assert.ok(frame(boat, 960, 600, boat.tick()).length)
      assert.equal(snapshot(), row, 'rendering changed the state')
      rows.push(row)
    }
    assert.equal(boat.status(), result)
    assert.equal(boat.step(0), -1)
    assert.equal(snapshot(), rows.at(-1))
    const trace = execFileSync('wasmtime', run, {cwd: dir, input: tape + '\n', encoding: 'utf8'})
    assert.equal(rows.join('\n') + '\n', trace)
  }
  for (const [name, ticks] of [['glide', 625], ['brake', 629]]) {
    const pilot = new WebAssembly.Module(check(name + '.wasm'))
    const tape = record(ferry, pilot)
    assert.equal(tape.length, ticks)
    assert.equal(validate(ferry, Buffer.from(tape + '\r\n')), tape)
    compare(tape, 1)
    assert.throws(() => validate(ferry, Buffer.from(tape + '.')), new RegExp('tick ' + ticks))
  }
  compare('.'.repeat(1500), 2)
  assert.equal(validate(ferry, Buffer.from('R.L')), 'R.L')
  assert.throws(() => validate(ferry, Buffer.from('R\0L')), /tick 1/)
  assert.throws(() => validate(ferry, Buffer.from('R'.repeat(1501))), /1500 ticks/)
  assert.equal(boat.tick(), 1500)
  for (const [file, message] of [['glide', 'pilot'], ['ferry', 'ferry']]) {
    writeFileSync(join(dir, file + '.wasm'), readFileSync(join(dir, 'replay.wasm')))
    const rejected = spawnSync('./dx', bundle, {...options, encoding: 'utf8'})
    assert.equal(rejected.status, 1)
    assert.equal(rejected.stdout, '')
    assert.match(rejected.stderr, new RegExp('import-free ' + message + ' module'))
  }
})
