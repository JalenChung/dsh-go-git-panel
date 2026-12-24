import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'

const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-tags-no-delete-'))
const repo = path.join(tmp, 'repo')
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
try {
  fs.mkdirSync(repo)
  git('init', '-b', 'main')
  git('config', 'user.name', 'Tag Test')
  git('config', 'user.email', 'tag@example.test')
  fs.writeFileSync(path.join(repo, 'main.txt'), 'base\n')
  git('add', 'main.txt')
  git('commit', '-m', 'base')
  git('tag', 'v1.0.0')
  const scope = { sessionId: 'tags-no-delete' }
  ui(scope).manualRepo = repo
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', features: ['hooks', 'canvas', 'open-params'] } })
  apply(host.ctx)
  const view = await host.view('changes', scope)
  const serialized = JSON.stringify(view)
  assert(!serialized.includes('tag.delete'), 'tag delete action is absent')
  assert(!serialized.includes('点按标签可删除'), 'tag delete hint is absent')
  assert(!serialized.includes('Tap a tag to delete'), 'English tag delete hint is absent')
  assert(serialized.includes('在当前提交打标签'), 'tag creation remains available')
  assert(serialized.includes('v1.0.0'), 'existing tags remain visible')
  const data = await host.view('changes', scope)
  assert.deepEqual((data.issues ?? []).filter(i => i.severity === 'error'), [])
  host.dispose()
  assert.equal(execFileSync('git', ['tag', '--list'], { cwd: repo, encoding: 'utf8' }).trim(), 'v1.0.0')
  console.log('PASS: tags remain visible and creatable without any delete-tag action or hint')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-tags-no-delete-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
