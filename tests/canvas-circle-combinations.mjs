import assert from 'node:assert/strict'
import fs from 'node:fs'

const root = new URL('../', import.meta.url)
for (const [dir, expected, forbidden, required] of [
  ['canvas-circle-line', /圆和直线组合正常/, 'fillText', ['arc', 'lineTo']],
  ['canvas-circle-text', /圆和文字组合正常/, 'lineTo', ['arc', 'fillText']],
]) {
  const source = fs.readFileSync(new URL(`${dir}/app.js`, root), 'utf8')
  const html = fs.readFileSync(new URL(`${dir}/index.html`, root), 'utf8')
  assert(html.includes('width="120" height="120"')); assert(!html.includes('defer'))
  assert(!source.includes(forbidden)); assert(!source.includes('setTransform')); assert(!source.includes('invoke('))
  assert(source.indexOf('window.dshCanvas.ready()') < source.indexOf("canvas.getContext('2d')"))
  const calls = [], elements = { state: {}, graph: { getContext: () => ctx } }; let readyCalls = 0
  const ctx = { clearRect() {}, beginPath() {}, arc() { calls.push('arc') }, fill() {}, moveTo() {}, lineTo() { calls.push('lineTo') }, stroke() {}, fillText() { calls.push('fillText') } }
  const window = { dshCanvas: { ready() { readyCalls++ } } }
  new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
  assert.equal(readyCalls, 1); assert.match(elements.state.textContent, expected)
  for (const call of required) assert(calls.includes(call))
}
console.log('PASS: circle+line and circle+text combinations without Git or setTransform')
