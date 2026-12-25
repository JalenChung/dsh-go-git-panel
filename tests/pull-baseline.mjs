import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import * as g from '../lib/git.js'
import { buildChangesData } from '../lib/data.js'
import { setLocale } from '../lib/i18n.js'
import { ui } from '../lib/state.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-pull-baseline-'))
const repo = path.join(tmp, 'repo')
const remote = path.join(tmp, 'remote.git')
const scope = { sessionId: 'pull-baseline-test' }
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
const realInterval = globalThis.setInterval
const actions = new Map()

try {
  setLocale('zh-CN')
  git(tmp, 'init', '--bare', '-b', 'main', remote)
  git(tmp, 'init', '-b', 'main', repo)
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'sample.txt'), 'base\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'base')
  const base = git(repo, 'rev-parse', 'HEAD').toString().trim()
  fs.writeFileSync(path.join(repo, 'sample.txt'), 'main\n')
  git(repo, 'commit', '-am', 'main only')
  git(repo, 'remote', 'add', 'origin', remote)
  git(repo, 'push', '-u', 'origin', 'main')

  git(repo, 'checkout', '-b', 'experiment/visual-polish', base)
  fs.writeFileSync(path.join(repo, 'experiment-one.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'experiment one')
  fs.writeFileSync(path.join(repo, 'experiment-two.txt'), 'two\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'experiment two')
  ui(scope).manualRepo = repo

  globalThis.setInterval = () => 1
  apply({ inject(deps, fn) { fn({ on() {}, dshGo: {
    panel(id, config) { actions.set(id, config.actions) },
    on() {}, onEvent() {}, strip() {},
  } }) } })

  let info = g.repoInfo(repo)
  assert.equal(info.branch, 'experiment/visual-polish')
  assert.equal(info.upstream, '')
  assert.equal(info.comparisonRef, undefined)
  assert.deepEqual(g.pullTarget(repo, info), null)
  assert.deepEqual(g.gitVariables(repo, info, g.statusLists(repo)), { changed: 0, ahead: null, behind: null, conflicts: 0 })
  assert.equal(buildChangesData(scope).quickText, '✱0  ！0')

  // Without upstream, pull is unavailable and must not merge origin/main implicitly.
  const beforePull = git(repo, 'rev-parse', 'HEAD').toString().trim()
  const unavailable = actions.get('changes')['git.pull'](scope, { locale: 'zh-CN' })
  assert(unavailable.pending)
  const unavailableResult = await unavailable.result()
  assert.match(unavailableResult.toast, /没有可拉取的远端分支/)
  assert.equal(git(repo, 'rev-parse', 'HEAD').toString().trim(), beforePull)
  assert.equal(buildChangesData(scope).quickText, '✱0  ！0')

  // Once the branch has a valid upstream, pull uses exactly that relationship.
  git(repo, 'branch', '--set-upstream-to=origin/main', 'experiment/visual-polish')
  info = g.repoInfo(repo)
  assert.equal(info.upstream, 'origin/main')
  assert.equal(info.comparisonRef, 'origin/main')
  assert.equal(buildChangesData(scope).quickText, '✱0  ∧2  ∨1  ！0')
  const pending = actions.get('changes')['git.pull'](scope, { locale: 'zh-CN' })
  assert(pending.pending)
  const result = await pending.result()
  assert.match(result.toast, /拉取完成/)
  assert.equal(git(repo, 'branch', '--show-current').toString().trim(), 'experiment/visual-polish')
  info = g.repoInfo(repo)
  assert.equal(info.behind, 0)
  assert.equal(info.ahead, 3)
  assert.equal(buildChangesData(scope).quickText, '✱0  ∧3  ∨0  ！0')
  assert.match(git(repo, 'log', '-1', '--pretty=%s').toString(), /Merge/)

  // A local upstream may legally be named origin/main; never treat it as a remote.
  git(repo, 'update-ref', 'refs/heads/origin/main', 'HEAD')
  git(repo, 'config', 'branch.experiment/visual-polish.remote', '.')
  git(repo, 'config', 'branch.experiment/visual-polish.merge', 'refs/heads/origin/main')
  const localUpstream = g.repoInfo(repo)
  assert.equal(localUpstream.upstream, 'origin/main')
  assert.equal(localUpstream.upstreamRemote, false)
  assert.equal(g.pullTarget(repo, localUpstream), null)
  git(repo, 'update-ref', '-d', 'refs/heads/origin/main')
  const missingLocalUpstream = g.repoInfo(repo)
  assert.equal(missingLocalUpstream.upstream, '')
  assert.equal(missingLocalUpstream.configuredUpstream, 'origin/main')
  assert.equal(missingLocalUpstream.upstreamMissing, true)
  assert.equal(missingLocalUpstream.comparisonRef, undefined)
  assert.equal(g.pullTarget(repo, missingLocalUpstream), null)

  console.log('PASS: VS Code sync rules hide counts and pull without upstream, and pull only an explicitly configured upstream')
} finally {
  globalThis.setInterval = realInterval
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-pull-baseline-'))
  fs.rmSync(target, { recursive: true, force: true })
}
