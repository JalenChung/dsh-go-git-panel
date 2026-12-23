import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-ssh-display-'))
const home = path.join(tmp, 'home')
const sshDir = path.join(home, '.ssh')
fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 })
process.env.HOME = home

const type = 'ssh-ed25519'
const material = 'AAAAC3NzaC1lZDI1NTE5AAAAITestKeyHead0123456789MiddleMustStayHidden0123456789Tail'
const comment = 'private-comment@example.test'
const publicKey = `${type} ${material} ${comment}`
const privateMarker = 'PRIVATE-KEY-CONTENT-MUST-NOT-BE-DISPLAYED'
fs.writeFileSync(path.join(sshDir, 'id_ed25519'), privateMarker, { mode: 0o600 })
fs.writeFileSync(path.join(sshDir, 'id_ed25519.pub'), `${publicKey}\n`, { mode: 0o644 })

const realInterval = globalThis.setInterval
const panels = new Map()
const scope = { sessionId: 'ssh-display-test' }

try {
  globalThis.setInterval = () => 1
  const ssh = await import('../lib/ssh.js')
  const { buildBranchesData } = await import('../lib/data.js')
  const { branchesView } = await import('../lib/views.js')
  const { apply } = await import('../lib/index.js')

  const preview = ssh.maskPublicKey(publicKey)
  assert.equal(preview, `ed25519 ${material.slice(0, 6)}…${material.slice(-6)}`)
  assert.equal(preview.includes('\n'), false)
  assert.equal(preview.includes(comment), false)
  assert.equal(ssh.maskPublicKey(`${type} short comment`), `${type} ••••…••••`)
  assert.equal(ssh.maskPublicKey('not a key'), 'SSH ••••…••••')
  assert.equal(ssh.maskPublicKey(`ecdsa-sha2-nistp256 ${material} comment`), `${material.slice(0, 6)}…${material.slice(-6)}`)

  const data = buildBranchesData(scope, { initial: true })
  assert.equal(data.sshPublicKeyPreview, preview)
  assert.equal(Object.hasOwn(data, 'sshPublicKeyText'), false)
  assert.equal(JSON.stringify(data).includes(publicKey), false, 'full public key must not enter panel data')
  assert.equal(JSON.stringify(data).includes(comment), false, 'public key comment must not enter panel data')
  assert.equal(JSON.stringify(data).includes(privateMarker), false, 'private key content must not enter panel data')

  const view = branchesView(scope, { locale: 'zh-CN' })
  const renderedView = JSON.stringify(view)
  assert.equal(renderedView.includes(publicKey), false, 'full public key must not enter the view')
  assert.match(renderedView, /data\.sshPublicKeyPreview/)
  assert.match(renderedView, /ssh\.copy-public/)
  assert.equal(renderedView.includes('data.sshPublicKeyText'), false)
  const checker = '/root/.dsh/skills/dsh-go-plugin/kit/lib/check.js'
  if (fs.existsSync(checker)) {
    const { checkView } = await import(checker)
    const checked = checkView(view, { budget: 'panel', data, lang: 'zh' })
    assert.equal(checked.ok, true, 'the actual active-key panel view must be renderable')
    assert.deepEqual(checked.issues.filter((issue) => issue.kind === 'broken' || issue.kind === 'fatal'), [])
  }

  apply({
    inject(deps, fn) {
      fn({ dshGo: {
        panel(id, config) { panels.set(id, config) },
        on() {},
        strip() {},
        onEvent() {},
      } })
    },
  })
  const copyResult = panels.get('branches').actions['ssh.copy-public'](scope, { locale: 'zh-CN' })
  assert.equal(copyResult.copy, publicKey, 'copy still returns the complete public key')
  assert.equal(copyResult.toast, '已复制公钥')
  console.log('PASS: one-line public-key preview, no full key/private content in panel data, full-key copy')
} finally {
  globalThis.setInterval = realInterval
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-ssh-display-'))
  fs.rmSync(target, { recursive: true, force: true })
}
