const metrics = 'dx:viewport/metrics@0.1.0'

// JavaScript import descriptors omit function signatures.
// A typed width export and a typed table let the engine check both sides of this core ABI.
// Rebuild the following module with wasm-tools parse.
// (module
//   (type (func (param i32) (result i32)))
//   (import "" "" (global i32))
//   (table (export "center") 1 (ref null 0))
//   (func (export "width") (result i32) global.get 0))
const provider = new WebAssembly.Module(Uint8Array.fromBase64(
  'AGFzbQEAAAABCgJgAX8Bf2AAAX8CBgEAAAN/AAMCAQEEBQFjAAABBxICBmNlbnRlcgEABXdpZHRoAAAKBgEEACMACw=='))

function pixels(value) {
  if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647)
    throw new RangeError('Expected a signed 32-bit pixel count')
  return value
}

/** Binds the trusted core widget module to an explicit pixel width and returns its center function. */
export function bindWidget(module, grants) {
  if (!grants || !Object.hasOwn(grants, 'allowWidth')) throw new TypeError('Missing allowWidth grant')
  const available = pixels(grants.allowWidth)
  if (available < 0) throw new RangeError('Viewport width must be nonnegative')
  const imports = WebAssembly.Module.imports(module)
  if (imports.length !== 1 || imports[0].module !== metrics ||
      imports[0].name !== 'width' || imports[0].kind !== 'function')
    throw new TypeError('Expected a width function from ' + metrics)
  const host = new WebAssembly.Instance(provider, {'': {'': available}}).exports
  const {center} = new WebAssembly.Instance(module, {[metrics]: host}).exports
  host.center.set(0, center)
  return size => center(pixels(size))
}
