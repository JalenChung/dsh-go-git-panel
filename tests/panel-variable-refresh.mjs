import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { store, ui } from '../lib/state.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-panel-refresh-'))
const repo = path.join(tmp, 'repo')
const scope = { sessionId: 'panel-variable-refresh' }
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
const realInterval = globalThis.setInterval
const originalRepoPath = store.repoPath
const actions = new Map()
const panels = new Map()
const events = new Map()
let sessionListener
let stripFn

try {
  git(tmp, 'init', '-b', 'main', repo)
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'sample.txt'), 'base\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'base')
  ui(scope).manualRepo = repo
  store.repoPath = repo

  globalThis.setInterval = () => 1
  apply({ inject(deps, fn) { fn({ on(id, listener) { if (id === 'session/event') sessionListener = listener }, dshGo: {
    panel(id, config) { actions.set(id, config.actions); panels.set(id, config) },
    on() {},
    onEvent(id, listener) { events.set(id, listener) },
    strip(id, fn) { stripFn = fn },
  } }) } })

  const globalHome = []
  const sessionHome = []
  const sessionHomeAgain = []
  const strips = []
  const stopGlobal = panels.get('home').data({}, (data) => globalHome.push(data), { locale: 'zh-CN' })
  const stopSession = panels.get('home').data(scope, (data) => sessionHome.push(data), { locale: 'zh-CN' })
  const stopSessionAgain = panels.get('home').data(scope, (data) => sessionHomeAgain.push(data), { locale: 'zh-CN' })
  const stopStrip = stripFn(scope, (value) => strips.push(value.text), { locale: 'zh-CN' })
  assert.equal(globalHome.at(-1).changeSummary, '✱0  ∧0  ∨0  ！0')
  assert.equal(sessionHome.at(-1).changeSummary, '✱0  ∧0  ∨0  ！0')
  assert.equal(sessionHomeAgain.at(-1).changeSummary, '✱0  ∧0  ∨0  ！0')
  assert.match(strips.at(-1), /✱0/)

  fs.appendFileSync(path.join(repo, 'sample.txt'), 'changed\n')
  sessionListener({ id: scope.sessionId }, { type: 'tool/call', data: { callId: 'shell-change', name: 'bash' } })
  sessionListener({ id: scope.sessionId }, { type: 'tool/result', data: { message: { source: { callId: 'shell-change' }, content: [] } } })
  assert.equal(globalHome.at(-1).changeSummary, '✱1  ∧0  ∨0  ！0')
  assert.equal(sessionHome.at(-1).changeSummary, '✱1  ∧0  ∨0  ！0')
  assert.equal(sessionHomeAgain.at(-1).changeSummary, '✱1  ∧0  ∨0  ！0')
  assert.match(strips.at(-1), /✱1/)

  // Edit-style tools are not shell completions. Wait for the turn event.
  git(repo, 'commit', '-am', 'commit change')
  const countsBeforeEdit = [globalHome.length, sessionHome.length, sessionHomeAgain.length, strips.length]
  sessionListener({ id: scope.sessionId }, { type: 'tool/call', data: { callId: 'edit-change', name: 'apply_patch' } })
  sessionListener({ id: scope.sessionId }, { type: 'tool/result', data: { message: { source: { callId: 'edit-change' }, content: [] } } })
  assert.deepEqual([globalHome.length, sessionHome.length, sessionHomeAgain.length, strips.length], countsBeforeEdit)
  events.get('turn.completed')({ scope, reason: 'completed' })
  assert.equal(globalHome.at(-1).changeSummary, '✱0  ∧0  ∨0  ！0')
  assert.equal(sessionHome.at(-1).changeSummary, '✱0  ∧0  ∨0  ！0')
  assert.equal(sessionHomeAgain.at(-1).changeSummary, '✱0  ∧0  ∨0  ！0')
  assert.match(strips.at(-1), /✱0/)

  stopGlobal()
  stopSession()
  stopSessionAgain()
  stopStrip()
  console.log('PASS: shell completion and turn completion refresh global/session panels, every live emitter, and the status strip together')
} finally {
  store.repoPath = originalRepoPath
  globalThis.setInterval = realInterval
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-panel-refresh-'))
  fs.rmSync(target, { recursive: true, force: true })
}
