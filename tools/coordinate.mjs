/**
 * Checks whether a decimal line or column fits in a positive signed 32-bit integer.
 */
export function coordinate(value) {
  return /^[0-9]+$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647
}
