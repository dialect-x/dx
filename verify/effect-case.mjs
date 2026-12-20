// Compare generated effect predictions with compiler replies and executed Wasm.
import assert from 'node:assert/strict'
import {compilerSession} from '../tools/standalone-session.mjs'
import {compilerArgs, sourceDiagnostic, sourceLayout} from '../tools/standalone.mjs'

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

/** Checks one generated model and returns its execution count or the first bound mutation witness. */
export async function verify(command, source, {mutation, evidence, worker, execute, fixtures} = {}) {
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
          return text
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
