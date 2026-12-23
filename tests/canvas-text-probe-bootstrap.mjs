import assert from 'node:assert/strict'
import fs from 'node:fs'
import { TEXT_PROBES, createTextProbeEffect } from '../lib/text-param-checks.js'

class Window {}
class Document {}
Object.defineProperty(Document.prototype, 'hidden', { get() { return false }, configurable: true })
const source = fs.readFileSync(new URL('../canvas-text-probe/app.js', import.meta.url), 'utf8')
const boot = fs.readFileSync(new URL('./fixtures/canvas-boot.js', import.meta.url), 'utf8')
for (const value of Object.values(TEXT_PROBES)) {
  const elements = { state: {}, detail: {} }, frames = []
  const document = { getElementById: id => elements[id] }
  const window = new Window(); window.DshGoCanvas = { postMessage: raw => frames.push(JSON.parse(raw)) }; window.addEventListener = () => {}
  new Function('window', 'document', 'Window', 'Document', boot)(window, document, Window, Document)
  window.__dshGoCanvas._deliver({ t: 'init', p: { v: 1, locale: 'zh-CN', params: createTextProbeEffect(value).params } })
  new Function('window', 'document', source)(window, document)
  assert.equal(frames.length, 1); assert.equal(frames[0].t, 'ready'); assert.equal(frames[0].height, undefined)
  assert.match(elements.state.textContent, new RegExp(`收到文本参数：${value.length} 字符`))
  if (value === TEXT_PROBES.quote) assert(elements.detail.textContent.includes('say "hello"'))
  if (value === TEXT_PROBES.json) assert(elements.detail.textContent.includes('JSON可解析'))
}
console.log('PASS: official App bootstrap handles quoted text, 20-char JSON and 400/500-char probes')
