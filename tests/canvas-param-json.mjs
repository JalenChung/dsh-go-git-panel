import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-param-json/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-param-json/index.html', import.meta.url), 'utf8')
assert(!html.includes('<canvas'))
assert(!html.includes('defer'))
assert(!source.includes('invoke('))
assert(!source.includes('getContext('))
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
function run(params) {
  const elements = { state: {}, detail: {} }
  let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1)
  return elements
}
const value = { v: 1, commits: [] }
assert.match(run({ json: JSON.stringify(value) }).state.textContent, /JSON 参数送达并解析成功/)
assert.match(run({}).state.textContent, /没有收到 JSON 参数/)
assert.match(run({ json: '{broken' }).state.textContent, /JSON 参数解析失败/)
console.log('PASS: ordinary native JSON parameter is delivered and parsed without Git or Canvas')
