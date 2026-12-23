import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-draw/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-draw/index.html', import.meta.url), 'utf8')
assert(!html.includes('defer'))
assert(!html.includes('params'))
assert.match(html, /<body>[\s\S]*<script src="app\.js"><\/script><\/body>/)
assert(source.indexOf('window.dshCanvas.ready()') < source.indexOf("canvas.getContext('2d')"))
assert(!source.includes('onInit'))
assert(!source.includes('ResizeObserver'))
assert(!source.includes('MutationObserver'))
assert(!source.includes('invoke('))
function run(context) {
  const elements = { state: {}, probe: { getContext: () => context } }
  let readyCalls = 0
  const window = { dshCanvas: { ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1)
  return elements
}
const calls = []
const drawn = run({ fillStyle: '', beginPath() { calls.push('begin') }, arc(...a) { calls.push(['arc', ...a]) }, fill() { calls.push('fill') } })
assert.match(drawn.state.textContent, /2D 绘图 API 正常/)
assert.deepEqual(calls, ['begin', ['arc', 60, 60, 40, 0, Math.PI * 2], 'fill'])
assert.match(run(null).state.textContent, /Canvas 2D 上下文不可用/)
console.log('PASS: minimal native Canvas ready-first circle draw without Git, params, live data or observers')
