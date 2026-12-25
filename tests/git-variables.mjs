import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import * as g from '../lib/git.js'
import { buildChangesData, buildHomeData } from '../lib/data.js'
import { setLocale } from '../lib/i18n.js'
import { ui } from '../lib/state.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-variables-'))
const repo = path.join(tmp, 'local')
const remote = path.join(tmp, 'remote.git')
const conflictRepo = path.join(tmp, 'conflict')
const trackedRepo = path.join(tmp, 'tracked')
const trackedRemote = path.join(tmp, 'tracked-remote.git')
const scope = { sessionId: 'git-variables-test' }
const conflictScope = { sessionId: 'git-variables-conflict' }
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
const realInterval = globalThis.setInterval
const emitted = []
let stripTick

function initWorkingRepo(dir) {
  git(tmp, 'init', '-b', 'main', dir)
  git(dir, 'config', 'user.name', 'Test')
  git(dir, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(dir, 'sample.txt'), 'base\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-m', 'base')
}

function snapshot(targetScope = scope, targetRepo = repo) {
  const info = g.repoInfo(targetRepo)
  const st = g.statusLists(targetRepo)
  const variables = g.gitVariables(targetRepo, info, st)
  const changes = buildChangesData(targetScope)
  const home = buildHomeData(targetScope)
  stripTick()
  return { info, st, variables, changes, home, strip: emitted.at(-1) }
}

try {
  setLocale('zh-CN')
  git(tmp, 'init', '--bare', '-b', 'main', remote)
  initWorkingRepo(repo)
  git(repo, 'remote', 'add', 'origin', remote)
  git(repo, 'push', '-u', 'origin', 'main')
  const remoteMainBase = git(repo, 'rev-parse', 'HEAD').toString().trim()
  ui(scope).manualRepo = repo

  globalThis.setInterval = (fn) => { stripTick = fn; return 1 }
  apply({ inject(deps, fn) { fn({ on() {}, dshGo: {
    panel() {}, on() {}, onEvent() {},
    strip(id, stripFn) { stripFn(scope, (value) => emitted.push(value.text), { locale: 'zh-CN' }) },
  } }) } })

  let s = snapshot()
  assert.deepEqual(s.variables, { changed: 0, ahead: 0, behind: 0, conflicts: 0 })
  assert.equal(s.changes.quickText, '✱0  ！0')
  assert.equal(s.home.changeSummary, '✱0  ！0')
  assert.deepEqual(s.changes.quickSpans.filter((span) => /^\d+$/.test(span.text)).map((span) => Number(span.text)), [0, 0])
  assert(!s.changes.quickSpans.some((span) => span.text === '∧' || span.text === '∨'))
  assert.match(s.changes.syncText, /与远程同步/)
  assert.match(s.strip, /^main · ✱0  ！0$/)

  // Untracked and newly staged files are pending changes too.
  fs.writeFileSync(path.join(repo, 'added.txt'), 'added\n')
  s = snapshot()
  assert.equal(s.variables.changed, 1)
  assert.match(s.changes.quickText, /✱1/)
  assert.match(s.strip, /✱1/)
  assert.equal(s.home.changeTone, 'warn')

  git(repo, 'add', 'added.txt')
  fs.appendFileSync(path.join(repo, 'added.txt'), 'unstaged too\n')
  s = snapshot()
  assert.equal(s.variables.changed, 1, 'staged and unstaged changes to one path count once')

  git(repo, 'add', 'added.txt')
  git(repo, 'commit', '-m', 'add file')
  s = snapshot()
  assert.deepEqual(s.variables, { changed: 0, ahead: 1, behind: 0, conflicts: 0 })
  assert.equal(s.changes.quickText, '✱0  ∧1  ∨0  ！0')
  assert.match(s.strip, /✱0  ∧1  ∨0  ！0/)

  // A configured but missing upstream has no Incoming/Outgoing counts.
  git(repo, 'config', 'branch.main.merge', 'refs/heads/missing')
  s = snapshot()
  assert.equal(s.info.upstream, '')
  assert.equal(s.info.configuredUpstream, 'origin/missing')
  assert.equal(s.info.upstreamMissing, true)
  assert.equal(s.info.comparisonRef, undefined)
  assert.deepEqual(s.variables, { changed: 0, ahead: null, behind: null, conflicts: 0 })
  assert.equal(s.changes.quickText, '✱0  ！0')
  assert.match(s.changes.syncText, /上游分支缺失/)
  assert.equal(g.pullTarget(repo, s.info), null)
  git(repo, 'config', 'branch.main.merge', 'refs/heads/main')

  // No upstream means publish the branch, not compare it with origin/main.
  git(repo, 'checkout', '-b', 'feature')
  fs.writeFileSync(path.join(repo, 'feature.txt'), 'feature\n')
  git(repo, 'add', 'feature.txt')
  git(repo, 'commit', '-m', 'feature work')
  s = snapshot()
  assert.equal(s.info.upstream, '')
  assert.equal(s.info.comparisonRef, undefined)
  assert.deepEqual(s.variables, { changed: 0, ahead: null, behind: null, conflicts: 0 })
  assert.match(s.changes.syncText, /没有上游分支.*发布当前分支/)
  assert.equal(s.changes.quickText, '✱0  ！0')
  assert.equal(s.strip, 'feature · ✱0  ！0')
  assert.equal(g.pullTarget(repo, s.info), null)

  // Even when origin/main moves, a branch without upstream has no counts.
  const baseTree = git(repo, 'rev-parse', `${remoteMainBase}^{tree}`).toString().trim()
  const remoteMainNext = git(repo, 'commit-tree', baseTree, '-p', remoteMainBase, '-m', 'remote main update').toString().trim()
  git(repo, 'update-ref', 'refs/remotes/origin/main', remoteMainNext)
  s = snapshot()
  assert.deepEqual(s.variables, { changed: 0, ahead: null, behind: null, conflicts: 0 })
  assert.equal(s.changes.quickText, '✱0  ！0')

  // With a valid upstream, both directions are numeric and local-only.
  git(repo, 'push', '-u', 'origin', 'feature')
  fs.writeFileSync(path.join(repo, 'feature.txt'), 'local work\n')
  git(repo, 'add', 'feature.txt')
  git(repo, 'commit', '-m', 'local feature work')
  s = snapshot()
  assert.equal(s.info.comparisonRef, 'origin/feature')
  assert.deepEqual(s.variables, { changed: 0, ahead: 1, behind: 0, conflicts: 0 })

  const head = git(repo, 'rev-parse', 'HEAD').toString().trim()
  const tree = git(repo, 'rev-parse', 'HEAD^{tree}').toString().trim()
  const remoteCommit = git(repo, 'commit-tree', tree, '-p', head, '-m', 'remote work').toString().trim()
  git(repo, 'update-ref', 'refs/remotes/origin/feature', remoteCommit)
  s = snapshot()
  assert.deepEqual(s.variables, { changed: 0, ahead: 0, behind: 1, conflicts: 0 })
  assert.equal(s.changes.quickText, '✱0  ∧0  ∨1  ！0')
  assert.match(s.strip, /✱0  ∧0  ∨1  ！0/)

  // Removing upstream removes both counts even though origin/feature exists.
  git(repo, 'branch', '--unset-upstream')
  s = snapshot()
  assert.equal(s.info.upstream, '')
  assert.equal(s.info.comparisonRef, undefined)
  assert.deepEqual(s.variables, { changed: 0, ahead: null, behind: null, conflicts: 0 })
  assert.equal(s.changes.quickText, '✱0  ！0')

  // Modifying an existing tracked file changes only the pending-change count;
  // committing it returns that count to zero and increases commits pending push.
  git(tmp, 'init', '--bare', '-b', 'main', trackedRemote)
  initWorkingRepo(trackedRepo)
  git(trackedRepo, 'remote', 'add', 'origin', trackedRemote)
  git(trackedRepo, 'push', '-u', 'origin', 'main')
  const trackedScope = { sessionId: 'git-variables-tracked' }
  ui(trackedScope).manualRepo = trackedRepo
  fs.appendFileSync(path.join(trackedRepo, 'sample.txt'), 'tracked change\n')
  assert.equal(buildChangesData(trackedScope).quickText, '✱1  ！0')
  assert.equal(buildHomeData(trackedScope).changeSummary, '✱1  ！0')
  git(trackedRepo, 'commit', '-am', 'tracked change')
  assert.equal(buildChangesData(trackedScope).quickText, '✱0  ∧1  ∨0  ！0')
  assert.equal(buildHomeData(trackedScope).changeSummary, '✱0  ∧1  ∨0  ！0')

  // Conflicts are a separate variable, while other pending files still count.
  initWorkingRepo(conflictRepo)
  git(conflictRepo, 'checkout', '-b', 'other')
  fs.writeFileSync(path.join(conflictRepo, 'sample.txt'), 'other\n')
  git(conflictRepo, 'commit', '-am', 'other')
  git(conflictRepo, 'checkout', 'main')
  fs.writeFileSync(path.join(conflictRepo, 'sample.txt'), 'main\n')
  git(conflictRepo, 'commit', '-am', 'main')
  assert.throws(() => git(conflictRepo, 'merge', 'other'))
  ui(conflictScope).manualRepo = conflictRepo
  const conflictEmitted = []
  apply({ inject(deps, fn) { fn({ on() {}, dshGo: {
    panel() {}, on() {}, onEvent() {},
    strip(id, stripFn) { stripFn(conflictScope, (value) => conflictEmitted.push(value.text), { locale: 'zh-CN' }) },
  } }) } })
  const conflictInfo = g.repoInfo(conflictRepo)
  const conflictStatus = g.statusLists(conflictRepo)
  assert.deepEqual(g.gitVariables(conflictRepo, conflictInfo, conflictStatus), { changed: 1, ahead: null, behind: null, conflicts: 1 })
  assert.equal(buildChangesData(conflictScope).quickText, '✱1  ！1')
  assert.match(conflictEmitted.at(-1), /！1/)
  fs.writeFileSync(path.join(conflictRepo, 'extra.txt'), 'extra\n')
  assert.equal(buildChangesData(conflictScope).quickText, '✱2  ！1')
  assert.equal(g.changeCount({
    staged: [{ path: 'a', code: 'A' }, { path: 'b', code: 'M' }],
    unstaged: [{ path: 'b', code: 'M' }],
    untracked: [{ path: 'c', code: '?' }],
    conflicts: [{ path: 'conflict', code: 'U' }],
  }), 4)
  const unavailable = g.gitVariables('', { ok: false }, { ok: false, staged: [], unstaged: [], untracked: [], conflicts: [] })
  assert.deepEqual(unavailable, { changed: null, ahead: null, behind: null, conflicts: null, ok: false })
  assert.equal(g.formatGitVariables(unavailable), '✱—  ！—')

  console.log('PASS: four Git variables cover pending files, VS Code upstream-based ahead/behind, publish-without-upstream, conflicts, and consistent strip/panel output')
} finally {
  globalThis.setInterval = realInterval
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-variables-'))
  fs.rmSync(target, { recursive: true, force: true })
}
