import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { NativeCore } from '/opt/dsh-go/dsh-go-bridge/lib/native/core.js'
import { createInlineCanvasDataHandler } from '../lib/index.js'
import { effectiveLimits } from '/opt/dsh-go/dsh-go-bridge/lib/native/limits.js'
import { CanvasRoute } from '/opt/dsh-go/dsh-go-bridge/lib/native/canvas-route.js'

// Real installed route/core in an isolated caller context; no live host mutation.
const dir = process.cwd()
const entry = { options: { name: 'dsh-go-git-panel' }, fiber: { uid: 'isolated-canvas-resource-test' } }
entry.fiber.entry = entry
entry.parent = { tree: { ctx: { baseUrl: pathToFileURL(path.join(dir, 'lib/index.js')).href } } }
const ctx = { get(name) {
  if (name === 'loader') return { entries: () => [entry] }
  if (name === 'pluginPackages') return { packageOf: () => ({ name: 'dsh-go-git-panel', dir, manifestPath: path.join(dir, 'package.json') }) }
  if (name === 'clientModules') return { graph: () => ({ rev: 'isolated-test' }) }
}, logger: { warn() {} } }
const core = new NativeCore(ctx, effectiveLimits({}), '0.5.0', { storageRoot: path.join(os.tmpdir(), 'git-panel-canvas-route-test') })
const caller = { fiber: entry.fiber, effect(fn) { return fn() } }
const scoped = Object.create(core.service, { ctx: { value: caller } })
const sendJson = (res, status, body, headers) => { res.status = status; res.body = Buffer.from(JSON.stringify(body)); res.headers = headers }
const route = new CanvasRoute(core, { fail: (status, code, message) => { throw new Error(`${status} ${code} ${message}`) }, sendJson })
async function get(id, file) {
  const res = { writeHead(status, headers) { this.status = status; this.headers = headers }, end(body) { this.body = body || Buffer.alloc(0) } }
  await route.handle({ method: 'GET' }, res, 'dsh-go-git-panel', [id, file])
  return res
}
try {
  scoped.canvas('click-draw-check', {})
  scoped.canvas('inline-graph', { data: createInlineCanvasDataHandler(), actions: {} })
  const manifest = await get('click-draw-check', '_manifest')
  assert.equal(manifest.status, 200)
  assert.deepEqual(JSON.parse(manifest.body).files.map(f => f.path).sort(), ['app.js', 'index.html'])
  const html = await get('click-draw-check', 'index.html')
  assert.equal(html.status, 200)
  assert.equal(html.headers['content-type'], 'text/html; charset=utf-8')
  assert.match(html.body.toString(), /<body>[\s\S]*<script src="app\.js"><\/script><\/body>/)
  assert(!html.body.toString().includes('defer'))
  assert(html.body.toString().includes('<canvas'))
  const row = core.contributions({ versions: [1], app: '2.2.0', locale: 'zh-CN', features: ['canvas', 'hooks'], key: 'isolated-test' }).plugins.find(p => p.pkg === 'dsh-go-git-panel')
  assert.equal(row.contributes.canvases.find(c => c.id === 'inline-graph').live, true)
  assert.equal(row.contributes.canvases.find(c => c.id === 'inline-graph').title, '满宽提交图')
  assert(!row.issues.some(i => i.code === 'undeclared'))
  assert.equal(row.contributes.canvases.find(c => c.id === 'click-draw-check').live, false)
  assert.equal(row.contributes.canvases.find(c => c.id === 'click-draw-check').title, '点击绘制自检')
  const dataHtml = await get('inline-graph', 'index.html')
  assert.equal(dataHtml.status, 200)
  assert(dataHtml.body.toString().includes('<div id="images"'))
  assert(dataHtml.body.toString().includes('满宽提交图'))
  const dataManifest = await get('inline-graph', '_manifest')
  assert.deepEqual(JSON.parse(dataManifest.body).files.map(f => f.path).sort(), ['host.js', 'index.html', 'inline.js', 'style.css'])
  const dataJs = await get('inline-graph', 'inline.js')
  assert.equal(dataJs.status, 200)
  assert.equal(dataJs.headers['content-type'], 'text/javascript; charset=utf-8')
  assert(dataJs.body.toString().includes('canvas.commit.open'))
  assert(dataJs.body.toString().includes('commit-image'))
  assert.equal(dataJs.body.toString(), fs.readFileSync(path.join(dir, 'canvas-inline-graph/inline.js'), 'utf8'))
  assert(!dataJs.body.toString().includes('innerHTML'))
  assert(dataJs.body.toString().includes("dispatch('canvas.commit.open'") || dataJs.body.toString().includes("dispatch('canvas.commit.open',"))
  assert(dataJs.body.toString().includes('replaceChildren'))
  assert(!dataJs.body.toString().includes('setTransform'))
  const js = await get('click-draw-check', 'app.js')
  assert.equal(js.status, 200)
  assert.equal(js.headers['content-type'], 'text/javascript; charset=utf-8')
  assert.equal(js.body.toString(), fs.readFileSync(path.join(dir, 'canvas-click-draw/app.js'), 'utf8'))
  assert(js.body.toString().includes('window.dshCanvas.ready()'))
  assert(js.body.toString().indexOf('window.dshCanvas.onInit') < js.body.toString().indexOf('window.dshCanvas.ready()'))
  assert(js.body.toString().includes("addEventListener('click', draw)"))
  assert(!js.body.toString().includes('GitGraphCanvas'))
  assert(!js.body.toString().includes('invoke('))
  console.log('PASS: installed CanvasRoute serves official body-classic HTML, app.js and correct manifest/MIME')
} finally { core.dispose() }
