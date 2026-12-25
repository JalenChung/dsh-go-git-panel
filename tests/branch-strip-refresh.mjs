import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { store, ui } from '../lib/state.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-branch-strip-'))
const repoA = path.join(tmp, 'repo-a')
const repoB = path.join(tmp, 'repo-b')
const repoC = path.join(tmp, 'repo-c')
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
const currentBranch = (repo) => git(repo, 'branch', '--show-current').toString().trim()
const realInterval = globalThis.setInterval
const originalRepoPath = store.repoPath
const actions = new Map()
const panelConfigs = new Map()
const stripRegistrations = []
const subscriptions = []

function initRepo(repo) {
  git(tmp, 'init', '-b', 'main', repo)
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'sample.txt'), 'base\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'base')
  git(repo, 'branch', 'feature')
}

function addStrip(scope, locale) {
  const registration = stripRegistrations.find((it) => it.id === 'status-strip')
  assert(registration, 'status-strip must be registered')
  const emitted = []
  const cancel = registration.fn(scope, (value) => emitted.push(value.text), { locale })
  subscriptions.push({ scope, locale, emitted, cancel })
  return emitted
}

try {
  initRepo(repoA)
  initRepo(repoB)
  initRepo(repoC)

  const scopeA = { sessionId: 'visible-a' }
  const scopeB = { sessionId: 'visible-b' }
  ui(scopeA).manualRepo = repoA
  ui(scopeB).manualRepo = repoB
  // The global/features panel has no sessionId. In this state it operates on
  // the globally bound repository, which is also one of the visible repos.
  store.repoPath = repoA

  globalThis.setInterval = () => 1
  apply({ inject(deps, fn) { fn({ on() {}, dshGo: {
    panel(id, config) { actions.set(id, config.actions); panelConfigs.set(id, config) },
    on() {},
    onEvent() {},
    strip(id, stripFn) { stripRegistrations.push({ id, fn: stripFn }) },
  } }) } })

  const stripA = addStrip(scopeA, 'zh-CN')
  const stripAEn = addStrip(scopeA, 'en-US')
  assert.match(stripA.at(-1), /^main ·/)
  assert.match(stripAEn.at(-1), /^main ·/)

  const homeScopes = []
  const stopHome = panelConfigs.get('home').data({}, (data) => homeScopes.push(data), { locale: 'zh-CN' })
  const beforeHomeUpdate = homeScopes.length
  assert.match(homeScopes.at(-1).branch, /main/)

  // "All features" / the plugin's own page invoke with an empty scope.
  const beforeA = stripA.length
  const beforeAEn = stripAEn.length
  const result = actions.get('branches')['branch.switch']({}, { locale: 'zh-CN', value: { name: 'feature' } })
  assert(result.toast)
  assert.equal(currentBranch(repoA), 'feature')
  assert(stripA.length > beforeA, 'the visible session strip must update without reopening the conversation')
  assert.match(stripA.at(-1), /^feature ·/)
  assert(stripAEn.length > beforeAEn, 'every live subscription for the same session must receive the update')
  assert.match(stripAEn.at(-1), /^feature ·/)
  assert(homeScopes.length > beforeHomeUpdate)
  assert.match(homeScopes.at(-1).branch, /feature/)
  stopHome()
  const stripB = addStrip(scopeB, 'zh-CN')
  assert.match(stripB.at(-1), /^main ·/)

  // A normal session-scoped switch still refreshes only that session, even
  // when the unrelated global binding points at another repository.
  const scopeSameRepo = { sessionId: 'visible-same-repo' }
  ui(scopeSameRepo).manualRepo = repoA
  const stripSameRepo = addStrip(scopeSameRepo, 'zh-CN')
  store.repoPath = repoB
  const beforeSessionSwitch = stripA.length
  const beforeOtherSession = stripSameRepo.length
  actions.get('branches')['branch.switch'](scopeA, { locale: 'zh-CN', value: { name: 'main' } })
  assert.equal(currentBranch(repoA), 'main')
  assert.equal(currentBranch(repoB), 'main')
  assert(stripA.length > beforeSessionSwitch)
  assert.match(stripA.at(-1), /^main ·/)
  assert.equal(stripSameRepo.length, beforeOtherSession, 'session-scoped actions must remain session-local')

  // Mixed visible repositories are ambiguous even when the global source is A.
  store.repoPath = repoA
  const beforeMixedA = stripA.length
  const beforeMixedB = stripB.length
  const mixed = actions.get('branches')['branch.switch']({}, { locale: 'zh-CN', value: { name: 'feature' } })
  assert.match(mixed.toast, /无法确定当前仓库/)
  assert.equal(currentBranch(repoA), 'main')
  assert.equal(currentBranch(repoB), 'main')
  assert.equal(stripA.length, beforeMixedA)
  assert.equal(stripB.length, beforeMixedB)

  // An empty-scope write must not switch a global repository that is not among
  // the repositories represented by visible conversations.
  store.repoPath = repoC
  const beforeUnsafeA = stripA.length
  const beforeUnsafeB = stripB.length
  const unsafe = actions.get('branches')['branch.switch']({}, { locale: 'zh-CN', value: { name: 'feature' } })
  assert.match(unsafe.toast, /无法确定当前仓库/)
  assert.equal(currentBranch(repoC), 'main', 'an unrelated global repo must not be changed')
  assert.equal(stripA.length, beforeUnsafeA)
  assert.equal(stripB.length, beforeUnsafeB)
  const unsafeConfig = actions.get('home')['cfg.save']({}, { locale: 'zh-CN', value: { name: 'Unsafe' } })
  assert.match(unsafeConfig.toast, /无法确定当前仓库/)
  assert.equal(git(repoC, 'config', '--local', '--get', 'user.name').toString().trim(), 'Test')
  const unsafeDeferred = actions.get('changes')['git.push']({}, { locale: 'zh-CN' })
  assert.match(unsafeDeferred.toast, /无法确定当前仓库/)
  assert.equal(unsafeDeferred.pending, undefined)

  // Explicit session scopes remain usable regardless of the global binding.
  const beforeScopedB = stripB.length
  actions.get('branches')['branch.switch'](scopeB, { locale: 'zh-CN', value: { name: 'feature' } })
  assert.equal(currentBranch(repoB), 'feature')
  assert.equal(currentBranch(repoC), 'main')
  assert(stripB.length > beforeScopedB)
  assert.match(stripB.at(-1), /^feature ·/)

  // Once the other visible repo is gone, an unambiguous global A action works.
  subscriptions.find((subscription) => subscription.scope === scopeB).cancel()
  store.repoPath = repoA
  const beforeUnambiguousA = stripA.length
  actions.get('branches')['branch.switch']({}, { locale: 'zh-CN', value: { name: 'feature' } })
  assert.equal(currentBranch(repoA), 'feature')
  assert(stripA.length > beforeUnambiguousA)
  assert.match(stripA.at(-1), /^feature ·/)

  // With no active conversation strip at all, retain the existing explicit
  // global-repository behavior instead of making the global panel unusable.
  for (const subscription of subscriptions) subscription.cancel?.()
  store.repoPath = repoC
  actions.get('branches')['branch.switch']({}, { locale: 'zh-CN', value: { name: 'feature' } })
  assert.equal(currentBranch(repoC), 'feature')

  console.log('PASS: immediate branch-strip updates, multiple subscriptions, panel refresh, session isolation, mixed-context rejection and explicit global fallback')
} finally {
  for (const subscription of subscriptions) subscription.cancel?.()
  store.repoPath = originalRepoPath
  globalThis.setInterval = realInterval
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-branch-strip-'))
  fs.rmSync(target, { recursive: true, force: true })
}
