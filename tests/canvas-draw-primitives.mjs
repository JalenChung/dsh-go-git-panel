import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-draw-primitives/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-draw-primitives/index.html', import.meta.url), 'utf8')
assert(!html.includes('defer')); assert(!html.includes('Git 参数')); assert(!source.includes('onInit')); assert(!source.includes('invoke('))
assert(!source.includes('ctx.setTransform'))
assert(html.includes('width="120" height="120"'))
assert(source.indexOf('window.dshCanvas.ready()') < source.indexOf("canvas.getContext('2d')"))
function run(ctx) {
  const elements = { state: {}, graph: { getContext: () => ctx } }; let readyCalls = 0
  const window = { dshCanvas: { ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1); return elements
}
const calls = [], texts = []
const ctx = { setTransform(...a) { calls.push(['transform', ...a]) }, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() { calls.push('line') }, stroke() {}, arc() { calls.push('arc') }, fill() {}, fillText(...a) { texts.push(a) } }
assert.match(run(ctx).state.textContent, /120×120 Canvas 圆、直线和文字组合正常/)
assert(!calls.some(c => Array.isArray(c) && c[0] === 'transform')); assert(calls.includes('line')); assert(calls.includes('arc')); assert.equal(texts.length, 2)
assert.match(run(null).state.textContent, /Canvas 2D 上下文不可用/)
console.log('PASS: unscaled text, line and node Canvas primitives without setTransform')
