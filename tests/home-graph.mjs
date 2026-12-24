import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'
import { parseCommits, renderGraphBlocks, IMG_H, BLOCK_ROWS, ROW_H } from '../lib/graph.js'

const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-home-graph-'))
const repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
function commit(subject, file = 'main.txt') { fs.appendFileSync(path.join(repo, file), `${subject}\n`); git('add', file); git('commit', '-m', subject) }
function actionIds(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) actionIds(n, out); return out }
  if (node.action?.id) out.push(node.action.id)
  if (node.type === 'actions') for (const item of node.items ?? []) out.push(typeof item.action === 'string' ? item.action : item.action?.id)
  for (const value of Object.values(node)) if (typeof value === 'object') actionIds(value, out)
  return out
}
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Graph Test'); git('config', 'user.email', 'graph@example.test')
  commit('base'); git('switch', '-c', 'feature'); commit('feature', 'feature.txt'); git('switch', 'main'); commit('main'); git('merge', '--no-ff', 'feature', '-m', 'merge feature'); commit('最新提交')
  for (let i = 1; i <= 7; i++) commit(`追加提交 ${i}：验证首页提交图与差异`)

  const raw = execFileSync('git', ['log', '--graph', '--pretty=format:%x1e%h%x1f%H%x1f%an%x1f%ad%x1f%D%x1f%P%x1f%s', '--date=short', '--all'], { cwd: repo, encoding: 'utf8' })
  const commits = parseCommits(raw)
  assert(commits.length >= 4)
  assert.equal(IMG_H, BLOCK_ROWS * ROW_H)
  const a = renderGraphBlocks(commits), b = renderGraphBlocks(commits.map(c => ({ ...c, date: '2099-12-31' })))
  assert.notDeepEqual(a.images, b.images, 'date is drawn in the real graph')
  assert(a.images.length >= 2)
  const otherAuthors = commits.map(c => ({ ...c, author: 'Other Author' }))
  assert.notDeepEqual(a.images, renderGraphBlocks(otherAuthors).images, 'author is drawn below date')
  const otherShorts = commits.map(c => ({ ...c, short: 'fffffff' }))
  assert.deepEqual(a.images, renderGraphBlocks(otherShorts).images, 'short hash is not drawn')

  const scope = { sessionId: 'home-graph-test' }
  ui(scope).manualRepo = repo
  ui(scope).graphShown = 3
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', features: ['hooks', 'open-params'] } })
  apply(host.ctx)
  const contributions = host.contributions({ features: ['hooks', 'open-params'] })
  assert.deepEqual(contributions.contributes.panels.map(p => p.id), ['home', 'diff'])
  assert.equal(contributions.contributes.canvases, undefined)

  let feed = host.subscribe('home', scope)
  await feed.settled
  const data = feed.data
  feed.stop()
  const row = data.blocks.find(b => b.type === 'row')
  assert(row, 'graph and commit text stay together')
  assert.equal(row.children[0].type, 'image')
  assert.equal(row.children[1].type, 'list')
  assert.equal(row.children[1].items.length, 3)
  assert(row.children[1].items.every(i => i.action.id === 'commit.open' && i.title && i.subtitle))
  assert(data.graphCount.includes('已显示 3 条'))

  const view = await host.view('home', scope)
  assert.deepEqual((view.issues ?? []).filter(i => i.severity === 'error'), [])
  assert.deepEqual([...new Set(actionIds(view.view))], ['graph.more'])
  assert(row.children[1].items.every(i => i.action.id === 'commit.open'))
  assert(!JSON.stringify(view.view).includes('canvas'))
  assert(!JSON.stringify(view.view).includes('仓库设置'))
  assert(!JSON.stringify(view.view).includes('Changes'))

  const opened = await host.invoke('home', { scope, action: 'commit.open', value: { hash: commits[0].short } })
  assert(opened.effects.some(e => e.type === 'open' && e.page === 'panel:diff'))
  feed = host.subscribe('diff', scope)
  await feed.settled
  const diff = feed.data
  feed.stop()
  assert(diff.diffLabel.includes('提交'))
  assert(diff.diffChunks.length > 0)
  host.dispose()
  console.log('PASS: focused home graph, two-line arrow rows, diff action and no unrelated controls')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-home-graph-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
