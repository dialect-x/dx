export const decimals = ['0', '-0', '-0.000E999', '1e9999999999999999', '-1e-9999999999999',
  '9007199254740991', '9007199254740992', '9007199254740993', '9007199254740995',
  '1.7976931348623157e308', '2.2250738585072014e-308', '0.1', '1e23',
  '1' + '0'.repeat(1500) + 'e-1500', '0.' + '0'.repeat(1400) + '1e1401']
function aroundMidpoint(numerator, power) {
  // Express numerator * 2^power exactly, then perturb its last decimal place.
  const places = Math.max(0, -power)
  const coefficient = power < 0 ? numerator * 5n ** BigInt(places) : numerator << BigInt(power)
  for (const delta of [-1n, 0n, 1n]) {
    const source = (coefficient + delta).toString() + 'e-' + places
    decimals.push(source, '-' + source)
  }
}
aroundMidpoint(1n, -1075)                 // zero to minimum subnormal
aroundMidpoint(3n, -1075)                 // odd subnormal to even subnormal
aroundMidpoint((1n << 53n) - 1n, -1075)   // largest subnormal to minimum normal
aroundMidpoint((1n << 53n) + 1n, -53)     // 1 to its successor
aroundMidpoint((1n << 54n) - 1n, 970)     // maximum finite to infinity
decimals.push((5n ** 1075n).toString() + '0'.repeat(160) + '1e-1236')
let seed = 0x8d7c29fa
function random(bound) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return Math.floor(seed / 2 ** 32 * bound)
}
for (let i = 0; i < 120; i++) {
  const fraction = Array.from({length: 1 + random(80)}, () => random(10)).join('')
  decimals.push((i % 2 ? '-' : '') + (1 + random(9)) + '.' + fraction + 'e' + (random(650) - 334))
}
