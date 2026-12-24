// 聚焦首页提交图与提交差异的最小插件入口。
import * as g from './git.js'
import { buildHomeData, buildDiffData } from './data.js'
import { homeView, diffView } from './views.js'
import { ui, setNote, setManualRepo, repoFor, scopeKey } from './state.js'
import { L, setLocale } from './i18n.js'

export const name = 'dsh-go-git-panel'

const BUILDERS = { home: buildHomeData, diff: buildDiffData }
const VIEWS = { home: homeView, diff: diffView }
const emitters = new Map()

function clipToast(message) {
  return String(message).replace(/\s+/g, ' ').slice(0, 40)
}
const errorToast = message => ({ toast: clipToast(message) })

function needRepo(scope) {
  const p = repoFor(scope)
  return g.isRepo(p) ? p : null
}

function argVal(event, key) {
  const v = event?.value
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const x = v[key]
    if (typeof x === 'string' && x.trim() !== '' && x.trim() !== '__none__') return x.trim()
    if (typeof x === 'number') return String(x)
  }
  return ''
}

function pickedHash(scope, event) {
  return argVal(event, 'hash') || ui(scope).selectedCommit || ''
}

function pushDataAll(scope, caps = null) {
  const emit = emitters.get(scopeKey(scope))
  if (!emit) return
  try { emit(buildHomeData(scope, { caps })) } catch { /* 面板已关闭 */ }
}

function actionsFor(panel) {
  const A = {}
  const on = (id, fn) => { A[id] = fn }

  on('repo.use', (scope, event) => {
    const path = argVal(event, 'path')
    if (!path) return errorToast(L('请先填写仓库路径', 'Enter a repository path first'))
    if (!g.isRepo(path)) return errorToast(L('这个目录不是 Git 仓库', 'This directory is not a Git repository'))
    ui(scope).manualRepo = path
    setManualRepo(path)
    ui(scope).graphShown = 5
    return { toast: L('已打开 Git 仓库', 'Git repository opened'), refresh: 'home' }
  })

  on('graph.more', (scope) => {
    const s = ui(scope)
    if (s.graphShown >= 120) return errorToast(L('已经显示最近 120 条提交', 'Showing the latest 120 commits already'))
    if (!s.graphHasMore) return errorToast(L('没有更多提交', 'No more commits'))
    s.graphShown = Math.min(120, s.graphShown + 5)
    setNote(scope, L('已加载更多提交', 'Loaded more commits'))
    // 立即向打开的面板推送新数据，避免等手动刷新才出现。
    pushDataAll(scope)
    return { toast: L('已加载更多提交', 'Loaded more commits'), refresh: 'home' }
  })

  on('commit.open', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const hash = pickedHash(scope, event)
    if (!hash || !g.commitDetail(p, hash)) return errorToast(L('请先选择提交', 'Select a commit first'))
    ui(scope).selectedCommit = hash
    ui(scope).diff = { kind: 'commit', hash }
    return { open: 'panel:diff' }
  })

  return A
}

function withLocale(actions) {
  const out = {}
  for (const [id, fn] of Object.entries(actions)) {
    out[id] = (scope, event) => {
      setLocale(event?.locale)
      return fn(scope, event)
    }
  }
  return out
}

function makeData(panel) {
  const builder = BUILDERS[panel]
  return (scope, emit, caps) => {
    const key = scopeKey(scope)
    if (panel === 'home') emitters.set(key, emit)
    let first = true
    const tick = () => {
      try { emit(builder(scope, { initial: first, caps })) }
      catch (e) { emit({ errorText: L(`读取提交图失败：${String(e?.message ?? e)}`, `Failed to read graph: ${String(e?.message ?? e)}`).slice(0, 200) }) }
      first = false
    }
    tick()
    const timer = setInterval(tick, 120_000)
    return () => {
      clearInterval(timer)
      if (panel === 'home' && emitters.get(key) === emit) emitters.delete(key)
    }
  }
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.panel('home', {
      view: (scope, caps) => { setLocale(caps?.locale); return VIEWS.home(scope, caps) },
      data: (scope, emit, caps) => { setLocale(caps?.locale); return makeData('home')(scope, emit, caps) },
      actions: withLocale(actionsFor('home')),
    })
    ctx.dshGo.panel('diff', {
      view: (scope, caps) => { setLocale(caps?.locale); return VIEWS.diff(scope, caps) },
      data: (scope, emit, caps) => { setLocale(caps?.locale); return makeData('diff')(scope, emit, caps) },
      actions: withLocale(actionsFor('diff')),
    })
    ctx.dshGo.on('open-repo', () => ({ open: 'panel:home' }))
  })
}
