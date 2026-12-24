import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

// 无浏览器依赖的 DOM / Canvas 契约测试；不替代手机视觉和注入桥验收。
class Element {
  constructor(tag = 'div') {
    this.tag = tag
    this.children = []
    this.attributes = {}
    this.dataset = {}
    this.style = { setProperty() {} }
    this.listeners = {}
    this.clientHeight = 280
    this.scrollTop = 0
    this.hidden = false
  }
  set textContent(value) { this.text = String(value) }
  get textContent() { return this.text || '' }
  set innerHTML(value) { throw new Error('Canvas must never render injected HTML') }
  appendChild(node) { this.children.push(node) }
  replaceChildren(fragment) { this.children = fragment.children || [fragment] }
  setAttribute(name, value) { this.attributes[name] = value }
  addEventListener(name, fn) { this.listeners[name] = fn }
  getBoundingClientRect() { return { width: 400 } }
  querySelectorAll(tag) {
    const matches = tag.startsWith('.') ? this.className === tag.slice(1) : this.tag === tag
    const out = matches ? [this] : []
    for (const child of this.children) {
      if (child.tag === tag) out.push(child)
      out.push(...child.querySelectorAll(tag))
    }
    return out
  }
}

const elements = new Map()
for (const id of ['home', 'refresh', 'more', 'scope-all', 'scope-branch', 'commit-list', 'graph-scroll', 'graph-board', 'graph-canvas', 'page-title', 'repo-name', 'branch', 'count', 'error', 'status', 'end']) elements.set(id, new Element())
elements.get('graph-board').style.setProperty = () => {}
elements.get('commit-list').replaceChildren = function (fragment) { this.children = fragment.children }
elements.get('commit-list').querySelectorAll = function (tag) {
  const out = []
  for (const row of this.children) out.push(...row.querySelectorAll(tag))
  return out
}
const curveCalls = []
const arcCalls = []
const ctx = {
  setTransform() {}, clearRect() {}, translate() {}, beginPath() {},
  moveTo() {}, lineTo() {}, stroke() {}, fill() {},
  bezierCurveTo(...args) { curveCalls.push(args) },
  arc(...args) { arcCalls.push(args) },
}
elements.get('graph-canvas').getContext = () => ctx
const fragments = []
const document = {
  getElementById: id => elements.get(id),
  documentElement: { style: { setProperty() {} }, dataset: {}, scrollHeight: 1600 },
  querySelector: () => new Element(),
  createElement: tag => new Element(tag),
  createDocumentFragment: () => { const f = new Element('fragment'); fragments.push(f); return f },
  title: '',
}
document.documentElement.style.getPropertyValue = () => '224px'
const frames = []
const window = {
  devicePixelRatio: 3.25, innerHeight: 700,
  requestAnimationFrame: fn => { frames.push(fn); return frames.length },
  getComputedStyle: () => ({ getPropertyValue: () => '224px' }),
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  addEventListener() {},
}
class ResizeObserver { observe() {} }
const source = fs.readFileSync(fileURLToPath(new URL('../canvas/graph.js', import.meta.url)), 'utf8')
const sandbox = { window, document, ResizeObserver, console: { info() {}, warn() {} } }
new Function('window', 'document', 'ResizeObserver', 'console', source)(window, document, ResizeObserver, sandbox.console)
const api = window.GitGraphCanvas
const commits = Array.from({ length: 120 }, (_, i) => ({
  hash: i.toString(16).padStart(40, '0'), short: i.toString(16).padStart(7, '0'),
  subject: '<img src=x onerror=alert(1)>', author: '测试作者', date: '12-22 12:00',
  refs: ['main'], parents: i === 0 ? ['2'.padStart(40, '0')] : i === 1 ? ['2'.padStart(40, '0')] : [],
  lane: i === 1 ? 1 : 0, head: i === 0,
}))
const data = { version: 1, locale: 'zh', repoReady: true, repoName: 'test', branch: 'main', scope: 'all', shown: 120, total: 200, hasMore: true, commits, error: '' }
api.update(data)
while (frames.length) frames.shift()()
assert.equal(elements.get('commit-list').children.length, 120)
assert.equal(elements.get('commit-list').children[0].children[0].style.gridColumn, '2')
assert.equal(elements.get('commit-list').children[0].children[0].children[0].textContent, '<img src=x onerror=alert(1)>')
assert(arcCalls.length >= 240, 'all commits draw a node, with a separate HEAD ring')
assert(curveCalls.length >= 2, 'merge edges must use actual Canvas curves')
assert.equal(elements.get('graph-canvas').height, 910, 'high DPI 120-row canvas must be viewport-bounded')
assert(elements.get('graph-canvas').width <= 1400)
const style = fs.readFileSync(fileURLToPath(new URL('../canvas/style.css', import.meta.url)), 'utf8')
assert.match(style, /max-height: 280px/)
assert.match(style, /overflow: auto/)
const actions = []
api.setDispatcher((action, args) => { actions.push({ action, args }); return true })
assert.throws(() => api.dispatch('unsupported'), /Unsupported graph action/)
const button = elements.get('commit-list').querySelectorAll('button')[0]
button.listeners.click()
assert.equal(actions.at(-1).action, 'canvas.commit.open')
assert.equal(actions.at(-1).args.hash, commits[0].hash)
assert.equal(button.attributes['aria-busy'], 'true')
api.update({ ...data, locale: 'en', shown: 1, commits: commits.slice(0, 1), hasMore: false })
assert.equal(elements.get('page-title').textContent, 'Commit graph')
assert.equal(elements.get('refresh').disabled, false)
assert.equal(elements.get('end').hidden, false)
console.log('PASS: Canvas curves, viewport-bounded 120 rows, safe text, actions and English update')
