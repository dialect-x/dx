import {mkdirSync, rmSync, writeFileSync} from 'node:fs'

/** Exercises import changes and recovery against each compiler's one-shot checker. */
export async function checkImportEdits(file, dep, compare) {
  // Dropping an import makes its deleted file irrelevant in the same revision.
  writeFileSync(file, '(fn run [] i32/T 7)')
  rmSync(dep)
  await compare(true)
  await compare(true)
  writeFileSync(file, '(import dep :as d) (fn run [] i32/T (d/value))')
  await compare(false)
  writeFileSync(dep, '(fn value [] i32/T 42)', {flag: 'wx'})
  await compare(true)
  for (const edit of ['(fn value [] bool/T true)', '(', Buffer.from([0xff])]) {
    writeFileSync(dep, edit)
    await compare(false)
  }
  rmSync(dep)
  mkdirSync(dep)
  await compare(false)
  rmSync(dep, {recursive: true})
  await compare(false)
  writeFileSync(dep, '(fn value [] i32/T 43)', {flag: 'wx'})
  await compare(true)
}
