import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-param-size/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-param-size/index.html', import.meta.url), 'utf8')
assert(!html.includes('<canvas'))
assert(!html.includes('defer'))
assert(!source.includes('getContext('))
assert(!source.includes('invoke('))
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
function run(params) {
  const elements = { state: {}, detail: {} }
  let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1)
  return elements
}
assert.match(run({ probe: 'x'.repeat(300) }).state.textContent, /收到长参数：300 字符/)
assert.match(run({}).state.textContent, /没有收到长参数/)
console.log('PASS: 300-character ordinary parameter delivery without Git, Canvas or live subscription')
