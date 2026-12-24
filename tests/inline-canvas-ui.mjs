import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

class Element {
  constructor(tag = 'div') { this.tag = tag; this.children = []; this.attributes = {}; this.dataset = {}; this.style = {}; this.listeners = {}; this.hidden = false }
  set textContent(value) { this.text = String(value) }
  get textContent() { return this.text || '' }
  setAttribute(name, value) { this.attributes[name] = value }
  appendChild(node) { this.children.push(node) }
  replaceChildren(fragment) { this.children = fragment.children || [fragment] }
  addEventListener(name, fn) { this.listeners[name] = fn }
  querySelectorAll(tag) { const matches = tag.startsWith('.') ? this.className === tag.slice(1) : this.tag === tag; const out = matches ? [this] : []; for (const child of this.children) out.push(...child.querySelectorAll(tag)); return out }
}
const elements = new Map()
for (const id of ['home', 'refresh', 'more', 'scope-all', 'scope-branch', 'images', 'page-title', 'repo-name', 'branch', 'count', 'error', 'status', 'end']) elements.set(id, new Element())
const document = {
  getElementById: id => elements.get(id),
  documentElement: { lang: '' },
  createElement: tag => new Element(tag),
  createDocumentFragment: () => new Element('fragment'),
  title: '',
}
const window = {}
const source = fs.readFileSync(fileURLToPath(new URL('../canvas-inline-graph/inline.js', import.meta.url)), 'utf8')
new Function('window', 'document', source)(window, document)
const api = window.GitInlineGraph
const commits = [
  { hash: 'a'.repeat(40), short: 'aaaaaaa', subject: '合并分支', alt: '合并分支 · Graph Dev · aaaaaaa', src: 'data:image/png;base64,AA==' },
  { hash: 'b'.repeat(40), short: 'bbbbbbb', subject: '完善提交图', alt: '完善提交图 · Graph Dev · bbbbbbb', src: 'data:image/png;base64,AA==' },
]
api.update({ version: 1, locale: 'zh', repoReady: true, repoName: 'repo', branch: 'main', scope: 'all', shown: 2, total: 8, hasMore: true, commits, error: '' })
assert.equal(elements.get('images').children.length, 2)
assert.equal(elements.get('images').children[0].className, 'commit-image')
assert.equal(elements.get('images').children[0].children.length, 1)
assert.equal(elements.get('images').children[0].children[0].tag, 'img')
assert.equal(elements.get('images').children[0].children[0].src, commits[0].src)
const actions = []
api.setDispatcher((action, args) => { actions.push({ action, args }); return true })
elements.get('images').children[0].listeners.click()
assert.equal(actions.at(-1).action, 'canvas.commit.open')
assert.equal(actions.at(-1).args.hash, commits[0].hash)
assert.equal(elements.get('images').children[0].attributes['aria-busy'], 'true')
elements.get('more').onclick()
assert.equal(actions.at(-1).action, 'inline-graph.more')
elements.get('scope-branch').onclick()
assert.equal(actions.at(-1).action, 'inline-graph.scope')
assert.equal(actions.at(-1).args.scope, 'branch')
elements.get('refresh').onclick()
assert.equal(actions.at(-1).action, 'inline-graph.refresh')
elements.get('home').onclick()
assert.equal(actions.at(-1).action, 'nav.home')
api.update({ version: 1, locale: 'en', repoReady: true, repoName: 'repo', branch: 'main', scope: 'branch', shown: 1, total: 1, hasMore: false, commits: commits.slice(0, 1), error: '' })
assert.equal(elements.get('page-title').textContent, 'Full-width commit graph')
assert.equal(elements.get('end').hidden, false)
assert.equal(elements.get('images').children.length, 1)
console.log('PASS: full-width image rows, no duplicate text, image click, scope, more, refresh and English update')
