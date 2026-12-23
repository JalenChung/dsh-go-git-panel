import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { NativeCore } from '/opt/dsh-go/dsh-go-bridge/lib/native/core.js'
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
  scoped.canvas('param-check', {})
  scoped.canvas('param-graph', {})
  const manifest = await get('param-check', '_manifest')
  assert.equal(manifest.status, 200)
  assert.deepEqual(JSON.parse(manifest.body).files.map(f => f.path).sort(), ['app.js', 'index.html'])
  const html = await get('param-check', 'index.html')
  assert.equal(html.status, 200)
  assert.equal(html.headers['content-type'], 'text/html; charset=utf-8')
  assert.match(html.body.toString(), /<body>[\s\S]*<script src="app\.js"><\/script><\/body>/)
  assert(!html.body.toString().includes('defer'))
  assert(!html.body.toString().includes('<canvas'))
  const row = core.contributions({ versions: [1], app: '2.2.0', locale: 'zh-CN', features: ['canvas', 'hooks'], key: 'isolated-test' }).plugins.find(p => p.pkg === 'dsh-go-git-panel')
  assert.equal(row.contributes.canvases.find(c => c.id === 'param-graph').live, false)
  assert.equal(row.contributes.canvases.find(c => c.id === 'param-graph').title, '参数提交图')
  assert.equal(row.contributes.canvases.find(c => c.id === 'param-check').live, false)
  assert.equal(row.contributes.canvases.find(c => c.id === 'param-check').title, '原生参数自检')
  const paramHtml = await get('param-check', 'index.html')
  assert.equal(paramHtml.status, 200)
  assert(!paramHtml.body.toString().includes('<canvas'))
  const graphHtml = await get('param-graph', 'index.html')
  assert.equal(graphHtml.status, 200)
  assert(graphHtml.body.toString().includes('<canvas'))
  const graphManifest = await get('param-graph', '_manifest')
  assert.deepEqual(JSON.parse(graphManifest.body).files.map(f => f.path).sort(), ['app.js', 'index.html', 'style.css'])
  const graphJs = await get('param-graph', 'app.js')
  assert.equal(graphJs.status, 200)
  assert.equal(graphJs.headers['content-type'], 'text/javascript; charset=utf-8')
  assert(graphJs.body.toString().includes('host.ready()'))
  assert(graphJs.body.toString().indexOf('host.onInit') < graphJs.body.toString().indexOf('host.ready()'))
  const graphStyle = await get('param-graph', 'style.css')
  assert.equal(graphStyle.status, 200)
  assert.equal(graphStyle.headers['content-type'], 'text/css; charset=utf-8')
  assert(graphStyle.body.toString().includes('max-height:280px'))
  const js = await get('param-check', 'app.js')
  assert.equal(js.status, 200)
  assert.equal(js.headers['content-type'], 'text/javascript; charset=utf-8')
  assert.equal(js.body.toString(), fs.readFileSync(path.join(dir, 'canvas-param/app.js'), 'utf8'))
  assert(js.body.toString().includes('host.onInit'))
  assert(js.body.toString().includes('host.ready()'))
  assert(js.body.toString().indexOf('host.onInit') < js.body.toString().indexOf('host.ready()'))
  assert(!js.body.toString().includes('GitGraphCanvas'))
  assert(!js.body.toString().includes('invoke('))
  console.log('PASS: installed CanvasRoute serves official body-classic HTML, app.js and correct manifest/MIME')
} finally { core.dispose() }
