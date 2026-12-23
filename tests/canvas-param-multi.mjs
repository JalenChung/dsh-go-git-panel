import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-param-multi/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-param-multi/index.html', import.meta.url), 'utf8')
assert(!html.includes('defer'))
assert(!html.includes('<canvas'))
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
assert.match(run({ p0: 'alpha', p1: 'beta', p2: 'gamma' }).state.textContent, /收到 3 个字段：alpha \/ beta \/ gamma/)
assert.match(run({ p0: 'alpha', p1: 'beta' }).state.textContent, /有效参数字段只有 2 个/)
assert.match(run({}).state.textContent, /有效参数字段只有 0 个/)
console.log('PASS: three ordinary native params arrive together without Git, Canvas or live subscription')
