import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createTextProbeEffect, TEXT_PROBES } from '../lib/text-param-checks.js'

const source = fs.readFileSync(new URL('../canvas-text-probe/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-text-probe/index.html', import.meta.url), 'utf8')
assert(!html.includes('<canvas')); assert(!html.includes('defer')); assert(!source.includes('invoke('))
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
function run(params) {
  const elements = { state: {}, detail: {} }; let readyCalls = 0
  const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1); return elements
}
const quote = run({ probe: TEXT_PROBES.quote })
assert.match(quote.state.textContent, new RegExp(`收到文本参数：${TEXT_PROBES.quote.length} 字符`))
assert(quote.detail.textContent.includes('say "hello"'))
const json = run({ probe: TEXT_PROBES.json })
assert.match(json.state.textContent, /收到文本参数：20 字符/); assert(json.detail.textContent.includes('JSON可解析'))
assert.match(run({ probe: TEXT_PROBES.length400 }).state.textContent, /收到文本参数：400 字符/)
assert.match(run({ probe: TEXT_PROBES.length500 }).state.textContent, /收到文本参数：500 字符/)
assert.match(run({}).state.textContent, /没有收到 probe 文本参数/)
assert.equal(createTextProbeEffect(TEXT_PROBES.quote).params.probe, 'say "hello"')
console.log('PASS: quote, short JSON, 400-char and 500-char probe diagnostics')
