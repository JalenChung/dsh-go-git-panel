import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createBase64GraphEffect, createBase64JsonCheckEffect, decodeBase64ParamSnapshot } from '../lib/base64-param-graph.js'

const root = new URL('../', import.meta.url)
const jsonSource = fs.readFileSync(new URL('canvas-base64-json/app.js', root), 'utf8')
const graphSource = fs.readFileSync(new URL('canvas-base64-graph/app.js', root), 'utf8')
assert(!jsonSource.includes('invoke(')); assert(!graphSource.includes('ResizeObserver'))
assert(jsonSource.indexOf('host.onInit') < jsonSource.indexOf('host.ready()'))
assert(graphSource.indexOf('host.onInit') < graphSource.indexOf('host.ready()'))
const jsonEffect = createBase64JsonCheckEffect()
assert.match(jsonEffect.params.json, /^[A-Za-z0-9+/=]+$/)
function runJson(params) {
  const elements = { state: {}, detail: {} }; let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
  new Function('window', 'document', jsonSource)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1); return elements
}
assert.match(runJson(jsonEffect.params).state.textContent, /Base64 JSON 送达并解析成功/)
assert.match(runJson({}).state.textContent, /没有收到 Base64 JSON 参数/)
assert.match(runJson({ json: 'bad' }).state.textContent, /Base64 JSON 解析失败/)

class Window {}
class Document {}
Object.defineProperty(Document.prototype, 'hidden', { get() { return false }, configurable: true })
const frames = [], elements = new Map(), arcs = [], texts = []
const ctx = { setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, bezierCurveTo() {}, arc(...a) { arcs.push(a) }, fill() {}, fillText(...a) { texts.push(a) } }
for (const id of ['state', 'detail', 'graph']) elements.set(id, id === 'graph' ? { getContext: () => ctx } : {})
const document = Object.assign(new Document(), { documentElement: {}, getElementById: id => elements.get(id) })
const window = new Window(); window.DshGoCanvas = { postMessage: raw => frames.push(JSON.parse(raw)) }; window.addEventListener = () => {}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-base64-')), repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
function commit(msg, file = 'main.txt') { fs.appendFileSync(path.join(repo, file), msg + '\n'); git('add', file); git('commit', '-m', msg) }
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Base64 Test'); git('config', 'user.email', 'base64@example.test')
  commit('base'); git('switch', '-c', 'feature'); commit('feature', 'feature.txt'); git('switch', 'main'); commit('main'); git('merge', '--no-ff', 'feature', '-m', 'merge feature'); commit('最新🚀')
  const effect = createBase64GraphEffect(repo, { limit: 2 }, 'base64-graph')
  assert.match(effect.params.p0, /^[A-Za-z0-9+/=]+$/)
  assert(effect.params.p0.length <= 512)
  const snapshot = decodeBase64ParamSnapshot(effect.params)
  assert(snapshot.commits.some(c => c.subject.includes('🚀')))
  assert.equal(snapshot.commits.length, 2)
  const boot = fs.readFileSync(new URL('./fixtures/canvas-boot.js', import.meta.url), 'utf8')
  new Function('window', 'document', 'Window', 'Document', boot)(window, document, Window, Document)
  window.__dshGoCanvas._deliver({ t: 'init', p: { v: 1, locale: 'zh-CN', params: effect.params } })
  new Function('window', 'document', 'getComputedStyle', graphSource)(window, document, () => ({ getPropertyValue: () => '#3d6fd6' }))
  assert.equal(frames.length, 1); assert.equal(frames[0].t, 'ready'); assert.equal(frames[0].height, undefined)
  assert(arcs.length >= 2); assert(texts.length >= 4); assert(texts.some(t => t[0].includes('🚀')))
  assert.match(elements.get('state').textContent, /真实 Git 参数：2 条提交，Canvas 已绘制/)
  assert(elements.get('detail').textContent.includes('repo / main'))
  console.log('PASS: ASCII Base64 JSON and real UTF-8 Git graph through official App bootstrap')
} finally { assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-base64-')); fs.rmSync(tmp, { recursive: true, force: true }) }
