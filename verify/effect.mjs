// Checks host access through callbacks, static trait methods and structural derivations.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, isAbsolute, join} from 'node:path'
import {parseArgs} from 'node:util'
import {bootstrapJobs} from '../tests/bootstrap-worker.mjs'
import {buildMutant, runMutants} from './effect-mutant.mjs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {localCompiler} from '../tools/local-compiler.mjs'
import {compilerSession, withToolModules} from '../tools/standalone-session.mjs'
import {compilerArgs, sourceDiagnostic, sourceLayout, workerHeap} from '../tools/standalone.mjs'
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
const originals = new Map([effectFile, 'compiler/demand.dx', 'compiler/body.dx', 'compiler/fold.dx'].map(file => [file, readFileSync(file, 'utf8')]))
const original = originals.get(effectFile)
const fixtures = {}
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'dx effects ')))

// Generate the selected cases once so a mutant cannot change its own inputs.
async function prepareDeliveries(load) {
  const writer = new WebAssembly.Instance(await load('verify/writer.dx')).exports
  const {inputText, readText} = transfer(writer)
  const selection = JSON.parse(readText(writer.models(model ? inputText(model.join('\0')) : null)))
  if (typeof selection === 'string') throw new Error(selection)
  const {models, reporting, shapeKey, specialization, rows} = selection.table
  const chosen = selection.indices.map(i => models[i])
  // A checker refactor can leave a mutation stale even when all programs still pass.
  const staleSites = []
  function checkSite(name, {file, before}) {
    const count = originals.get(file).split(before).length - 1
    if (count !== 1) staleSites.push(name + ' in ' + file + ' matched ' + count + ' sites for ' + before)
  }
  for (const source of models) checkSite(source.name, source.edit)
  checkSite('reporting', reporting)
  checkSite('shape key', shapeKey)
  checkSite('genericResults', specialization)
  checkSite('row substitution', rows)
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
  return {chosen, reporting, shapeKey, specialization, rows}
}

async function withSession(command, file, worker, run) {
  const layout = sourceLayout(file)
  if (worker.session) assert.deepEqual(await worker.session.request('entry ' + layout.file), {ok: true}, file)
  else worker.session = compilerSession(compilerArgs(command, layout, 'session', worker.batch))
  return run(async ({program, queries}) => {
    const line = 'inspect-source ' + JSON.stringify(program) + '\t' + queries.map(query => query.line).join('\t')
    const replies = (await worker.session.exchange(line)).split('\t')
    if (worker.firstReply) {
      worker.firstReply()
      worker.firstReply = null
    }
    if (replies.length !== queries.length) throw new Error('Expected one reply per inspection for ' + file + '\n' + replies[0])
    for (const [i, raw] of replies.entries()) {
      const query = queries[i]
      query.evidence?.replies.push(raw)
      const reply = JSON.parse(raw)
      if (reply.diagnostic) reply.diagnostic = sourceDiagnostic(reply.diagnostic, layout)
      query.reply = reply
    }
  })
}

// A producer can call the same import while constructing and invoking its result.
// The callback's permission list applies after construction.
function deniedCall({setup, denied = ['read'], text}) {
  return name => {
    if (setup !== undefined) {
      assert.equal(name, setup, text)
      setup = undefined
      return false
    }
    return denied.includes(name)
  }
}

// Execute unbounded programs so rejected cases also have a runtime oracle.
function executeProgram(reply, sample, runtime) {
  const {text, sameAsPrevious, calls, result, runs = [{calls, result}]} = sample
  assert.equal(reply.ok, true, text + '\n' + reply.diagnostic)
  let reads = 0, ticks = 0
  const bytes = Buffer.from(reply.wasm, 'base64')
  if (sameAsPrevious) assert.ok(bytes.equals(runtime.previous), 'Equivalent programs emitted different Wasm bytes\n' + text)
  runtime.previous = bytes
  runtime.evidence?.modules.push(bytes)
  const module = new WebAssembly.Module(bytes)
  let inputs, steps, events
  const instance = new WebAssembly.Instance(module, {env: {read(value, item) {
    events?.push('read')
    reads++
    if (steps) {
      steps.push([value, item])
      return value + item + 1
    }
    inputs?.push(value)
    return 7
  }, tick() {
    events?.push('tick')
    ticks++
    return 11
  }}})
  assert.ok(runs.length > 0, text)
  for (const run of runs) {
    reads = ticks = 0
    events = sample.setup === undefined && run.forbidden === undefined ? undefined : []
    inputs = run.readInputs ? [] : undefined
    steps = run.steps ? [] : undefined
    const value = run.exchange ? instance.exports.invoke(instance.exports.offer()) : instance.exports.root(run.input)
    assert.equal(value, run.result, text)
    assert.equal(reads, run.calls, text)
    if (inputs) assert.deepEqual(inputs, run.readInputs, text)
    if (steps) assert.deepEqual(steps, run.steps, text)
    assert.equal(ticks, run.ticks ?? 0, text)
    if (events) assert.equal(events.some(deniedCall(sample)), run.forbidden, text)
    runtime.executions++
  }
  runtime.modules++
}

async function verify(command, source, {mutation, evidence, worker, execute} = {}) {
  const {path: file, count} = source
  const runtime = execute && {modules: 0, executions: 0, evidence}
  let accepted = 0, denied = 0
  // Baseline and row comparisons use the command, while individual mutations get fresh in-memory sessions.
  const layout = typeof command === 'function' && sourceLayout(file)
  const checker = layout && command()
  if (checker) return run()
  return withSession(command, file, worker, run)

  async function run(send) {
    for (const sample of source.cases) {
      // Reject a mistaken selection before compiling a module that could loop indefinitely.
      if (execute !== undefined) assert.equal(execute, sample.runs !== undefined || sample.calls !== undefined, source.name)
      const {text, expected, path, unresolved, report = null, reports, unbounded, helperType, queries, replay, slot = 'f', input = 0, denied: forbidden = ['read'], bound, via: route} = sample
      // Send one revision for adjacent inspections and compare each original reply in order.
      const groups = [], predictions = []
      let current, root, module, check
      function select(program) {
        assert.equal(typeof program, 'string')
        if (checker) current = checker.snapshot({...fixtures, [layout.file]: program})
        else if (current?.program !== program) current = {program, queries: []}
      }
      function request(line, evidence) {
        const query = {line, evidence}
        if (!current.queries.length) groups.push(current)
        current.queries.push(query)
        return query
      }
      function typeAt(position, type, evidence) {
        const query = checker ? {reply: current.typeAt(layout.file, ...position.split(' ', 2).map(Number))} : request('type ' + position, evidence)
        predictions.push([query, {ok: true, type}])
      }
      function effectsFor(name) {
        return checker ? {reply: current.effects(layout.file, name)} : request('effects ' + name)
      }
      if ((path !== undefined || report !== null) && mutation !== 'bound') {
        select(unbounded ?? text.replace(' :effects []', ''))
        root = effectsFor('root')
        if (helperType) typeAt('3 5', helperType)
        if (reports) {
          for (const [name, effects] of Object.entries(reports)) predictions.push([effectsFor(name), {ok: true, effects}])
        }
      }
      if (queries && !mutation) {
        select(replay)
        for (const [position, type] of queries) typeAt(position, type, evidence)
      }
      if (runtime) {
        select(replay ?? text.replace(' :effects []', ''))
        module = request('module')
      }
      if (!checker) {
        select(text)
        check = request('check', evidence)
        // Submit this case's revisions in order before waiting for the first reply.
        await Promise.all(groups.map(send))
      }
      if (root) {
        const answer = root.reply
        const finding = unresolved ? 'unresolved "indirect call"' : 'import/fn "env" "read"'
        const effects = path
          ? `(effects\n  (${finding} (path ${path.map(name => JSON.stringify(name)).join(' ')})))`
          : '(effects)'
        if (mutation === 'report' && path) {
          assert.deepEqual(answer, {ok: true, effects: '(effects)'}, text)
          console.log('Mutation hid a reachable import from the report:\n' + text)
          return
        }
        assert.deepEqual(answer, {ok: true, effects: report ?? effects}, text)
      }
      for (const [query, prediction] of predictions) assert.deepEqual(query.reply, prediction, text)
      if (runtime) executeProgram(module.reply, sample, runtime)
      const files = checker && {...fixtures, [layout.file]: text}
      const {ok, diagnostic: message} = checker ? checker.check(files, layout.file) : check.reply
      const diagnostic = checker && message ? sourceDiagnostic(message, layout) : message
      if (ok) {
        if (mutation === 'bound' && expected) {
          // Emit the witness in an independent instance of the same mutated compiler.
          const {bytes, error} = command().compile(files, layout.file)
          assert.equal(error, undefined, text + '\n' + error)
          // Stop at the first disallowed host call, even if the program would recurse forever.
          const reached = new Error('Reached a disallowed import')
          const violates = deniedCall(sample)
          const module = new WebAssembly.Module(bytes)
          const env = Object.fromEntries(WebAssembly.Module.imports(module).map(({name}) =>
            [name, () => {
              if (violates(name)) throw reached
              return 0
            }]))
          const instance = new WebAssembly.Instance(module, {env})
          assert.throws(() => instance.exports.root(input), error => error === reached,
            `${source.name} expected root(${input}) to reach one of ${forbidden.join(', ')}\n${text}`)
          console.log('Mutation accepted and executed a reachable import:\n' + text)
          return
        }
        accepted++
      } else {
        const field = source.rule === 'Field' || (source.rule === 'Nullable' && slot === 'run')
        if (sample.diagnostics !== undefined) {
          const body = diagnostic.startsWith(file) && diagnostic.slice(file.length).match(/^:\d+:\d+: (.+)$/s)?.[1]
          assert.ok(sample.diagnostics.includes(body), text + '\n' + diagnostic)
        } else if (source.rule === 'Storage') {
          const [name] = forbidden
          const prefix = `${slot} exceeds its permitted effects: cannot verify :effects [${bound[0]}]: root -> `
          assert.ok(diagnostic.endsWith(prefix + `store/${name} -> env.${name}`), text + '\n' + diagnostic)
        } else if (field || ['Alias', 'Payload', 'Argument', 'Nullable'].includes(source.rule)) {
          const reason = bound.length ? 'exceeds its permitted effects' : 'must be host-independent'
          const label = source.rule === 'Alias' ? "callback argument 'alias'"
            : source.rule === 'Payload' ? `callback payload 'Run[${slot}]'`
            : field ? "callback field 'run'" : "callback argument 'f'"
          const prefix = `${label} ${reason}: cannot verify :effects [${bound.join(' ')}]: root -> `
          assert.ok(forbidden.some(name => diagnostic.endsWith(prefix + name + ' -> env.' + name)), text + '\n' + diagnostic)
        } else if (path) {
          const reason = unresolved ? 'indirect call' : 'env.read'
          assert.ok(diagnostic.endsWith('cannot verify :effects []: ' + [...path, reason].join(' -> ')),
            text + '\n' + diagnostic)
        } else if (source.rule === 'Sequence') {
          const via = slot === 'invoke' || slot === 'relay' ? `${slot} -> ` : ''
          assert.ok(diagnostic.endsWith(`cannot verify :effects [tick]: root -> ${via}read -> env.read`), text + '\n' + diagnostic)
        } else if (source.rule === 'Direct') {
          assert.ok(diagnostic.endsWith("cannot verify :effects [tick]: root -> read -> env.read"), text + "\n" + diagnostic)
        } else if (bound) {
          const via = route ?? 'helper -> '
          const prefix = `cannot verify :effects [${bound.join(' ')}]: root -> ${via}`
          assert.ok(forbidden.some(name => diagnostic.endsWith(prefix + name + ' -> env.' + name)),
            text + '\n' + diagnostic)
        } else {
          assert.match(diagnostic, /cannot verify :effects \[\]: root -> .* -> read -> env\.read/, text + '\n' + diagnostic)
        }
        denied++
      }
      assert.equal(ok, !expected, text + '\n' + (diagnostic ?? 'unexpected acceptance'))
    }
    assert.ok(!mutation, `${source.name} ${mutation} mutation escaped detection`)
    assert.equal(accepted + denied, count)
    console.log(`Host effect model (${source.name}) agreed on ${accepted} accepted and ${denied} rejected programs`)
    if (runtime) {
      assert.equal(runtime.modules, count)
      console.log(`Matched results and host calls in ${count} Wasm modules over ${runtime.executions} executions (${source.name})`)
      return runtime.executions
    }
  }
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
    try {
      while (queue.length) {
        await run(queue.pop(), active)
      }
    } catch (error) {
      queue.length = 0
      throw error
    } finally {
      // A failure before the first reply must also release the waiting workers.
      active.firstReply?.()
      await active.session?.finish()
    }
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
  function isolated(module) {
    assert.deepEqual(WebAssembly.Module.imports(module), [])
    return () => host.withAdapter(module)
  }
  return {
    checker(text) {
      return isolated(buildMutant(baseline, {file: effectFile, text}))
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
      return runMutants(baseline, {seed, standard, sources}, edits, limit, async (module, members) => {
        const create = isolated(module)
        for (const source of members) await verify(create, source, {mutation: 'bound'})
      })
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
  if (!command) throw new Error('Run node tools/seed.mjs or pass --compiler FILE.wasm')
  if (!statSync(command, {throwIfNoEntry: false})?.isFile()) throw new Error('Expected a compiler file at ' + command)
  const {chosen, reporting, shapeKey, specialization, rows} = await withToolModules(command, workerHeap, prepareDeliveries)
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
      const missing = original.replace(reporting.before, reporting.after)
      assert.notEqual(missing, original)
      await verify(compile.checker(missing), callbacks, {mutation: 'report'})
    }
    if (genericResults) {
      // Sharing one view across type arguments can now reject safe code even when propagation retains the error.
      const stale = compile.checker(original.replace(specialization.before, specialization.after))()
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
      compile.command(original.replace(rows.before, rows.after), concrete)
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
    const collisions = original.replace(shapeKey.before, shapeKey.after)
    const probes = chosen.filter(source => source.mode === 'Collision')
    if (probes.length) {
      const checker = compile.checker(collisions)
      for (const source of probes) await verify(checker, source)
    }
    // Compile identical edits only once but still check and execute a witness for every model.
    const edits = []
    for (const [file, models] of Map.groupBy(chosen, source => source.edit.file)) {
      const content = originals.get(file)
      const groups = Map.groupBy(models, ({mode, edit}) =>
        (mode === 'Collision' ? collisions : content).replace(edit.before, edit.after))
      for (const [mutant, members] of groups) {
        assert.notEqual(mutant, content, 'Unchanged mutation for ' + members.map(source => source.name).join(', '))
        edits.push({file, text: mutant, members})
      }
    }
    await compile.mutants(edits)
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}
