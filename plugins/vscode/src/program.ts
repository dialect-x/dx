import {render} from '../../../tools/eval-preview.mjs'
import {bridge, type Ref} from './bridge'
import {executeCommand, type CommandProgram, type CommandResult} from './command-program'
import type {ExpressionProgram} from './protocol'
import {execute, type TestEvent, type TestProgram} from './test-program'

/** Carries one invocation to a disposable desktop or browser worker. */
export type Program = TestProgram | ExpressionProgram | CommandProgram

/** Reports test progress, a formatted expression or a finished command. */
export type ProgramEvent = TestEvent | {type: 'value', display: string} | {type: 'exit', result: CommandResult}

function bytes(encoded: string) {
  return Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
}

function reader(encoded: string) {
  const {api, text} = bridge<{units(value: Ref): number}>(bytes(encoded))
  return {units: api.units, read: text}
}

function evaluate(program: ExpressionProgram) {
  const module = new WebAssembly.Module(bytes(program.wasm))
  if (WebAssembly.Module.imports(module).length) throw new Error('Expression requires host access.')
  const api = new WebAssembly.Instance(module).exports
  if (typeof api.value !== 'function') throw new Error('Expected a compiled dX expression.')
  const result = render(program, api, api.value(), program.reader ? reader(program.reader) : undefined)
  return result.value + ' : ' + program.type
}

/** Keeps tests and expressions import-free and gives only commands access to arguments and output. */
export function run(program: Program, send: (event: ProgramEvent) => void) {
  if ('selected' in program) return execute(program, send)
  try {
    if ('args' in program) send({type: 'exit', result: executeCommand(program)})
    else send({type: 'value', display: evaluate(program)})
  } catch (error) {
    send({type: 'error', message: error instanceof Error ? error.message : String(error)})
  }
}
