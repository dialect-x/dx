import type {TestCase} from './protocol'

/** Supplies only the compiled module and explicitly selected cases to a disposable worker. */
export interface TestProgram {
  bytes: Uint8Array<ArrayBuffer>
  selected: TestCase[]
}

/** Relates worker progress to the exact test selection supplied by the editor. */
export type TestEvent =
  | {type: 'started', index: number}
  | {type: 'result', index: number, error?: string}
  | {type: 'error', message: string}
  | {type: 'done'}

function validate(module: WebAssembly.Module, selected: TestCase[]) {
  if (WebAssembly.Module.imports(module).length) {
    throw new Error('This suite needs host imports. Run it with dx test in a terminal.')
  }
  const names = WebAssembly.Module.exports(module).filter(item =>
    item.kind === 'function' && item.name.startsWith('dx.test:')).map(item => item.name)
  const sections = WebAssembly.Module.customSections(module, 'dx.tests')
  if (sections.length !== 1 || sections[0].byteLength !== names.length * 16) {
    throw new Error('Expected dX test locations from the selected compiler.')
  }
  const ranges = new DataView(sections[0])
  const offsets = new Map(names.map((name, i) => [name, i * 16]))
  for (const test of selected) {
    const at = offsets.get(test.name)
    if (at === undefined ||
      ranges.getUint32(at, true) !== test.start || ranges.getUint32(at + 4, true) !== test.end) {
      throw new Error('The compiled tests differ from the editor. Refresh the tests and try again.')
    }
  }
}

function failure(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason)
}

function check(module: WebAssembly.Module, name: string): string | undefined {
  // Match the default dx test seeds and start each trial with pristine Wasm state.
  let trials = 1
  for (let seed = 0; seed < trials; seed++) {
    let hint = ''
    try {
      const fn = new WebAssembly.Instance(module).exports[name]
      if (typeof fn !== 'function' || fn.length > 1) return 'Invalid dX test signature.'
      if (fn.length) {
        trials = 100
        hint = ' (seed ' + seed + ')'
      }
      if (fn(seed) !== 1) return 'Test returned false' + hint + '.'
    } catch (error) {
      return failure(error) + hint
    }
  }
}

/** Runs import-free dX tests only inside an interruptible worker. */
export function execute(program: TestProgram, send: (event: TestEvent) => void) {
  try {
    const module = new WebAssembly.Module(program.bytes)
    validate(module, program.selected)
    for (const [index, test] of program.selected.entries()) {
      send({type: 'started', index})
      send({type: 'result', index, error: check(module, test.name)})
    }
    send({type: 'done'})
  } catch (error) {
    send({type: 'error', message: failure(error)})
  }
}
