const steering = 'example:dusk/helm@1.0.0#steer'
const buttons = 'L.R'
const limit = 1500
const rate = 60

/** Runs a trusted pilot in its own fresh ferry until the boat reaches port or the clock expires. */
export function record(ferry, pilot) {
  const boat = new WebAssembly.Instance(ferry).exports
  const steer = new WebAssembly.Instance(pilot).exports[steering]
  let tape = ''
  while (tape.length < limit) {
    const helm = steer(boat.position(), boat.speed(), boat.goal())
    const result = boat.step(helm)
    if (result === -1) throw new Error('Invalid helm ' + helm + ' at tick ' + boat.tick())
    tape += buttons[helm + 1]
    if (result) return tape
  }
  throw new Error('The ferry did not stop after 1500 ticks.')
}

// The worker never receives the active instance or any browser controls.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({data}) => {
    try {
      self.postMessage({tape: record(new WebAssembly.Module(data.ferry), new WebAssembly.Module(data.pilot))})
    } catch (error) {
      self.postMessage({error: error.message})
    }
  }
}

/** Checks the entire recording on a fresh instance before replacing a voyage. */
export function validate(ferry, bytes) {
  if (bytes.length > limit + 2) throw new Error('Expected at most 1500 ticks.')
  let tape = String.fromCharCode(...bytes)
  if (tape.endsWith('\r\n')) tape = tape.slice(0, -2)
  else if (tape.endsWith('\n')) tape = tape.slice(0, -1)
  if (tape.length > limit) throw new Error('Expected at most 1500 ticks.')
  const boat = new WebAssembly.Instance(ferry).exports
  for (const ch of tape) {
    if (boat.step(buttons.indexOf(ch) - 1) === -1) throw new Error('Rejected input at tick ' + boat.tick())
  }
  return tape
}

function demonstration(url, ferry, pilot, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(url, {type: 'module'})
    const timer = setTimeout(() => finish({error: 'The pilot took too long.'}), 3000)
    const cancel = () => finish({error: 'Cancelled.'})
    function finish({tape, error}) {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      worker.terminate()
      if (error) reject(new Error(error))
      else resolve(tape)
    }
    worker.onmessage = ({data}) => finish(data)
    worker.onerror = () => finish({error: 'The pilot could not start.'})
    signal.addEventListener('abort', cancel, {once: true})
    try { worker.postMessage({ferry, pilot}) } catch (error) { finish({error: error.message}) }
  })
}

/** Drives the frame host at a fixed tick rate with keyboard, pointer or recorded input. */
export async function play(host, url, bytes, pilots) {
  const ferry = await WebAssembly.compile(bytes)
  const boat = new WebAssembly.Instance(ferry).exports
  const el = id => document.getElementById(id)
  const canvas = document.querySelector('canvas')
  const paint = host.software(canvas)
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const held = new Map()
  const keys = {ArrowLeft: -1, ArrowRight: 1, KeyA: -1, KeyD: 1}
  let mode = 'ready', tape = '', replay = '', request
  let previous = 0, elapsed = 0, lastLight = -1, frameId, pulse = 0, direction = 0

  function notice(message) {
    el('notice').textContent = message
    el('notice').hidden = !message
  }

  function show(at) {
    paint(host.frame(boat, canvas.width, canvas.height, at))
    el('clock').textContent = ((limit - boat.tick()) / rate).toFixed(2)
    el('clock').classList.toggle('low', boat.tick() >= limit - 5 * rate && boat.status() !== 1)
    if (lastLight !== boat.lit()) {
      lastLight = boat.lit()
      el('lights').setAttribute('aria-label', lastLight + ' of 5 lanterns lit')
      Array.from(el('lights').children).forEach((light, i) => light.classList.toggle('on', i < lastLight))
    }
    el('save').disabled = el('replay').disabled = !tape
  }

  function updateKeys() {
    const down = new Set(held.values())
    el('left').classList.toggle('down', down.has(-1))
    el('right').classList.toggle('down', down.has(1))
    direction = Number(down.has(1)) - Number(down.has(-1))
  }

  function schedule() {
    cancelAnimationFrame(frameId)
    if (mode === 'running' || (mode === 'ready' && !still.matches)) frameId = requestAnimationFrame(advance)
  }

  function setMode(next) {
    mode = next
    previous = performance.now()
    elapsed = 0
    if (mode !== 'running') {
      held.clear()
      updateKeys()
      pulse = 0
    }
    const paused = mode === 'paused', ended = mode === 'ended'
    el('banner').hidden = !paused && !ended
    el('pause').disabled = mode !== 'running'
    el('left').disabled = el('right').disabled = ended
    el('hint').textContent = ended ? 'Replay or save your voyage.' :
      replay ? 'Steer to take the helm.' : 'Light all five lanterns in 25 seconds.'
    el('help').hidden = ended
    if (paused || ended) {
      const won = boat.status() === 1
      el('title').textContent = paused ? 'Paused' : won ? 'Harbor alight' : 'Time’s up'
      el('detail').textContent = boat.lit() + ' of 5 lanterns in ' + (boat.tick() / rate).toFixed(2) + ' seconds'
      el('action').textContent = ended ? 'Sail again' : 'Resume'
      el('action').focus({preventScroll: true})
    }
    show(boat.tick())
    schedule()
  }

  function cancel() {
    request?.abort()
    request = undefined
    el('watch').disabled = false
    notice('')
  }

  function reset(input = '') {
    cancel()
    boat.reset()
    tape = ''
    replay = input
    held.clear()
    updateKeys()
    pulse = 0
    setMode(replay ? 'running' : 'ready')
  }

  function advance(now) {
    if (mode === 'ready') show(Math.floor(now * rate / 1000))
    if (mode === 'running') {
      elapsed += Math.min(250, Math.max(0, now - previous)) * rate
      previous = Math.max(previous, now)
      const before = boat.tick()
      while (elapsed >= 1000) {
        elapsed -= 1000
        const input = replay ? buttons.indexOf(replay[boat.tick()]) - 1 : direction || pulse
        pulse = 0
        const result = boat.step(input)
        if (result < 0) throw new Error('The boat rejected a control.')
        tape += buttons[input + 1]
        if (result) {
          replay = ''
          setMode('ended')
          return
        }
        if (replay && tape.length === replay.length) {
          replay = ''
          setMode('paused')
          return
        }
      }
      if (boat.tick() !== before) show(boat.tick())
    }
    schedule()
  }

  function press(key, direction) {
    if (mode === 'ended') return
    cancel()
    if (mode !== 'running' || replay) {
      replay = ''
      setMode('running')
    }
    held.set(key, direction)
    updateKeys()
    // Even a tap that begins and ends between two frames supplies one input.
    pulse = held.size === 1 ? direction : 0
  }

  function release(key) {
    if (held.delete(key)) updateKeys()
  }

  function pause() {
    // An unfinished load must never restart a paused or hidden voyage.
    if (request) cancel()
    if (mode === 'running') setMode('paused')
  }

  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.tagName === 'SELECT') return
    if (Object.hasOwn(keys, event.code)) {
      event.preventDefault()
      if (!event.repeat) press(event.code, keys[event.code])
    } else if (event.code === 'Escape' || (event.code === 'Space' && event.target.tagName !== 'BUTTON')) {
      event.preventDefault()
      if (!event.repeat) mode === 'paused' && !request ? setMode('running') : pause()
    } else if (event.code === 'KeyR' && !event.repeat) reset()
  })
  window.addEventListener('keyup', event => release(event.code))
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
  still.addEventListener('change', () => { if (mode === 'ready') setMode('ready') })
  for (const [button, direction] of [[el('left'), -1], [el('right'), 1]]) {
    button.onpointerdown = event => {
      if (event.button !== 0) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      press(event.pointerId, direction)
    }
    button.onlostpointercapture = button.onpointerup = button.onpointercancel = event => release(event.pointerId)
    button.oncontextmenu = event => event.preventDefault()
    button.onclick = event => {
      if (event.detail) return
      const key = Symbol()
      press(key, direction)
      setTimeout(() => release(key), 120)
    }
  }
  el('pause').onclick = pause
  el('action').onclick = () => {
    cancel()
    if (mode === 'ended') reset()
    else setMode('running')
  }
  el('reset').onclick = () => reset()
  el('replay').onclick = () => reset(tape)
  el('save').onclick = () => {
    const link = document.createElement('a')
    link.download = 'dusk-' + boat.tick() + '.txt'
    link.href = URL.createObjectURL(new Blob([tape + '\n'], {type: 'text/plain'}))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  async function load(read) {
    pause()
    notice('')
    const task = request = new AbortController()
    el('watch').disabled = true
    try {
      const input = await read(task.signal)
      if (!task.signal.aborted) reset(input)
    } catch (error) {
      if (!task.signal.aborted) {
        cancel()
        notice(error.message)
      }
    }
  }

  el('watch').onclick = () => load(signal => demonstration(url, bytes, pilots[el('pilot').value], signal))
  el('open').onclick = () => {
    pause()
    el('file').click()
  }
  el('file').onchange = () => {
    const file = el('file').files[0]
    el('file').value = ''
    if (file) load(async () => {
      if (file.size > limit + 2) throw new Error('Expected at most 1500 ticks.')
      return validate(ferry, new Uint8Array(await file.arrayBuffer()))
    })
  }
  el('reset').disabled = el('open').disabled = false
  reset()
}
