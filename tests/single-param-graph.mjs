import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createSingleParamGraphEffect, decodeParamSnapshot } from '../lib/single-param-graph.js'

class Window {}
class Document {}
Object.defineProperty(Document.prototype, 'hidden', { get() { return false }, configurable: true })
const frames = [], elements = new Map(), arcs = [], texts = []
const ctx = { setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, bezierCurveTo() {}, arc(...a) { arcs.push(a) }, fill() {}, fillText(...a) { texts.push(a) } }
for (const id of ['state', 'detail', 'graph']) elements.set(id, id === 'graph' ? { getContext: () => ctx } : {})
const document = Object.assign(new Document(), { documentElement: {}, getElementById: id => elements.get(id) })
const window = new Window(); window.DshGoCanvas = { postMessage: raw => frames.push(JSON.parse(raw)) }; window.addEventListener = () => {}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-single-param-')), repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
function commit(msg, file = 'main.txt') { fs.appendFileSync(path.join(repo, file), msg + '\n'); git('add', file); git('commit', '-m', msg) }
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Single Param Test'); git('config', 'user.email', 'single@example.test')
  commit('base'); git('switch', '-c', 'feature'); commit('feature', 'feature.txt'); git('switch', 'main'); commit('main'); git('merge', '--no-ff', 'feature', '-m', 'merge feature'); commit('最新🚀')
  const effect = createSingleParamGraphEffect(repo, { limit: 2 }, 'single-param-graph')
  assert.deepEqual(Object.keys(effect.params), ['p0'])
  assert(Buffer.byteLength(effect.params.p0) <= 512)
  assert(effect.params.p0.length <= 512)
  const snapshot = decodeParamSnapshot(effect.params)
  assert.equal(snapshot.commits.length, 2)
  const boot = fs.readFileSync(new URL('./fixtures/canvas-boot.js', import.meta.url), 'utf8')
  const source = fs.readFileSync(new URL('../canvas-single-param-graph/app.js', import.meta.url), 'utf8')
  new Function('window', 'document', 'Window', 'Document', boot)(window, document, Window, Document)
  window.__dshGoCanvas._deliver({ t: 'init', p: { v: 1, locale: 'zh-CN', params: effect.params } })
  new Function('window', 'document', 'getComputedStyle', source)(window, document, () => ({ getPropertyValue: () => '#3d6fd6' }))
  assert.equal(frames.length, 1); assert.equal(frames[0].t, 'ready'); assert.equal(frames[0].height, undefined)
  assert(arcs.length >= 2); assert(texts.length >= 4)
  assert.match(elements.get('state').textContent, /真实 Git 参数：2 条提交，Canvas 已绘制/)
  assert(elements.get('detail').textContent.includes(snapshot.repo))
  assert.match(source, /host\.onInit/); assert(!source.includes('ResizeObserver'))
  console.log('PASS: one bounded native parameter carries real Git data and draws graph through official bootstrap')
} finally { assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-single-param-')); fs.rmSync(tmp, { recursive: true, force: true }) }
