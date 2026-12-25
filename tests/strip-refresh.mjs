import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-refresh-'))
const repo = path.join(tmp, 'local')
const remote = path.join(tmp, 'remote.git')
const other = path.join(tmp, 'other')
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
const realInterval = globalThis.setInterval
let tick
let interval
const actions = new Map()
const events = new Map()
let sessionListener
const emitted = []
const scope = { sessionId: 'refresh-test' }

function register() {
  globalThis.setInterval = (fn, ms) => {
    tick = fn
    interval = ms
    return 1
  }
  apply({ inject(deps, fn) { fn({ on(id, fn) { if (id === 'session/event') sessionListener = fn }, dshGo: {
    panel(id, config) { actions.set(id, config.actions) },
    on() {},
    strip(id, fn) { fn(scope, value => emitted.push(value.text), { locale: 'zh-CN' }) },
    // Some host adapters strip payload.type: registration ID must remain sufficient.
    onEvent(id, fn) { events.set(id, event => { const { type, ...payload } = event; return fn(payload) }) },
  } }) } })
}

try {
  git(tmp, 'init', '--bare', '-b', 'main', remote)
  git(tmp, 'init', '-b', 'main', repo)
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'sample.txt'), 'base\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'base')
  git(repo, 'remote', 'add', 'origin', remote)
  git(repo, 'push', '-u', 'origin', 'main')
  ui(scope).manualRepo = repo
  register()
  assert.equal(interval, 180_000)
  assert(events.has('agent.toolDone') && events.has('turn.completed'))

  // CLI push + the real DSH result payload: call ID is inside message.source.
  fs.writeFileSync(path.join(repo, 'sample.txt'), 'AI change\n')
  git(repo, 'commit', '-am', 'AI change')
  tick()
  assert.match(emitted.at(-1), /∧1/)
  const beforePush = emitted.length
  events.get('agent.toolDone')({ scope, toolName: 'read' })
  assert.equal(emitted.length, beforePush, 'unrelated tools must not read Git state')
  events.get('agent.toolDone')({ scope: { sessionId: 'another-session' }, toolName: 'bash' })
  assert.equal(emitted.length, beforePush, 'events must stay session-local')
  git(repo, 'push')
  sessionListener({ id: scope.sessionId }, { type: 'tool/call', data: { callId: 'shell-push', name: 'bash' } })
  sessionListener({ id: scope.sessionId }, { type: 'tool/result', data: { message: { source: { callId: 'shell-push' }, content: [{ type: 'text', text: 'ok' }] } } })
  assert(emitted.length > beforePush)
  assert.equal(emitted.at(-1), 'main · ✱0  ∧0  ∨0  ！0')
  const afterPush = emitted.length
  // The bridge may deliver a second completion asynchronously; do not duplicate it.
  events.get('agent.toolDone')({ scope: { ...scope, callId: 'shell-push' }, toolName: 'bash' })
  events.get('agent.toolDone')({ scope, toolName: 'unknown' })
  assert.equal(emitted.length, afterPush)

  // CLI pull + turn completion, including tools not named bash/shell.
  git(tmp, 'clone', remote, other)
  git(other, 'config', 'user.name', 'Test')
  git(other, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(other, 'sample.txt'), 'remote change\n')
  git(other, 'commit', '-am', 'remote change')
  git(other, 'push')
  git(repo, 'fetch')
  tick()
  assert.match(emitted.at(-1), /∨1/)
  git(repo, 'pull', '--no-rebase')
  events.get('turn.completed')({ scope, reason: 'completed' })
  assert.equal(emitted.at(-1), 'main · ✱0  ∧0  ∨0  ！0')

  // Plugin action completion refreshes the strip as well as the panel.
  fs.writeFileSync(path.join(repo, 'sample.txt'), 'panel change\n')
  const beforeStage = emitted.length
  actions.get('changes')['file.stage'](scope, { locale: 'zh-CN', value: { path: 'sample.txt' } })
  assert(emitted.length > beforeStage)
  assert.match(emitted.at(-1), /✱1/)
  const beforeCommit = emitted.length
  actions.get('changes')['commit.do'](scope, { locale: 'zh-CN', value: { msg: 'panel commit' } })
  assert(emitted.length > beforeCommit)
  assert.match(emitted.at(-1), /✱0.*∧1/)
  const beforeDeferred = emitted.length
  const pending = actions.get('changes')['git.push'](scope, { locale: 'zh-CN' })
  assert(pending.pending)
  await pending.result()
  assert(emitted.length > beforeDeferred)
  assert.equal(emitted.at(-1), 'main · ✱0  ∧0  ∨0  ！0')

  // Older hosts without the lifecycle hook still load and keep polling.
  globalThis.setInterval = () => 1
  assert.doesNotThrow(() => apply({ inject(deps, fn) { fn({ dshGo: {
    panel() {}, on() {}, strip() {},
  } }) } }))
  console.log('PASS: AI shell/turn events, CLI push/pull, panel direct/deferred actions, session isolation, legacy polling')
} finally {
  globalThis.setInterval = realInterval
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-refresh-'))
  fs.rmSync(target, { recursive: true, force: true })
}
