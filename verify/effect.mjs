// Checks host access through callbacks, static trait methods and structural derivations.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, isAbsolute, join} from 'node:path'
import {parseArgs} from 'node:util'
import {bootstrapJobs} from '../tests/bootstrap-worker.mjs'
import {verify, verifyWitnesses} from './effect-case.mjs'
import {buildMutant, runMutants} from './effect-mutant.mjs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {localCompiler} from '../tools/local-compiler.mjs'
import {withToolModules} from '../tools/standalone-session.mjs'
import {sourceLayout, workerHeap} from '../tools/standalone.mjs'
import {transfer} from '../tools/transfer.mjs'

const {values: {compiler, adapter, mutate, model, jobs, 'shared-adapter': shared}} = parseArgs({options: {
  compiler: {type: 'string'}, adapter: {type: 'string'}, 'shared-adapter': {type: 'string'},
  mutate: {type: 'boolean'}, model: {type: 'string', multiple: true}, jobs: {type: 'string'},
}})
const concurrency = jobs === undefined ? bootstrapJobs() : Number(jobs)
if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('Expected --jobs to be a positive integer')
if (adapter !== undefined && (!adapter || compiler !== undefined)) {
  throw new Error('Choose either --adapter SEED.wasm or --compiler COMMAND.wasm')
}
if (shared !== undefined && (!compiler || !mutate || !statSync(shared, {throwIfNoEntry: false})?.isFile())) {
  throw new Error('--shared-adapter requires --compiler, --mutate and an adapter file')
}

const effectFile = 'compiler/effect.dx'
const originals = new Map([effectFile, 'compiler/demand.dx', 'compiler/body.dx', 'compiler/fold.dx', 'compiler/derivation.dx'].map(file => [file, readFileSync(file, 'utf8')]))
const original = originals.get(effectFile)
const fixtures = {}
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'dx effects ')))

// Generate the selected cases once so a mutant cannot change its own inputs.
async function prepareDeliveries(load) {
  const writer = new WebAssembly.Instance(await load('verify/writer.dx')).exports
  const {inputText, readText} = transfer(writer)
  const selection = JSON.parse(readText(writer.models(model ? inputText(model.join('\0')) : null)))
  if (typeof selection === 'string') throw new Error(selection)
  const {models, ...probes} = selection.table
  const chosen = selection.indices.map(i => models[i])
  // A checker refactor can leave a mutation stale even when all programs still pass.
  const staleSites = []
  for (const {name, edit: {file, before}} of [...models, ...Object.values(probes)]) {
    const count = originals.get(file).split(before).length - 1
    if (count !== 1) staleSites.push(name + ' in ' + file + ' matched ' + count + ' sites for ' + before)
  }
  if (staleSites.length) throw new Error('Expected one match for each mutation site\n' + staleSites.join('\n'))
  for (const source of chosen) source.path = join(work, source.name + '.dx')
  const support = new Map(chosen.filter(source => source.support).map(({support}) => [support.file, support.fixture]))
  for (const [file, fixture] of support) writeFileSync(join(work, file), readFileSync(fixture), {flag: 'wx'})
  const groups = Map.groupBy(chosen, model => model.module)
  for (const [module, models] of groups) {
    const api = new WebAssembly.Instance(await load(module)).exports
    // Several models can import the same fixture supplied by this module.
    for (const library of new Set(models.map(model => model.library).filter(Boolean))) {
      writeFileSync(join(work, library + '.dx'), readText(api[library]()), {flag: 'wx'})
    }
    for (const model of models) {
      const args = model.fixture ? [writer['seal-text'](inputText(readFileSync(model.fixture, 'utf8')))] : []
      const cases = api.encode(api[model.entry](...args))
      model.cases = JSON.parse(readText(writer.write(cases)))
      if (model.fixture) assert.ok(model.cases.length, model.fixture)
      const distinct = new Set(model.cases.map(sample => sample.text))
      assert.equal(distinct.size, model.cases.length, 'Duplicate source in ' + model.name)
    }
  }
  return {chosen, ...probes}
}

function edited({edit}, source = original) {
  return source.replace(edit.before, edit.after)
}

async function checkModels(models, run) {
  // Start larger models first and keep each model's request sequence intact.
  const batch = ['--', '--batch', ...models.map(source => basename(source.path))]
  const queue = models.slice().sort((a, b) => a.count - b.count)
  // Let the first real request populate Wasmtime's code cache before starting sibling sessions.
  const workerCount = Math.min(concurrency, models.length)
  const ready = workerCount > 1 ? Promise.withResolvers() : null
  async function worker(index) {
    const active = {batch}
    if (ready) {
      if (index) await ready.promise
      else active.firstReply = ready.resolve
    }
    let failure
    try {
      while (queue.length) {
        await run(queue.pop(), active)
      }
    } catch (error) {
      queue.length = 0
      failure = error
    }
    // Release waiting workers and drain submitted inspections without masking the first failure.
    active.firstReply?.()
    try {
      await active.session?.finish()
    } catch (error) {
      failure ??= error
    }
    if (failure) throw failure
  }
  const workers = Array.from({length: workerCount}, (_, index) => worker(index))
  // Drain active sessions before the shared compiler and temporary inputs are removed.
  const results = await Promise.allSettled(workers)
  const failures = results.filter(result => result.status === 'rejected')
  if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Effect checks failed')
}

// Each revision changes one source while sharing the unchanged syntax of the compiler.
function snapshotBuilder(path) {
  const standard = moduleSnapshot('std')
  const seed = new WebAssembly.Module(readFileSync(path))
  const host = createCompiler(seed, standard)
  const sources = moduleSnapshot('compiler')
  for (const [file, content] of originals) assert.equal(sources[file], content)
  const baseline = host.snapshot(sources)
  return {
    checker(text) {
      return buildMutant(host, baseline, {file: effectFile, text})
    },
    command(source, output) {
      const input = source === original ? baseline : baseline.withChanges(effectFile, [{text: source}])
      const result = input.buildCommand('compiler/lookup.dx')
      if (result.error) throw new Error(result.error)
      writeFileSync(output, result.bytes, {flag: 'wx'})
    },
    mutants(edits) {
      // Recheck available memory after collecting the full baseline and comparison evidence.
      const limit = jobs === undefined ? bootstrapJobs(undefined, concurrency) : concurrency
      return runMutants(host, baseline, {seed, standard, sources, fixtures}, edits, limit)
    },
  }
}

// Bootstrap once from the selected command and reuse the compiler for every mutation.
// A copied lookup.dx would lose the bootstrap heap settings tied to the checkout.
function mutationBuilder(command) {
  const path = join(work, 'adapter.wasm')
  execFileSync('./dx', ['build', '--compiler', command, '--module', 'compiler/adapter.dx', '-o', path])
  return snapshotBuilder(path)
}

try {
  const build = adapter && snapshotBuilder(adapter)
  const configured = process.env.DX_COMPILER
  if (!build && compiler === undefined && configured && !isAbsolute(configured)) {
    throw new Error('DX_COMPILER must be an absolute path to a trusted compiler')
  }
  const command = build ? join(work, 'candidate.wasm') : compiler ?? (configured || localCompiler())
  if (build) build.command(original, command)
  if (!command) throw new Error('Run tools/seed.sh or pass --compiler FILE.wasm')
  if (!statSync(command, {throwIfNoEntry: false})?.isFile()) throw new Error('Expected a compiler file at ' + command)
  const {chosen, reporting, shapeKey, specialization, rows} = await withToolModules(command, workerHeap, prepareDeliveries)
  if (mutate || chosen.some(source => source.mode !== 'Check')) {
    execFileSync('verify/effect-replay.sh', ['prepare', work, command], {stdio: 'inherit'})
  }
  // Only the fixed model libraries, never another model's current entry, are visible to a mutant.
  if (mutate) {
    for (const [file, text] of Object.entries(moduleSnapshot(work))) fixtures[basename(file)] = text
  }
  const substituted = new Map()
  let programs = 0, modules = 0, executions = 0
  await checkModels(chosen, async (source, active) => {
    const evidence = mutate && source.mode === 'Rows' ? {modules: [], replies: []} : undefined
    if (evidence) substituted.set(source, evidence)
    const execute = source.mode !== 'Check'
    const runs = await verify(command, source, {evidence, worker: active, execute})
    programs += source.count
    if (execute) {
      executions += runs
      modules += source.count
    }
  })
  console.log(`Verified ${programs} programs across ${chosen.length} models with ${executions} executions of ${modules} Wasm modules`)
  if (mutate) {
    // An adapter shared by the command suite only seeds mutations after the selected command passes.
    const compile = build || (shared ? snapshotBuilder(shared) : mutationBuilder(command))
    const callbacks = chosen.find(source => source.probe === 'Report')
    const genericResults = chosen.find(source => source.probe === 'Cache')
    if (callbacks) {
      // A report can lose an import even if the checker still enforces the bound.
      const missing = edited(reporting)
      assert.notEqual(missing, original)
      await verify(compile.checker(missing), callbacks, {mutation: 'report', fixtures})
    }
    if (genericResults) {
      // Sharing one view across type arguments can now reject safe code even when propagation retains the error.
      const stale = compile.checker(edited(specialization))()
      const file = sourceLayout(genericResults.path).file
      const probe = genericResults.cases.find(item => item.cacheProbe)
      assert.ok(!probe.expected && probe.runs.every(run => run.calls === 0))
      const answer = stale.check({...fixtures, [file]: probe.text}, file)
      assert.equal(answer.ok, false)
      assert.ok(answer.diagnostic.endsWith('cannot verify :effects []: root -> make -> read -> env.read'), answer.diagnostic)
      console.log('Mutation rejected a safe discarded callback after changing the error type')
    }
    if (substituted.size) {
      const concrete = join(work, 'concrete.wasm')
      compile.command(edited(rows), concrete)
      await checkModels(chosen.filter(source => substituted.has(source)), async (source, active) => {
        const baseline = substituted.get(source)
        const evidence = {modules: [], replies: []}
        await verify(concrete, source, {evidence, worker: active, execute: true})
        assert.deepEqual(evidence.replies, baseline.replies)
        assert.deepEqual(evidence.modules, baseline.modules)
        console.log(`Matched ${baseline.replies.length} checker replies and ${source.count} Wasm modules with row substitution disabled`)
      })
    }
    // Check the same answers with constant shape keys before testing the exact comparisons.
    const collisions = edited(shapeKey)
    const probes = chosen.filter(source => source.mode === 'Collision')
    if (probes.length) {
      const checker = compile.checker(collisions)
      for (const source of probes) await verify(checker, source, {fixtures})
    }
    // Compile identical edits only once but still check and execute a witness for every model.
    const edits = []
    for (const [file, models] of Map.groupBy(chosen, source => source.edit.file)) {
      const content = originals.get(file)
      const groups = Map.groupBy(models, source => edited(source, source.mode === 'Collision' ? collisions : content))
      for (const [mutant, members] of groups) {
        assert.notEqual(mutant, content, 'Unchanged mutation for ' + members.map(source => source.name).join(', '))
        edits.push({file, text: mutant, members})
      }
    }
    const witnesses = await compile.mutants(edits)
    assert.deepEqual(witnesses.map(w => w.name).sort(), chosen.map(source => source.name).sort())
    await verifyWitnesses(work, witnesses)
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}
