import assert from 'node:assert/strict'
import fs from 'node:fs'

const root = new URL('../', import.meta.url)
const cases = [
  ['canvas-size-draw', /320×180 Canvas 圆形绘制正常/, 'arc', 'fillText'],
  ['canvas-text-draw', /Canvas fillText 正常/, 'fillText', 'lineTo'],
  ['canvas-line-draw', /Canvas 直线绘制正常/, 'lineTo', 'fillText'],
]
for (const [dir, expected, required, forbidden] of cases) {
  const source = fs.readFileSync(new URL(`${dir}/app.js`, root), 'utf8')
  const html = fs.readFileSync(new URL(`${dir}/index.html`, root), 'utf8')
  assert(!html.includes('defer')); assert(!source.includes('onInit')); assert(!source.includes('invoke(')); assert(!source.includes('setTransform'))
  assert(!source.includes(forbidden)); assert(source.includes(required))
  assert(source.indexOf('window.dshCanvas.ready()') < source.indexOf("canvas.getContext('2d')"))
  const calls = [], elements = { state: {}, graph: { getContext: () => ctx } }; let readyCalls = 0
  const ctx = { clearRect() {}, beginPath() {}, arc() { calls.push('arc') }, fill() {}, fillText() { calls.push('text') }, moveTo() {}, lineTo() { calls.push('line') }, stroke() {} }
  const window = { dshCanvas: { ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1); assert.match(elements.state.textContent, expected)
  if (required === 'arc') assert(calls.includes('arc'))
  if (required === 'fillText') assert(calls.includes('text'))
  if (required === 'lineTo') assert(calls.includes('line'))
}
console.log('PASS: isolated Canvas size, fillText and line primitives without Git or setTransform')
