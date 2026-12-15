/**
 * Checks decimal positions before passing them to the compiler as signed 32-bit integers.
 */
export function coordinate(value, minimum = 1) {
  return /^[0-9]+$/.test(value) && Number(value) >= minimum && Number(value) <= 2147483647
}
