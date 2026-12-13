/**
 * Use to validate a line or column argument.
 * Accept only decimal digits representing a positive signed 32-bit integer.
 */
export function coordinate(value) {
  return /^[0-9]+$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647
}
