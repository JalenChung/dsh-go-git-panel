import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REPO_URL = 'https://github.com/JalenChung/dsh-go-git-panel'
const NOTICE = '我GGM本是万亿总裁却被奸人所害《重生之我在dsh-go写插件》 请上github给我点颗⭐待重回巅峰！我必重谢之！\n\n当然！若使用过程中遇到任何问题，也欢迎给我提issues😆'
const LINK_LABEL = '给GGM颗⭐'
const DISMISS = '明白了（不再提示）'

function collectStrings(value, out = []) {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out)
  else if (value && typeof value === 'object') for (const item of Object.values(value)) collectStrings(item, out)
  return out
}

function assertNoticeVisible(view) {
  const strings = collectStrings(view)
  assert(strings.includes(NOTICE), 'the requested author notice is shown exactly')
  assert(strings.includes(REPO_URL), 'the repository URL is visible')
  assert(strings.includes(LINK_LABEL), 'the requested link arrow label is visible')
  assert(strings.includes(DISMISS), 'the exact dismiss button is visible')
  assert(strings.includes('notice.open-repo'), 'the repository URL has an open action')
  assert.equal(view.children[0].type, 'callout', 'the original text comes first')
  assert.equal(view.children[0].text, NOTICE)
  assert.equal(view.children[1].type, 'list', 'the repository link comes directly below the text')
  assert.equal(view.children[1].items[0].title, REPO_URL)
  assert.equal(view.children[1].items[0].trailing, LINK_LABEL)
  assert.equal(view.children[1].items[0].action, 'notice.open-repo')
  assert.equal(view.children[2].type, 'actions', 'the dismiss button comes after the link')
}

function assertNoticeHidden(view) {
  const strings = collectStrings(view)
  assert(!strings.includes(NOTICE), 'the author notice is hidden')
  assert(!strings.includes(REPO_URL), 'the repository URL is hidden')
  assert(!strings.includes(LINK_LABEL), 'the link arrow label is hidden')
  assert(!strings.includes('notice.open-repo'), 'the repository action is hidden')
  assert(!strings.includes(DISMISS), 'the dismiss button is hidden too')
}

// A fresh Node process proves that a new engine run reads the persisted setting.
if (process.argv[2] === '--after-restart') {
  const { store } = await import('../lib/state.js')
  const { homeView } = await import('../lib/views.js')
  assert.equal(store.homeNoticeDismissed, true, 'dismissal is loaded from disk')
  assertNoticeHidden(homeView({ sessionId: 'after-restart' }, { locale: 'zh-CN' }))
  console.log('PASS: dismissed notice stays hidden after an engine restart')
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-home-notice-'))
  const repo = path.join(tmp, 'repo')
  try {
    // state.js intentionally uses the user's home. Keep this test's state isolated.
    process.env.HOME = tmp
    const { apply } = await import('../lib/index.js')
    const { ui } = await import('../lib/state.js')
    const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
    const { createTestHost } = await import(path.join(kit, 'testing.js'))
    const host = createTestHost({ dir: root, caps: { app: '2.3.3', locale: 'zh-CN', features: ['hooks'] } })
    apply(host.ctx)

    const firstScope = { sessionId: 'notice-first' }
    const secondScope = { sessionId: 'notice-second' }
    const first = await host.view('home', firstScope)
    assertNoticeVisible(first.view)
    const opened = await host.invoke('home', { scope: firstScope, action: 'notice.open-repo', locale: 'zh-CN', userGesture: true })
    assert.deepEqual(opened.issues, [], 'opening the repository returns a valid native effect')
    assert.deepEqual(opened.effects, [{ type: 'link', url: REPO_URL }], 'clicking the repository link below the text opens the configured HTTPS URL')

    execFileSync('git', ['init', '-b', 'main', repo], { stdio: 'pipe' })
    ui(secondScope).manualRepo = repo
    const configured = await host.view('home', secondScope)
    assertNoticeVisible(configured.view)

    const dismissed = await host.invoke('home', { scope: firstScope, action: 'notice.dismiss', locale: 'zh-CN' })
    assert.deepEqual(dismissed.issues, [], 'dismiss returns valid native effects')
    assert(dismissed.effects.some(effect => effect.type === 'refresh' && effect.id === 'home'), 'dismiss immediately refreshes Home')
    assert.deepEqual(host.violations, [], 'the host accepts the dismiss action')

    assertNoticeHidden((await host.view('home', firstScope)).view)
    assertNoticeHidden((await host.view('home', secondScope)).view)
    const stateFile = path.join(tmp, '.dsh', 'dsh-go', 'git-panel.json')
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).homeNoticeDismissed, true, 'dismissal is written to disk')

    const restarted = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--after-restart', tmp], {
      cwd: root,
      env: { ...process.env, HOME: tmp, DSH_HOME: path.join(tmp, '.dsh') },
      encoding: 'utf8',
    })
    assert.equal(restarted.status, 0, restarted.stderr || restarted.stdout)
    assert.match(restarted.stdout, /PASS: dismissed notice stays hidden after an engine restart/)
    host.dispose()
    console.log('PASS: requested text and star label are exact, repository link is directly below the text and works, and dismissal hides every part across sessions and restarts')
  } finally {
    assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-home-notice-'))
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
