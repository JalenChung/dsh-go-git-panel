import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createProbeGraphEffect, createProbeJsonCheckEffect, decodeProbeParamSnapshot } from '../lib/probe-param-graph.js'

const root = new URL('../', import.meta.url)
const jsonSource = fs.readFileSync(new URL('canvas-probe-json/app.js', root), 'utf8')
const graphSource = fs.readFileSync(new URL('canvas-probe-graph/app.js', root), 'utf8')
assert(!jsonSource.includes('invoke(')); assert(!graphSource.includes('ResizeObserver'))
assert(graphSource.includes('JSON.parse(params.probe)'))
assert(!graphSource.includes('setTransform'))
assert(graphSource.includes("addEventListener('click', draw)"))
assert(!graphSource.includes('ctx.fillText'))
assert(!graphSource.includes('replaceChildren')); assert(!graphSource.includes('createElement'))
assert(!graphSource.includes('lineCap')); assert(!graphSource.includes('getComputedStyle'))
assert(!graphSource.includes('queueMicrotask')); assert(!graphSource.includes('setTimeout'))
assert(graphSource.indexOf('host.onInit') < graphSource.indexOf('host.ready()'))
const jsonEffect = createProbeJsonCheckEffect()
assert.deepEqual(jsonEffect.params, { probe: '{"v":1,"commits":[]}' })
function runJson(params) {
  const elements = { state: {}, detail: {} }; let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
  new Function('window', 'document', jsonSource)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1); return elements
}
assert.match(runJson(jsonEffect.params).state.textContent, /JSON 参数送达并解析成功/)
assert.match(runJson({}).state.textContent, /没有收到 probe 字段/)
assert.match(runJson({ probe: '{broken' }).state.textContent, /JSON 参数解析失败/)

class Window {}
class Document {}
Object.defineProperty(Document.prototype, 'hidden', { get() { return false }, configurable: true })
const frames = [], elements = new Map(), arcs = [], lines = [], texts = [], timers = []
const ctx = { setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() { lines.push('line') }, stroke() {}, bezierCurveTo() {}, arc(...a) { arcs.push(a) }, fill() {}, fillText(...a) { texts.push(a) } }
let clickDraw
for (const id of ['state', 'detail', 'graph']) elements.set(id, id === 'graph' ? { getContext: () => ctx } : {})
elements.set('draw', { disabled: true, addEventListener(type, fn) { if (type === 'click') clickDraw = fn } })
const document = Object.assign(new Document(), { documentElement: {}, getElementById: id => elements.get(id) })
const window = new Window(); window.DshGoCanvas = { postMessage: raw => frames.push(JSON.parse(raw)) }; window.addEventListener = () => {}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-probe-')), repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
function commit(msg, file = 'main.txt') { fs.appendFileSync(path.join(repo, file), msg + '\n'); git('add', file); git('commit', '-m', msg) }
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Probe Test'); git('config', 'user.email', 'probe@example.test')
  commit('base'); git('switch', '-c', 'feature'); commit('feature', 'feature.txt'); git('switch', 'main'); commit('main'); git('merge', '--no-ff', 'feature', '-m', 'merge feature'); commit('最新🚀')
  const effect = createProbeGraphEffect(repo, { limit: 2 }, 'probe-graph')
  assert.deepEqual(Object.keys(effect.params), ['probe']); assert(effect.params.probe.length <= 512)
  const snapshot = decodeProbeParamSnapshot(effect.params)
  assert(snapshot.commits.some(c => c.subject.includes('🚀'))); assert.equal(snapshot.commits.length, 2)
  const boot = fs.readFileSync(new URL('./fixtures/canvas-boot.js', import.meta.url), 'utf8')
  new Function('window', 'document', 'Window', 'Document', boot)(window, document, Window, Document)
  window.__dshGoCanvas._deliver({ t: 'init', p: { v: 1, locale: 'zh-CN', params: effect.params } })
  new Function('window', 'document', 'getComputedStyle', graphSource)(window, document, () => ({ getPropertyValue: () => '#3d6fd6' }))
  assert.equal(arcs.length, 0); assert.equal(elements.get('draw').disabled, false)
  assert.match(elements.get('state').textContent, /请点击绘制提交图/)
  clickDraw()
  assert.equal(frames.length, 1); assert.equal(frames[0].t, 'ready'); assert.equal(frames[0].height, undefined)
  assert(arcs.length >= 2); assert(lines.length >= 1); assert.equal(texts.length, 0)
  assert(elements.get('detail').textContent.includes('🚀')); assert(elements.get('detail').textContent.includes('repo / main'))
  assert.match(elements.get('state').textContent, /真实 Git 参数：2 条提交，Canvas 节点和连线已绘制/)
  console.log('PASS: known-working probe field carries plain JSON and real UTF-8 Git graph through official bootstrap')
} finally { assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-probe-')); fs.rmSync(tmp, { recursive: true, force: true }) }
