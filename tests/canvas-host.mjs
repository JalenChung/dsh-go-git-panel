import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createParamGraphEffect, decodeParamSnapshot } from '../lib/param-graph.js'

// Run the App's verified v2.2.0-run.2 bootstrap, not an invented bridge.
class Window {}
class Document {}
Object.defineProperty(Document.prototype, 'hidden', { get() { return false }, configurable: true })
class HTMLDocument extends Document {}
const frames = []
const elements = new Map()
const window = new Window()
window.DshGoCanvas = { postMessage: raw => frames.push(JSON.parse(raw)) }
window.setTimeout = globalThis.setTimeout
window.clearTimeout = globalThis.clearTimeout
window.setInterval = globalThis.setInterval
window.clearInterval = globalThis.clearInterval
window.requestAnimationFrame = globalThis.requestAnimationFrame
window.cancelAnimationFrame = globalThis.cancelAnimationFrame
window.addEventListener = () => {}
window.devicePixelRatio = 3.25
window.innerHeight = 700
window.matchMedia = () => ({ matches: false, addEventListener() {} })
window.requestAnimationFrame = () => 0
window.getComputedStyle = () => ({ getPropertyValue: () => '224px' })
const document = Object.assign(new Document(), {
  documentElement: { dataset: {}, scrollHeight: 1600, style: { setProperty() {}, getPropertyValue: () => '224px' } },
  addEventListener(name, fn) { if (name === 'DOMContentLoaded') this.readyCallback = fn },
  querySelectorAll: () => [], dispatchEvent() {},
  getElementById: id => {
    if (!elements.has(id)) elements.set(id, { addEventListener() {}, setAttribute() {}, style: { setProperty() {} }, getBoundingClientRect: () => ({ width: 400 }) })
    return elements.get(id)
  },
  querySelector: () => ({ setAttribute() {} }),
})
const timerIds = []
const context = {
  window, document, Window, Document, HTMLDocument, console,
  Event: class { constructor(type) { this.type = type } },
  setTimeout(fn, ms, ...args) { const id = globalThis.setTimeout(fn, ms, ...args); timerIds.push(id); return id },
  clearTimeout: globalThis.clearTimeout,
  setInterval(fn, ms, ...args) { const id = globalThis.setInterval(fn, ms, ...args); timerIds.push(id); return id },
  clearInterval: globalThis.clearInterval,
}
const run = file => new Function('window', 'document', 'Window', 'Document', 'HTMLDocument', 'console', 'Event', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', fs.readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'))
const themes = []
const updates = []
try {
  run('./fixtures/canvas-boot.js')(window, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  run('../canvas/host.js')(window, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  assert.equal(frames[0].t, 'ready', 'ready must be sent before graph executes')
  const deliver = window.__dshGoCanvas._deliver
  deliver({ t: 'init', p: { v: 1, locale: 'en-US', theme: { dark: true }, data: { version: 1, commits: [] } } })
  assert.equal(updates.length, 0, 'early init must be queued until rendering is available')
  run('../canvas/graph.js')(window, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  assert.equal(frames.length, 1)
  assert.deepEqual({ type: frames[0].t, nonce: frames[0].nonce, seq: frames[0].seq, height: frames[0].height }, { type: 'ready', nonce: 'canvas-test-nonce', seq: 1, height: undefined })
  window.GitGraphCanvas.update = data => updates.push(data)
  window.GitGraphCanvas.updateTheme = theme => themes.push(theme)
  document.readyCallback()
  assert.equal(updates[0].locale, 'en')
  assert(themes.length >= 1)
  deliver({ t: 'state.patch', p: { rev: 2, data: { version: 1, commits: [{ hash: 'test' }] } } })
  assert.equal(updates.length, 2)
  const pending = window.GitGraphCanvas.dispatch('graph.refresh', {})
  const invocation = frames.at(-1)
  assert.equal(invocation.t, 'invoke')
  assert.equal(invocation.actionId, 'graph.refresh')
  assert.equal(invocation.payload.nonce, undefined, 'nonce is added only by the App bootstrap')
  deliver({ t: 'invoke.result', p: { reqId: invocation.reqId, ok: true } })
  assert.equal(await pending, true)
  assert(frames.every((f, i) => f.nonce === 'canvas-test-nonce' && f.seq === i + 1))
  const bad = window.GitGraphCanvas.dispatch('graph.more', {})
  deliver({ t: 'invoke.result', p: { reqId: frames.at(-1).reqId, ok: false, error: 'gesture-required' } })
  assert.equal(await bad, false)
  const beforeSmoke = frames.length
  run('../canvas-smoke/app.js')(window, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  assert.equal(frames.length, beforeSmoke + 1)
  assert.equal(frames.at(-1).t, 'ready')
  assert.equal(frames.at(-1).height, undefined)
  assert.match(elements.get('state').textContent, /已收到宿主 init/)
  let readyCalls = 0
  elements.set('state', {})
  const waitingWindow = {}
  waitingWindow.dshCanvas = { onInit() {}, ready() { readyCalls++ } }
  run('../canvas-smoke/app.js')(waitingWindow, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  assert.match(elements.get('state').textContent, /等待宿主 init/)
  assert.equal(readyCalls, 1)
  elements.set('state', {})
  const failureWindow = {}
  failureWindow.dshCanvas = { onInit() { throw new Error('init registration failed') }, ready() { readyCalls++ } }
  run('../canvas-smoke/app.js')(failureWindow, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  assert.match(elements.get('state').textContent, /onInit 注册失败/)
  assert.equal(readyCalls, 2)
  const smokeHtml = fs.readFileSync(new URL('../canvas-smoke/index.html', import.meta.url), 'utf8')
  assert.match(smokeHtml, /<body>[\s\S]*<script src="app\.js"><\/script><\/body>/)
  assert(!smokeHtml.includes('defer'))
  const graphHtml = fs.readFileSync(new URL('../canvas/index.html', import.meta.url), 'utf8')
  assert.match(graphHtml, /<script src="host\.js"><\/script>\s*<script src="graph\.js"><\/script>\s*<\/body>/)
  assert(!graphHtml.includes('defer'))
  elements.set('state', {})
  elements.set('detail', {})
  deliver({ t: 'init', p: { v: 1, locale: 'zh-CN', params: { probe: '参数通道正常' } } })
  const beforeParam = frames.length
  run('../canvas-param/app.js')(window, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  assert.equal(frames.length, beforeParam + 1)
  assert.equal(frames.at(-1).t, 'ready')
  assert.match(elements.get('state').textContent, /收到参数：参数通道正常/)
  assert.match(elements.get('detail').textContent, /未启用 live 数据订阅/)
  const gitEffect = createParamGraphEffect(process.cwd(), { limit: 3 }, 'param-data-check')
  const gitSnapshot = decodeParamSnapshot(gitEffect.params)
  elements.set('state', {})
  elements.set('detail', {})
  deliver({ t: 'init', p: { v: 1, locale: 'zh-CN', params: gitEffect.params } })
  const beforeGitParam = frames.length
  run('../canvas-param-data/app.js')(window, document, Window, Document, HTMLDocument, console, context.Event, context.setTimeout, context.clearTimeout, context.setInterval, context.clearInterval)
  assert.equal(frames.length, beforeGitParam + 1)
  assert.match(elements.get('state').textContent, new RegExp(`收到 Git 参数：${gitSnapshot.commits.length} 条提交`))
  assert(elements.get('detail').textContent.includes(gitSnapshot.repo))
  assert(elements.get('detail').textContent.includes(gitSnapshot.branch))
  console.log('PASS: official bootstrap, ready-first graph, init/patch, invoke errors, minimal ready, params and real Git decode replay')
} finally {
  for (const id of timerIds) { globalThis.clearTimeout(id); globalThis.clearInterval(id) }
}
