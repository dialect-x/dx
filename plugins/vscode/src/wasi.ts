import {WASI, type Fd} from '@bjorn3/browser_wasi_shim'

/** Runs a fresh command with its argument vector and the supplied descriptors only. */
export function start(module: WebAssembly.Module, args: string[], files: Fd[]) {
  const wasi = new WASI(args, [], files, {debug: false})
  // The 0.4.2 shim counts UTF-16 units but args_get writes UTF-8 bytes and a terminator per argument.
  const encoder = new TextEncoder()
  const size = args.reduce((sum, arg) => sum + encoder.encode(arg).byteLength + 1, 0)
  wasi.wasiImport.args_sizes_get = (count: number, bytes: number) => {
    const memory = new DataView(wasi.inst.exports.memory.buffer)
    memory.setUint32(count, args.length, true)
    memory.setUint32(bytes, size, true)
    return 0
  }
  const instance = new WebAssembly.Instance(module, {wasi_snapshot_preview1: wasi.wasiImport})
  return wasi.start(instance as Parameters<WASI['start']>[0])
}
