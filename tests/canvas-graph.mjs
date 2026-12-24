import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { canvasRepositoryData, CANVAS_LIMIT } from '../lib/canvas-data.js'
import { apply, buildCanvasData, createGitCanvasDataHandler, createInlineCanvasDataHandler, buildInlineCanvasData } from '../lib/index.js'
import { ui } from '../lib/state.js'
import { decodeParamSnapshot } from '../lib/param-graph.js'

const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { parseManifest } = await import(path.join(kit, 'bridge/manifest.js'))
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-canvas-'))
const repo = path.join(tmp, 'repo')
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
const commit = (message, file = 'main.txt') => {
  fs.appendFileSync(path.join(repo, file), `${message}\n`)
  git('add', file)
  git('commit', '-m', message)
}
let cancelGitFeed = () => {}
try {
  fs.mkdirSync(repo)
  git('init', '-b', 'main')
  git('config', 'user.name', 'Canvas Test')
  git('config', 'user.email', 'canvas@example.test')
  commit('initial')
  git('switch', '-c', 'feature')
  commit('feature commit', 'feature.txt')
  git('switch', 'main')
  commit('main commit')
  git('merge', '--no-ff', 'feature', '-m', 'merge feature')
  const all = canvasRepositoryData(repo)
  assert.equal(all.commits.length, 4)
  assert.equal(all.commits[0].parents.length, 2)
  assert(new Set(all.commits.map(c => c.lane)).size >= 2)
  assert(all.commits.some(c => c.head))
  assert(all.commits.every(c => /^[a-f0-9]{40}$/.test(c.hash)))
  assert(!JSON.stringify(all).includes('image/png'))
  assert(!JSON.stringify(all).includes('canvas@example.test'))
  const limited = canvasRepositoryData(repo, { shown: 2 })
  assert.equal(limited.shown, 2)
  assert.equal(limited.hasMore, true)
  const branch = canvasRepositoryData(repo, { scope: 'branch' })
  assert.equal(branch.scope, 'branch')
  assert(branch.commits.length <= all.commits.length)
  assert.equal(canvasRepositoryData(path.join(tmp, 'missing')).repoReady, false)

  const scope = { sessionId: 'canvas-test' }
  const other = { sessionId: 'canvas-other' }
  ui(scope).manualRepo = repo
  ui(scope).canvasShown = 2
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', features: ['hooks', 'canvas', 'open-params'] } })
  apply(host.ctx)
  let gitFeedData
  cancelGitFeed = createGitCanvasDataHandler()(scope, data => { gitFeedData = data }, { locale: 'zh-CN' })
  assert.equal(gitFeedData.shown, 2)
  ui(scope).canvasShown = 12
  cancelGitFeed()
  cancelGitFeed = createGitCanvasDataHandler()(scope, data => { gitFeedData = data }, { locale: 'zh-CN' })
  assert.equal(gitFeedData.shown, 4)
  assert.equal(buildCanvasData(scope).shown, 4)
  ui(scope).canvasScope = 'branch'
  cancelGitFeed()
  cancelGitFeed = createGitCanvasDataHandler()(scope, data => { gitFeedData = data }, { locale: 'zh-CN' })
  assert.equal(gitFeedData.scope, 'branch')
  const inlineData = buildInlineCanvasData(scope)
  assert.equal(inlineData.version, 1)
  assert.equal(inlineData.shown, 4)
  assert(inlineData.commits.every(c => c.src.startsWith('data:image/png;base64,') && c.hash && c.alt))
  assert(Buffer.byteLength(JSON.stringify(inlineData)) <= 32768)
  let inlineFeedData
  cancelGitFeed()
  cancelGitFeed = createInlineCanvasDataHandler()(scope, data => { inlineFeedData = data }, { locale: 'zh-CN' })
  assert.equal(inlineFeedData.shown, 4)
  assert.equal(inlineFeedData.commits[0].hash, inlineData.commits[0].hash)
  const hash = buildCanvasData(scope).commits[0].short
  const opened = await host.invoke('home', { scope, action: 'canvas.commit.open', value: { hash } })
  assert.deepEqual(opened.effects, [{ type: 'open', page: 'panel:diff' }])
  assert.equal(ui(scope).diff.hash, hash)
  assert.equal(ui(other).diff, null)
  const home = await host.view('home', { scope })
  const graphButtons = home.view.children.find(n => n.type === 'actions' && Array.isArray(n.items) && n.items.some(i => i.label === '点击绘制自检'))
  assert.deepEqual(graphButtons.items.map(i => i.action), ['canvas-click-draw.check', 'inline-graph.open'])
  const clickEffect = await host.invoke('home', { scope, action: 'canvas-click-draw.check' })
  assert.deepEqual(clickEffect.effects, [{ type: 'open', page: 'canvas:click-draw-check' }])
  const graphEffect = await host.invoke('home', { scope, action: 'inline-graph.open' })
  assert.equal(graphEffect.effects[0].page, 'canvas:inline-graph')
  assert.equal(graphEffect.effects[0].params, undefined)
  const ask = await host.invoke('home', { scope, action: 'html-graph.ask' })
  assert(ask.effects.find(e => e.type === 'insert').text.includes(repo))
  assert(ask.effects.find(e => e.type === 'insert').text.includes('scripts/export-commit-graph.mjs'))
  const command = await host.invoke('graph-cmd', { scope, locale: 'zh-CN' })
  assert(command.effects.find(e => e.type === 'insert').text.includes('dsh-app'))
  host.dispose()
  cancelGitFeed()
  cancelGitFeed = () => {}

  for (let i = 0; i < 122; i++) commit(`历史 ${i}`)
  const maximum = canvasRepositoryData(repo, { shown: 100000 })
  assert(maximum.shown <= CANVAS_LIMIT)
  assert(maximum.hasMore)
  assert(Buffer.byteLength(JSON.stringify(maximum)) <= 32768)

  const parsed = parseManifest(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), root)
  assert.deepEqual(parsed.issues.filter(i => i.severity === 'error'), [])
  for (const features of [['canvas'], []]) {
    const row = host.contributions({ features })
    assert.equal(row.contributes.canvases[0].ready, features.includes('canvas'))
    assert.equal(row.contributes.canvases[1].ready, true)
    assert.equal(row.contributes.canvases[1].live, true)
    assert.equal(row.contributes.canvases[1].fallbackPanel, 'home')
    assert.equal(row.contributes.canvases[1].id, 'inline-graph')
    assert.equal(row.contributes.canvases[0].id, 'click-draw-check')
    if (features.includes('canvas')) assert(!row.issues.some(i => i.code === 'undeclared'))
  }
  console.log('PASS: real Git merge graph, branch scope, pagination, bounded JSON and legacy fallback')
} finally {
  cancelGitFeed()
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-canvas-'))
  fs.rmSync(target, { recursive: true, force: true })
}
