import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'

const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-graph-scope-'))
const repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Graph Scope Test'); git('config', 'user.email', 'scope@example.test')
  for (let i = 1; i <= 12; i++) { fs.appendFileSync(path.join(repo, 'main.txt'), `${i}\n`); git('add', 'main.txt'); git('commit', '-m', `提交 ${i}`) }
  const scope = { sessionId: 'graph-scope-test' }
  ui(scope).manualRepo = repo
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', features: ['hooks', 'canvas', 'open-params'] } })
  apply(host.ctx)
  const contributions = host.contributions({ features: ['hooks', 'canvas', 'open-params'] })
  assert(contributions.contributes.panels.some(p => p.id === 'branches'), 'branches module remains')
  assert(contributions.contributes.panels.some(p => p.id === 'changes'), 'changes module remains')
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert(manifest.dshGo.contributes['composer.strip'].length > 0, 'status strip remains')
  assert.equal(contributions.contributes.canvases, undefined, 'plugin canvases removed')
  const feed = host.subscribe('home', scope)
  await feed.settled
  const view = await host.view('home', scope)
  const serialized = JSON.stringify(view)
  assert(!serialized.includes('canvas-click-draw.check'), 'canvas self-check button removed')
  assert(!serialized.includes('graphActions'), 'graph action row removed')
  assert(!serialized.includes('只看当前分支'), 'scope button removed')
  assert(!serialized.includes('窄侧栏图'), 'narrow layout button removed')
  assert(serialized.includes('data.graphMoreItems'), 'load more remains as a data-driven binding')
  assert.equal(feed.data.graphMoreItems.length, 1, 'first data contains load more')
  assert(feed.data.blocks.length > 0)
  host.dispose()
  console.log('PASS: commit graph keeps only load more while other modules remain')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-graph-scope-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
