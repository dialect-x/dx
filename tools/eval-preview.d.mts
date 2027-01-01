/** Formats one value using the compiler's display plan and the module's typed accessors. */
export function render(
  reply: {type: string, shape: unknown, limit: number, textLimit?: number},
  api: WebAssembly.Exports,
  value: unknown,
  reader?: {units(value: object): number, read(value: object, length: number): string}
): {value: string, type: string, truncated?: boolean, length?: number}
