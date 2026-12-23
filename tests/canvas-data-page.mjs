import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { readHtmlGraphSnapshot } from '../lib/html-graph.js'

const root = new URL('../', import.meta.url)
const source = fs.readFileSync(new URL('canvas-data/app.js', root), 'utf8')
const html = fs.readFileSync(new URL('canvas-data/index.html', root), 'utf8')
const snapshot = readHtmlGraphSnapshot(process.cwd(), { limit: 2 })
assert(!html.includes('<canvas'))
assert(!html.includes('defer'))
assert.match(html, /<body>[\s\S]*<script src="app\.js"><\/script><\/body>/)
assert(source.includes('host.onInit'))
assert(source.includes('host.ready()'))
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
assert(!source.includes('invoke('))
assert(!source.includes('getContext('))

function run(data) {
  const elements = { state: {}, detail: {} }
  let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ data }) }, ready() { readyCalls++ } } }
  const document = { getElementById(id) { return elements[id] } }
  new Function('window', 'document', source)(window, document)
  assert.equal(readyCalls, 1)
  return elements
}
const actual = { version: 1, commits: snapshot.scopes.all.commits, repoName: snapshot.repoName, branch: snapshot.branch, error: '' }
const received = run(actual)
assert.match(received.state.textContent, new RegExp(`收到 Git 数据：${actual.commits.length} 条提交`))
assert(received.detail.textContent.includes(snapshot.branch))
assert.match(run(null).state.textContent, /没有收到数据/)
assert.match(run({ version: 1, transportTest: true, commits: [] }).state.textContent, /live 数据通道正常/)
assert.match(run({ version: 99, commits: [] }).state.textContent, /格式不正确/)
console.log('PASS: native data diagnostic receives real Git data and distinguishes missing/invalid data without Canvas')
