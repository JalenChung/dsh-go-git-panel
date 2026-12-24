import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-param/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-param/index.html', import.meta.url), 'utf8')
assert(!html.includes('defer'))
assert(!html.includes('<canvas'))
assert.match(html, /<body>[\s\S]*<script src="app\.js"><\/script><\/body>/)
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
assert(!source.includes('invoke('))
function run(params) {
  const elements = { state: {}, detail: {} }
  let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1)
  return elements
}
assert.match(run({ probe: '参数通道正常' }).state.textContent, /收到参数：参数通道正常/)
assert.match(run({}).state.textContent, /没有收到参数/)
console.log('PASS: native init.params delivery without live subscription, Git reads or Canvas rendering')
