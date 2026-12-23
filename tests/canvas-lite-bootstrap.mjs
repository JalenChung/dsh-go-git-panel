import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createParamGraphEffect, decodeParamSnapshot } from '../lib/param-graph.js'

class Window {}
class Document {}
Object.defineProperty(Document.prototype, 'hidden', { get() { return false }, configurable: true })
const frames = [], elements = new Map(), arcs = [], texts = []
const ctx = { setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, bezierCurveTo() {}, arc(...a) { arcs.push(a) }, fill() {}, fillText(...a) { texts.push(a) } }
for (const id of ['state', 'detail', 'graph']) elements.set(id, id === 'graph' ? { getContext: () => ctx } : {})
const document = Object.assign(new Document(), { documentElement: {}, getElementById: id => elements.get(id) })
const window = new Window()
window.DshGoCanvas = { postMessage: raw => frames.push(JSON.parse(raw)) }
window.addEventListener = () => {}
const effect = createParamGraphEffect(process.cwd(), { limit: 2 }, 'param-graph-lite')
const snapshot = decodeParamSnapshot(effect.params)
const boot = fs.readFileSync(new URL('./fixtures/canvas-boot.js', import.meta.url), 'utf8')
const source = fs.readFileSync(new URL('../canvas-param-graph-lite/app.js', import.meta.url), 'utf8')
new Function('window', 'document', 'Window', 'Document', boot)(window, document, Window, Document)
window.__dshGoCanvas._deliver({ t: 'init', p: { v: 1, locale: 'zh-CN', params: effect.params } })
new Function('window', 'document', 'getComputedStyle', source)(window, document, () => ({ getPropertyValue: () => '#3d6fd6' }))
assert.equal(frames.length, 1)
assert.equal(frames[0].t, 'ready')
assert.equal(frames[0].height, undefined)
assert(arcs.length >= 2)
assert(texts.length >= 4)
assert.match(elements.get('state').textContent, /真实 Git 参数：2 条提交，Canvas 已绘制/)
assert(elements.get('detail').textContent.includes(snapshot.repo))
assert(elements.get('detail').textContent.includes(snapshot.branch))
console.log('PASS: official App bootstrap replay decodes real Git params and draws minimal native graph')
