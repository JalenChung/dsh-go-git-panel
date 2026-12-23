import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../canvas-click-draw/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-click-draw/index.html', import.meta.url), 'utf8')
assert(html.includes('<button id="draw" disabled>'))
assert(!html.includes('defer')); assert(!source.includes('setTransform')); assert(!source.includes('invoke(')); assert(!source.includes('queueMicrotask'))
assert(source.indexOf('window.dshCanvas.onInit') < source.indexOf('window.dshCanvas.ready()'))
let init, click, readyCalls = 0
const elements = { state: {}, graph: { getContext: () => ctx }, draw: { disabled: true, addEventListener(type, fn) { if (type === 'click') click = fn } } }
const calls = []
const ctx = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() { calls.push('line') }, stroke() {}, arc() { calls.push('arc') }, fill() {} }
const window = { dshCanvas: { onInit(fn) { init = fn }, ready() { readyCalls++ } } }
new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
assert.equal(readyCalls, 1); assert.equal(calls.length, 0)
init({ params: {} })
assert.equal(elements.draw.disabled, false); assert.equal(calls.length, 0)
assert.match(elements.state.textContent, /请点击绘制/)
click()
assert(calls.includes('line')); assert(calls.includes('arc'))
assert.match(elements.state.textContent, /点击后 Canvas 圆和直线绘制正常/)
console.log('PASS: init enables draw button and explicit click paints circle and line without Git')
