import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createParamGraphEffect, decodeParamSnapshot } from '../lib/param-graph.js'

const root = new URL('../', import.meta.url)
const source = fs.readFileSync(new URL('canvas-param-data/app.js', root), 'utf8')
const html = fs.readFileSync(new URL('canvas-param-data/index.html', root), 'utf8')
assert(!html.includes('<canvas'))
assert(!html.includes('defer'))
assert(!source.includes('invoke('))
assert(!source.includes('getContext('))
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
const effect = createParamGraphEffect(process.cwd(), { limit: 2 }, 'param-data-check')
const snapshot = decodeParamSnapshot(effect.params)
function run(params) {
  const elements = { state: {}, detail: {} }
  let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1)
  return elements
}
const actual = run(effect.params)
assert.match(actual.state.textContent, new RegExp(`收到 Git 参数：${snapshot.commits.length} 条提交`))
assert(actual.detail.textContent.includes(snapshot.repo))
assert(actual.detail.textContent.includes(snapshot.branch))
assert.match(run({}).state.textContent, /没有收到 Git 参数/)
assert.match(run({ p0: '{}' }).state.textContent, /参数解析失败/)
console.log('PASS: real Git init.params decode and display without Canvas, live subscription or invoke')
