// Compare generated effect predictions with compiler replies and executed Wasm.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {promisify} from 'node:util'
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

const replay = promisify(execFile)

// Replay the unbounded program even when the bounded check rejects it.
function record(reply, sample, runtime) {
  const {text, sameAsPrevious, calls, result, setup, denied, runs = [{calls, result}]} = sample
  assert.equal(reply.ok, true, text + '\n' + reply.diagnostic)
  runtime.evidence?.modules.push(Buffer.from(reply.wasm, 'base64'))
  runtime.rows.push(JSON.stringify({wasm: reply.wasm, sameAsPrevious, setup, denied, runs}))
  runtime.executions += runs.length
}

/** Checks one generated model and returns its execution count or the first bound mutation witness. */
export async function verify(command, source, {mutation, evidence, worker, execute, fixtures} = {}) {
  const {path: file, count} = source
  const runtime = execute && {rows: [], executions: 0, evidence}
  let accepted = 0, denied = 0
  // Baseline and row comparisons use the command, while individual mutations get fresh in-memory sessions.
  const layout = typeof command === 'function' && sourceLayout(file)
  const checker = layout && command()
  if (checker) return run()
  return withSession(command, file, worker, run)

  function* inspections(send) {
    const pending = []
    for (const sample of source.cases) {
      // Reject a mistaken selection before compiling a module that could loop indefinitely.
      if (execute !== undefined) assert.equal(execute, sample.runs !== undefined || sample.calls !== undefined, source.name)
      const {text, report = null, reports, unbounded, helperType, queries, replay} = sample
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
      if (report !== null && mutation !== 'bound') {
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
      }
      // Capture early failures even if another case is being checked or stops the run.
      const ready = send && Promise.all(groups.map(send)).then(() => null, error => ({error}))
      pending.push({sample, root, module, check, predictions, ready})
      // Overlap compilation with host checks while retaining at most four cases.
      // A mutant must stop at its first witness without preparing the next case.
      if (!send || pending.length === 4) yield pending.shift()
    }
    yield* pending
  }

  async function run(send) {
    for (const {sample, root, module, check, predictions, ready} of inspections(send)) {
      const {text, expected, report, input = 0, denied: forbidden = ['read']} = sample
      const failed = ready && await ready
      if (failed) throw failed.error
      if (root) {
        const answer = root.reply
        if (mutation === 'report' && report !== '(effects)') {
          assert.deepEqual(answer, {ok: true, effects: '(effects)'}, text)
          console.log('Mutation hid a reachable import from the report:\n' + text)
          return
        }
        assert.deepEqual(answer, {ok: true, effects: report}, text)
      }
      for (const [query, prediction] of predictions) assert.deepEqual(query.reply, prediction, text)
      if (runtime) record(module.reply, sample, runtime)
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
        const body = diagnostic.startsWith(file) && diagnostic.slice(file.length).match(/^:\d+:\d+: (.+)$/s)?.[1]
        assert.ok(Array.isArray(sample.diagnostics) && sample.diagnostics.includes(body), text + '\n' + diagnostic)
        denied++
      }
      assert.equal(ok, !expected, text + '\n' + (diagnostic ?? 'unexpected acceptance'))
    }
    assert.ok(!mutation, `${source.name} ${mutation} mutation escaped detection`)
    assert.equal(accepted + denied, count)
    console.log(`Host effect model (${source.name}) agreed on ${accepted} accepted and ${denied} rejected programs`)
    if (runtime) {
      assert.equal(runtime.rows.length, count)
      const input = file + '.jsonl'
      writeFileSync(input, runtime.rows.join('\n') + '\n', {flag: 'wx'})
      try {
        await replay('verify/effect-replay.sh', ['run', dirname(file), input, String(count), String(runtime.executions)])
      } catch (error) {
        // Recover the failing source before the worker removes its private script.
        const line = error.stderr?.match(/failed directive on .*\.wast:(\d+)/)?.[1]
        if (line) {
          const lines = readFileSync(input + '.wast', 'utf8').split('\n', Number(line))
          const index = lines.findLast(s => s.startsWith(';; case '))?.slice(8)
          if (index !== undefined) {
            throw new Error(source.name + ' case ' + index + '\n' + source.cases[index].text + '\n' + lines.at(-1), {cause: error})
          }
        }
        throw error
      }
      console.log(`Matched results and host calls in ${count} Wasm modules over ${runtime.executions} executions (${source.name})`)
      return runtime.executions
    }
  }
}
