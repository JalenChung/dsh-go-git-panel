import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-draw-primitives/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-draw-primitives/index.html', import.meta.url), 'utf8')
assert(!html.includes('defer')); assert(!html.includes('Git 参数')); assert(!source.includes('onInit')); assert(!source.includes('invoke('))
assert(source.indexOf('window.dshCanvas.ready()') < source.indexOf("canvas.getContext('2d')"))
function run(ctx) {
  const elements = { state: {}, graph: { getContext: () => ctx } }; let readyCalls = 0
  const window = { dshCanvas: { ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1); return elements
}
const calls = [], texts = []
const ctx = { setTransform(...a) { calls.push(['transform', ...a]) }, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() { calls.push('line') }, stroke() {}, arc() { calls.push('arc') }, fill() {}, fillText(...a) { texts.push(a) } }
assert.match(run(ctx).state.textContent, /文字、直线和节点绘制正常/)
assert.deepEqual(calls[0], ['transform', 2, 0, 0, 2, 0, 0]); assert(calls.includes('line')); assert(calls.includes('arc')); assert.equal(texts.length, 2)
assert.match(run(null).state.textContent, /Canvas 2D 上下文不可用/)
console.log('PASS: graph-equivalent 2x transform, text, line and node Canvas primitives')
