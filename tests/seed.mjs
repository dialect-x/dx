import {execFileSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
import {readFile} from '../tools/check-source.mjs'

function assemble(wat) {
  return execFileSync('wasm-tools', ['parse', '-'], {input: wat})
}

function snapshot(dir) {
  return Object.fromEntries(readdirSync(dir)
    .filter(file => file.endsWith('.dx') && !file.endsWith('_test.dx'))
    .map(file => [dir + '/' + file, readFile(dir + '/' + file)]))
}

/**
 * Use to prepare a compiler seed for a process without build tools.
 * Assemble the host adapters and capture the compiler and library sources.
 */
export function prepare(bootstrap, seed) {
  const host = assemble(bootstrap.compile(`
(import std/map)
(import std/result)
(fn files [] (map/T text/T text/T) (map/create))
(fn put [(files (map/T text/T text/T)) (path text/T) (source text/T)] unit/T (map/put files path source))
(fn loader [(files (map/T text/T text/T)) (library (map/T text/T text/T))] (-> text/T (result/T text/T text/T))
  (lambda [path]
    (match (map/get files path)
      ((Some source) (variant _ Ok source))
      ((None)
        (match (map/get library path)
          ((Some source) (variant _ Ok source))
          ((None) (variant _ Err "not found")))))))
(fn message [(r (result/T byte-array/T text/T))] text/T
  (match r ((Ok _) "") ((Err e) e)))
(fn bytes [(r (result/T byte-array/T text/T))] byte-array/T
  (match r ((Ok data) data) (_ (trap))))`, '{}'))
  const arrays = assemble(`(module
    (type $t (array (mut i16)))
    (type $b (array (mut i8)))
    (func (export "make") (param i32) (result (ref $t)) (array.new_default $t (local.get 0)))
    (func (export "put") (param (ref $t) i32 i32) (array.set $t (local.get 0) (local.get 1) (local.get 2)))
    (func (export "get") (param (ref $t) i32) (result i32) (array.get_u $t (local.get 0) (local.get 1)))
    (func (export "length") (param (ref $t)) (result i32) (array.len (local.get 0)))
    (func (export "byte") (param (ref $b) i32) (result i32) (array.get_u $b (local.get 0) (local.get 1)))
    (func (export "size") (param (ref $b)) (result i32) (array.len (local.get 0))))`)

  return {seed, host, arrays, sources: snapshot('compiler'), standardLibrary: snapshot('std')}
}
