// local-git-panel：dsh-go 原生 Git 面板。
// 面板结构来自 lib/views.js，数据来自 lib/data.js，git 命令来自 lib/git.js。
// 慢操作（联网 / 大仓库）用 pending + 延后结果；快操作直接返回效果。
// 文案跟随 App 语言：视图 / 数据 / 动作 / 状态条入口都会先 setLocale。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as g from './git.js'
import * as ssh from './ssh.js'
import * as token from './token.js'
import { buildHomeData, buildBranchesData, buildChangesData, buildDiffData, listedChangePaths, normalizePicks, ALL_PICK } from './data.js'
import { homeView, branchesView, changesView, diffView } from './views.js'
import { store, ui, setError, setNote, setManualRepo, repoFor, scopeKey, sessionWorkspace } from './state.js'
import { L, setLocale } from './i18n.js'
import { createCompletionTracker } from './refresh-events.js'
import { createRefreshTrace } from './refresh-trace.js'
import { canvasRepositoryData, CANVAS_LIMIT, CANVAS_BATCH } from './canvas-data.js'
import { inlineGraphCanvasData, INLINE_CANVAS_LIMIT, INLINE_CANVAS_BATCH } from './inline-canvas-data.js'
import { createProbeGraphEffect } from './probe-param-graph.js'
import { fileURLToPath } from 'node:url'

// 显式放置 .git/refresh-debug 才启用；该标记不进入提交或发布包。
const refreshTrace = createRefreshTrace(fs.existsSync(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), '.git', 'refresh-debug')))

export const name = 'dsh-go-git-panel'

const BUILDERS = { home: buildHomeData, branches: buildBranchesData, changes: buildChangesData, diff: buildDiffData }

function clipToast(msg) {
  return String(msg).replace(/\s+/g, ' ').slice(0, 40)
}

// 宿主没有错误确认弹窗：失败使用原生短提示，不写入页面顶部。
const errorToast = (message) => ({ toast: clipToast(message) })

// 失败时的指引：区分「历史不相关 → 去历史冲突处理」和「文件冲突 → 改文件」。
// 返回 null 表示不是这两类，按普通报错显示原文。
function failHint(r) {
  const t = `${r?.stderr ?? ''}${r?.stdout ?? ''}`
  if (/unrelated histories/i.test(t)) {
    return { toast: L('历史不相关：到「更多」的冲突处理选择处理方式', 'Unrelated histories: choose an option under "More"'), unrelated: true }
  }
  if (/conflict/i.test(t)) {
    return { toast: L('出现冲突：请点开冲突文件解决后提交', 'Conflicts found: open the conflicted files, fix them, then commit') }
  }
  if (/host key verification failed/i.test(t)) {
    return { toast: L('主机指纹未确认：到仓库设置测试 SSH', 'Host key unverified: test SSH in repo settings') }
  }
  if (/permission denied \(publickey\)/i.test(t)) {
    return { toast: L('SSH 认证失败：到仓库设置检查公钥', 'SSH auth failed: check the key in repo settings') }
  }
  if (/authentication failed|could not read username/i.test(t)) {
    return { toast: L('HTTPS 认证失败：到仓库设置 Token 页保存 Token', 'HTTPS auth failed: set a token in repo settings') }
  }
  return null
}

function needRepo(scope) {
  const p = repoFor(scope); return g.isRepo(p) ? p : null
}

// 当前生效的远程名（配置过的第一个远程，默认 origin）。
function remoteName(p) {
  const rem = g.remotes(p)
  return rem.length ? rem[0].name : 'origin'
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

// 文件路径：按钮用 args.path，小胶囊（chips）用 value 传。
function pickPath(event) {
  const raw = event?.value
  return argVal(event, 'path') || argVal(event, 'value') || (typeof raw === 'string' ? raw.trim() : '')
}

// 复选框（options 多选）回调里勾选的文件。
// App 发的集合字段名不完全确定（value / values / 条目可能是字符串或 {label,value}），
// 这里把能认的形态都认掉；完全认不出时保持原勾选，绝不误清。
function pickSelection(event) {
  const raw = event?.value
  const one = (x) => {
    if (typeof x === 'string') return x
    if (x && typeof x === 'object') {
      if (typeof x.value === 'string') return x.value
      if (typeof x.label === 'string') return x.label
    }
    return ''
  }
  let items = null
  if (Array.isArray(raw)) items = raw
  else if (raw && typeof raw === 'object') {
    const v = raw.values ?? raw.value ?? raw.selection ?? raw.selected
    if (Array.isArray(v)) items = v
    else if (typeof v === 'string' && v !== '') items = [v]
    else if (v && typeof v === 'object') items = [v]
    else if (v === null || (Array.isArray(v) && v.length === 0)) items = []
  } else if (typeof raw === 'string' && raw !== '') items = [raw]
  if (items === null) return null // 认不出的形态：不动现有勾选
  return items.map(one).filter((x) => x && x !== '__none__')
}

// 「暂存所选 / 取消暂存所选 / 看差异」拿到勾选文件：
// 优先按钮 args（绑定 data.changePicks / data.stagedPicks），再退回会话状态。
function pickedFiles(scope, event, key = 'picks') {
  const v = event?.value
  const list = (Array.isArray(v?.files) ? v.files : null) ?? ui(scope)[key] ?? []
  return list.filter((x) => typeof x === 'string' && x && x !== '__none__' && x !== ALL_PICK)
}

// 勾选变化：兼容列表末项「全选」伪条目（勾上 = 全选，取消 = 清空），
// 规范化后整包回写，条目与按钮文字一起更新。
function applyPick(scope, event, side) {
  const sel = pickSelection(event)
  if (sel === null) return {} // 认不出回调形态时保持现状，不把勾选清掉
  const key = side === 'staged' ? 'picksStaged' : 'picks'
  const prev = ui(scope)[key] ?? []
  const p = needRepo(scope)
  const shown = p ? listedChangePaths(p, side) : []
  const hasAll = sel.includes(ALL_PICK)
  const hadAll = prev.includes(ALL_PICK)
  let files
  if (hasAll && !hadAll) files = shown // 刚勾「全选」→ 全部勾上
  else if (!hasAll && hadAll) files = [] // 刚取消「全选」→ 清空
  else files = sel // 普通勾选变动
  ui(scope)[key] = normalizePicks(shown, files)
  return { patch: buildChangesData(scope) }
}

// 直接返回：动作 + 数据刷新。refresh 让面板重建结构（错误提示、详情区等）。
function direct(scope, panel, opLabel, run, opts = {}) {
  if (!needRepo(scope)) {
    return errorToast(L('还没有选择仓库', 'No repository selected'))
  }
  const builder = BUILDERS[panel]
  let r
  try {
    r = run()
  } catch (e) {
    r = { ok: false, stderr: String(e?.message ?? e) }
  }
  if (r && r.ok) {
    setNote(scope, opts.note ?? L(`${opLabel}完成`, `${opLabel} done`))
    refreshRepository(scope) // 打开的其他面板和状态条也立刻刷新
    return {
      ...(opts.effects ?? {}),
      toast: clipToast(opts.toast ?? L(`${opLabel}成功`, `${opLabel} succeeded`)),
      patch: { ...builder(scope), ...(opts.patchExtra ?? {}) },
      refresh: true,
    }
  }
  const msg = g.humanError(opLabel, r ?? { stderr: '' })
  setError(scope, opLabel, msg)
  const hint = failHint(r)
  if (hint?.unrelated) ui(scope).unrelatedHistories = true // 让「历史冲突处理」自动展开
  refreshRepository(scope)
  return {
    ...(opts.effects ?? {}),
    ...errorToast(hint ? hint.toast : msg),
    patch: builder(scope),
    refresh: true,
  }
}

// 延后返回：先给 pending，git 跑完再推结果（只支持 insert/copy/toast/patch）。
function deferred(scope, panel, label, opLabel, run) {
  const builder = BUILDERS[panel]
  return {
    pending: { label, timeoutMs: 60_000 },
    result: async (signal) => {
      let r
      try {
        if (signal?.aborted) return { toast: L('已取消', 'Cancelled') }
        r = run()
      } catch (e) {
        r = { ok: false, stderr: String(e?.message ?? e) }
      }
      refreshRepository(scope) // 慢操作完成后，立即刷新所有打开的面板和状态条
      if (r && r.ok) {
        setNote(scope, r.note ?? L(`${opLabel}完成`, `${opLabel} done`))
        return { toast: clipToast(r.note ?? L(`${opLabel}完成`, `${opLabel} done`)), patch: builder(scope) }
      }
      const msg = g.humanError(opLabel, r ?? { stderr: '' })
      setError(scope, opLabel, msg)
      const hint = failHint(r)
      if (hint?.unrelated) ui(scope).unrelatedHistories = true
      return {
        ...errorToast(hint ? hint.toast : msg),
        patch: builder(scope),
      }
    },
  }
}

// 首页设置区（初始化 / SSH / Token 目标）的统一返回：更新提示、数据和视图。
function finishSetup(scope, opLabel, result, opts = {}) {
  const ok = result?.ok === true
  const message = result?.message
    || (ok ? L(`${opLabel}完成`, `${opLabel} done`) : L(`${opLabel}失败`, `${opLabel} failed`))
  if (ok) setNote(scope, message)
  else setError(scope, opLabel, message)
  refreshRepository(scope)
  return {
    ...(ok ? { toast: clipToast(message) } : errorToast(message)),
    patch: { ...buildBranchesData(scope), ...(opts.patchExtra ?? {}) },
    refresh: true,
  }
}

// 把界面输入（支持 ~ 和相对路径）解析成绝对路径；不创建目录。
function resolveInitPath(input) {
  let value = String(input ?? '').trim()
  if (!value) return ''
  if (value === '~') value = os.homedir()
  else if (value.startsWith('~/')) value = path.join(os.homedir(), value.slice(2))
  if (!path.isAbsolute(value)) {
    const base = fs.existsSync('/sdcard/projects') ? '/sdcard/projects' : path.join(os.homedir(), 'workspace')
    value = path.join(base, value)
  }
  return path.resolve(value)
}

// Token 目标：界面显式设定的 > 当前 HTTPS 远端 > 仅有一条已存凭据。
// 返回不含 token，只用于选择主机和用户名。
function resolveTokenTarget(scope, remote = '') {
  const tokens = token.listTokens()
  const state = ui(scope).tokenTarget
  if (state && typeof state.host === 'string' && state.host.trim() !== '') {
    const host = state.host.trim().toLowerCase()
    const user = String(state.user ?? '').trim()
      || tokens.find((it) => it.host === host)?.user
      || ''
    if (host && user) return { host, user, tokens }
  }
  const parsed = remote ? ssh.parseRemote(remote) : null
  if (parsed?.scheme === 'https' && parsed.host) {
    const host = `${parsed.host}${parsed.port ? `:${parsed.port}` : ''}`
    const user = parsed.user || tokens.find((it) => it.host === host)?.user || ''
    if (user) return { host, user, tokens }
  }
  if (tokens.length === 1) return { ...tokens[0], tokens }
  return { host: '', user: '', tokens }
}

// 斜杠命令 /git-token：从剪贴板读取 token，不把 token 放进状态或视图。
function saveTokenFromClipboard(scope, event) {
  const clipboard = String(scope?.clipboard ?? event?.context?.clipboard ?? '').trim()
  const opLabel = L('保存 Token', 'Save token')
  if (!clipboard) {
    const message = L('剪贴板里没有文字', 'The clipboard has no text')
    setError(scope, opLabel, message)
    return { ...errorToast(message), refresh: 'home' }
  }
  const p = repoFor(scope)
  const remote = p && g.isRepo(p) ? (g.remotes(p)[0]?.url ?? '') : ''
  const target = resolveTokenTarget(scope, remote)
  if (!target.host || !target.user) {
    const message = L('先在首页 Token 区设置主机和用户名', 'Set the token host and username on Home first')
    setError(scope, opLabel, message)
    return { ...errorToast(message), refresh: 'home' }
  }
  const r = token.saveToken(target.host, target.user, clipboard)
  if (r.ok) {
    ui(scope).tokenTarget = { host: target.host, user: target.user }
    setNote(scope, r.message)
  } else {
    setError(scope, opLabel, r.message)
  }
    return { ...errorToast(r.message), refresh: 'home' }
}

function setTokenTarget(scope, event) {
  const opLabel = L('设置 Token 目标', 'Set token target')
  const target = token.normalizeTarget(argVal(event, 'host'), argVal(event, 'user'))
  if (!target.ok) return finishSetup(scope, opLabel, target)
  ui(scope).tokenTarget = { host: target.host, user: target.user }
  return finishSetup(scope, opLabel, {
    ok: true,
    message: L(`Token 目标已设为 ${target.host} / ${target.user}`, `Token target set to ${target.host} / ${target.user}`),
  }, {
    patchExtra: { tokenHostInput: target.host, tokenUserInput: target.user },
  })
}

function gitOp(scope, panel, opLabel, args, opts = {}) {
  const p = needRepo(scope)
  if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
  const run = () => {
    const r = g.runGit(p, args, opts.timeout ?? 30000)
    return r.ok ? { ok: true, note: opts.toast } : r
  }
  return opts.slow
    ? deferred(scope, panel, opts.label ?? L('正在处理…', 'Working…'), opLabel, run)
    : direct(scope, panel, opLabel, run, opts)
}

// HTML 小应用不能直接读取 Git；将生成指令放入输入框，由用户发送后生成快照。
function askHtmlGraph(scope) {
  const p = needRepo(scope)
  if (!p) return errorToast(L('请先选择 Git 仓库', 'Select a Git repository first'))
  const prompt = L(
    `请为 Git 仓库 ${p} 在对话里生成 HTML/Canvas 提交图。使用本插件的 scripts/export-commit-graph.mjs --reply，读取真实历史，并用 dsh-app 围栏回复可运行的小应用，不要生成 PNG。`,
    `Generate an HTML/Canvas commit graph in chat for Git repository ${p}. Use this plugin's scripts/export-commit-graph.mjs --reply, read real history, and reply with a runnable dsh-app mini app. Do not generate PNG.`,
  ).slice(0, 1900)
  return { insert: prompt, toast: L('生成指令已放入输入框，请发送', 'Prompt inserted; send it to generate the graph') }
}

// ── 各面板的动作表 ────────────────────────────────────────────────────
function actionsFor(panel) {
  const A = {}
  const on = (id, fn) => { A[id] = fn }

  on('html-graph.ask', (scope) => askHtmlGraph(scope))
  on('canvas-click-draw.check', () => ({ type: 'open', page: 'canvas:click-draw-check' }))
  on('canvas-probe-graph.open', (scope) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('请先选择 Git 仓库', 'Select a Git repository first'))
    try { return createProbeGraphEffect(p, { scope: 'all', offset: 0, limit: 2 }, 'probe-graph') }
    catch (e) { return errorToast(L('生成提交图失败：', 'Could not build commit graph: ') + String(e?.message ?? e)) }
  })
  on('inline-graph.open', (scope) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('请先选择 Git 仓库', 'Select a Git repository first'))
    ui(scope).inlineShown = ui(scope).inlineShown ?? INLINE_CANVAS_BATCH
    return { type: 'open', page: 'canvas:inline-graph' }
  })
  on('inline-graph.refresh', (scope) => {
    refreshRepository(scope)
    return { toast: L('已刷新满宽提交图', 'Full-width commit graph refreshed') }
  })
  on('inline-graph.more', (scope) => {
    const s = ui(scope)
    if ((s.inlineShown ?? INLINE_CANVAS_BATCH) >= INLINE_CANVAS_LIMIT) {
      return errorToast(L('已经显示最近 120 条提交', 'Showing the latest 120 commits already'))
    }
    s.inlineShown = Math.min(INLINE_CANVAS_LIMIT, (s.inlineShown ?? INLINE_CANVAS_BATCH) + INLINE_CANVAS_BATCH)
    refreshRepository(scope)
    return { toast: L('已加载更多提交', 'Loaded more commits') }
  })
  on('inline-graph.scope', (scope, event) => {
    const s = ui(scope)
    const next = argVal(event, 'scope')
    s.inlineScope = next === 'branch' ? 'branch' : 'all'
    s.inlineShown = INLINE_CANVAS_BATCH
    refreshRepository(scope)
    return { toast: s.inlineScope === 'all' ? L('显示全部提交', 'Showing all commits') : L('只看当前分支', 'Current branch only') }
  })
  // 页面跳转：首页的「分支操作」「Changes」入口用它打开子页面。
  on('nav.open', (scope, event) => {
    const to = argVal(event, 'to')
    if (!['home', 'branches', 'changes', 'diff'].includes(to)) return {}
    return { open: `panel:${to}` }
  })

  // 提交身份：点「修改身份」展开编辑区（输入框 + 全局开关 + 保存按钮）
  on('identity.edit', (scope) => {
    ui(scope).editIdentity = true
    return { refresh: true }
  })
  // 提交身份：git config user.name / user.email（默认当前仓库，可勾选全局）
  on('cfg.save', (scope, event) => {
    const name = argVal(event, 'name')
    const email = argVal(event, 'email')
    const global = event?.value?.global === true || event?.value?.global === 'true'
    if (!name && !email) return errorToast(L('请先填写姓名或邮箱', 'Enter a name or email first'))
    const target = global ? undefined : needRepo(scope)
    if (!global && !target) return errorToast(L('请先选仓库，或勾选全局配置', 'Select a repository first, or check global config'))
    const flag = global ? '--global' : '--local'
    let r = { ok: true }
    try {
      if (name) r = g.runGit(target, ['config', flag, 'user.name', name], 10000)
      if (r.ok && email) r = g.runGit(target, ['config', flag, 'user.email', email], 10000)
    } catch (e) {
      r = { ok: false, stderr: String(e?.message ?? e) }
    }
    if (r.ok) {
      ui(scope).editIdentity = false // 保存成功，编辑区收回
      const saved = global ? L('已保存全局提交身份', 'Global identity saved') : L('已保存本仓库提交身份', 'Repository identity saved')
      setNote(scope, saved)
      return { toast: saved, patch: BUILDERS[panel](scope), refresh: true }
    }
    const msg = g.humanError(L('保存身份', 'Save identity'), r)
    setError(scope, L('保存身份', 'Save identity'), msg)
    return { ...errorToast(msg), patch: BUILDERS[panel](scope), refresh: true }
  })

  // 仓库选择 / 克隆
  on('repo.use', (scope, event) => {
    const p = argVal(event, 'path')
    if (!p) return errorToast(L('请先输入仓库路径', 'Enter a repository path first'))
    if (!g.isRepo(p)) return errorToast(L('这个目录不是 Git 仓库', 'This directory is not a Git repository'))
    setManualRepo(scope, p)
    ui(scope).selectedCommit = null
    ui(scope).diff = null
    ui(scope).graphShown = 5
    ui(scope).editLocalRepo = false
    setNote(scope, L('已打开仓库', 'Repository opened'))
    pushStrip(scope)
    return { toast: L(`已打开 ${path.basename(p)}`, `Opened ${path.basename(p)}`), patch: BUILDERS[panel](scope), refresh: true }
  })
  on('repo.clone', (scope, event) => {
    const url = argVal(event, 'url')
    if (!url) return errorToast(L('请先填写仓库地址', 'Enter a repository URL first'))
    const base = fs.existsSync('/sdcard/projects') ? '/sdcard/projects' : path.join(os.homedir(), 'workspace')
    const dir = argVal(event, 'dir') || path.basename(url).replace(/\.git$/, '') || 'repo'
    const target = path.isAbsolute(dir) ? dir : path.join(base, dir)
    return deferred(scope, panel, L('正在克隆…', 'Cloning…'), L('克隆', 'Clone'), () => {
      const r = g.runGit(undefined, ['clone', url, target], 300000)
      return r.ok
        ? { ok: true, note: L(`克隆完成：${path.basename(target)}，点按列表打开`, `Cloned: ${path.basename(target)}, tap the list to open`) }
        : r
    })
  })

  // 仓库：点「修改」展开本地 / 远端地址的编辑
  on('repo.edit-local', (scope) => {
    ui(scope).editLocalRepo = true
    return { refresh: true }
  })
  on('repo.edit-remote', (scope) => {
    ui(scope).editRemoteRepo = true
    return { refresh: true }
  })
  on('repo.save-remote', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const url = (argVal(event, 'url') || argVal(event, 'value')).trim()
    if (!url) return errorToast(L('请先填写远端地址', 'Enter a remote URL first'))
    // 只收 http(s) / ssh 两种方式（ssh 含 git@主机:路径 简写）。
    if (!/^(https?:\/\/\S+|ssh:\/\/\S+|git@\S+:\S+)$/i.test(url)) {
      return errorToast(L('地址要是 http(s):// 或 ssh:// 或 git@主机:路径 格式', 'URL must be http(s)://, ssh:// or git@host:path'))
    }
    return direct(scope, panel, L('修改远端', 'Update remote'), () => {
      const name = remoteName(p)
      let r = g.runGit(p, ['remote', 'add', name, url], 15000)
      if (!r.ok) r = g.runGit(p, ['remote', 'set-url', name, url], 15000)
      // 推送地址也显式设成同一个，保证推送（拉取同理）用的就是这里填的地址。
      if (r.ok) r = g.runGit(p, ['remote', 'set-url', '--push', name, url], 15000)
      if (r.ok) {
        ui(scope).editRemoteRepo = false
        // 后台自动抓取一次，让「∨ 远端待拉取」等数字马上有依据；
        // 抓取完成立刻推一次数据（同步等会超过按钮 3 秒返回时限）。
        g.runGitAsync(p, ['fetch', '--all', '--prune'], 60000, () => refreshRepository(scope))
      }
      return r
    }, { toast: L('已更新远端地址，正在抓取远程', 'Remote URL updated, fetching…') })
  })

  // ── 首页底部：初始化 Git ──────────────────────────────────────────
  on('init.do', (scope, event) => {
    const opLabel = L('初始化 Git', 'Initialize Git')
    const raw = argVal(event, 'path') || sessionWorkspace(scope) || ''
    if (!raw) return finishSetup(scope, opLabel, { ok: false, message: L('请填写目录', 'Enter a directory') })
    const target = resolveInitPath(raw)
    let stat
    try { stat = fs.statSync(target) } catch {
      return finishSetup(scope, opLabel, { ok: false, message: L('这个目录不存在', 'This directory does not exist') })
    }
    if (!stat.isDirectory()) {
      return finishSetup(scope, opLabel, { ok: false, message: L('这个路径不是目录', 'This path is not a directory') })
    }
    let real = target
    try { real = fs.realpathSync(target) } catch { /* 保留原路径 */ }
    const branch = (argVal(event, 'branch') || g.defaultInitBranch()).trim()
    if (!g.validBranchName(branch)) {
      return finishSetup(scope, opLabel, { ok: false, message: L('分支名不正确', 'Invalid branch name') })
    }
    if (real === path.parse(real).root || real === os.homedir() || real === '/sdcard' || real === '/storage/emulated/0') {
      return finishSetup(scope, opLabel, {
        ok: false,
        message: L('不能初始化系统根目录、主目录或共享存储根目录，请选项目目录', 'Refusing the system root, home directory, or shared-storage root; choose a project directory'),
      })
    }
    const top = g.repoTop(real)
    if (top) {
      const message = top === real
        ? L('这个目录已经是 Git 仓库', 'This directory is already a Git repository')
        : L('这个目录位于已有仓库内，不能创建嵌套仓库', 'This directory is inside an existing repository; nested repositories are not created')
      return finishSetup(scope, opLabel, { ok: false, message })
    }
    const r = g.runGit(real, ['init', '-b', branch], 20000)
    if (!r.ok) return finishSetup(scope, opLabel, { ok: false, message: g.humanError(opLabel, r) })

    setManualRepo(scope, real)
    const s = ui(scope)
    s.selectedCommit = null
    s.diff = null
    s.graphShown = 5
    s.editLocalRepo = false
    s.editRemoteRepo = false
    s.unrelatedHistories = false
    s.picks = []
    s.picksStaged = []
    const result = finishSetup(scope, opLabel, {
      ok: true,
      message: L(`已初始化 ${path.basename(real)}（${branch}）`, `Initialized ${path.basename(real)} (${branch})`),
    })
    pushStrip(scope)
    return result
  })

  // ── 首页底部：SSH 密钥 ───────────────────────────────────────────
  on('ssh.generate', (scope) => finishSetup(scope, L('生成 SSH 密钥', 'Generate SSH key'), ssh.generateSshKey()))
  on('ssh.use', (scope, event) => finishSetup(
    scope,
    L('使用 SSH 密钥', 'Use SSH key'),
    ssh.useSshKey(argVal(event, 'path')),
  ))
  on('ssh.copy-public', (scope) => {
    const key = ssh.activeKeyInfo()
    if (!key) return errorToast(L('还没有可用的 SSH 密钥', 'No SSH key is available'))
    return { copy: key.publicKey, toast: L('已复制公钥', 'Public key copied') }
  })
  on('ssh.copy-install', () => ({
    copy: ssh.installCommand,
    toast: L('已复制安装命令', 'Install command copied'),
  }))
  on('ssh.open-add', (scope, event) => {
    const url = argVal(event, 'url')
    if (!/^https:\/\//i.test(url)) return errorToast(L('没有可打开的密钥页面', 'No key page to open'))
    return { link: url }
  })
  on('ssh.rescan', (scope) => finishSetup(scope, L('扫描 SSH 目录', 'Scan SSH folders'), {
    ok: true,
    message: L('已重新扫描手机上的 .ssh 目录', 'Rescanned the .ssh folders on this device'),
  }))
  on('ssh.test', (scope, event) => {
    const opLabel = L('测试 SSH', 'Test SSH')
    const p = repoFor(scope)
    const remote = p && g.isRepo(p) ? (g.remotes(p)[0]?.url ?? '') : ''
    const fallback = remote ? ssh.sshTargetFromRemote(remote) : null
    const host = argVal(event, 'host') || fallback?.host || ''
    const user = argVal(event, 'user') || fallback?.user || 'git'
    if (!host) return finishSetup(scope, opLabel, { ok: false, message: L('请填写 SSH 主机', 'Enter the SSH host') })
    if (!ssh.sshTools().ready) {
      return finishSetup(scope, opLabel, { ok: false, message: L('缺少 OpenSSH，请先安装 openssh-client', 'OpenSSH is missing; install openssh-client first') })
    }
    if (!ssh.activeKeyPath()) {
      return finishSetup(scope, opLabel, { ok: false, message: L('还没有可用的 SSH 密钥，请先生成或选择一把', 'No SSH key is available; generate or select one first') })
    }
    return {
      pending: { label: L('正在测试 SSH…', 'Testing SSH…'), timeoutMs: 60000 },
      result: async (signal) => {
        if (signal?.aborted) return { toast: L('已取消', 'Cancelled') }
        const r = ssh.testSshConnection(host, user)
        ui(scope).sshFingerprint = r.fingerprint ? { host, value: r.fingerprint } : null
        if (r.ok) setNote(scope, r.message)
        else setError(scope, opLabel, r.message)
        pushDataAll(scope)
        return { ...(r.ok ? { toast: clipToast(r.message) } : errorToast(r.message)), patch: buildBranchesData(scope) }
      },
    }
  })
  on('ssh.convert-remote', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    if (!ssh.activeKeyPath()) return errorToast(L('先生成或选择 SSH 密钥', 'Generate or select an SSH key first'))
    const current = g.remotes(p)[0]
    if (!current) return errorToast(L('还没有远端地址', 'No remote URL is configured'))
    const targetUrl = ssh.httpsToSshUrl(current.url)
    if (!targetUrl) return errorToast(L('当前远端不是可转换的 HTTPS URL', 'The current remote is not a convertible HTTPS URL'))
    return direct(scope, panel, L('改用 SSH 地址', 'Use SSH URL'), () => {
      let r = g.runGit(p, ['remote', 'set-url', current.name, targetUrl], 15000)
      if (r.ok) r = g.runGit(p, ['remote', 'set-url', '--push', current.name, targetUrl], 15000)
      if (r.ok) {
        g.runGitAsync(p, ['fetch', '--all', '--prune'], 60000, () => {
          refreshRepository(scope)
        })
        return { ok: true, note: L('远端已改用 SSH 地址', 'Remote switched to SSH') }
      }
      return r
    }, { toast: L('远端已改用 SSH 地址', 'Remote switched to SSH') })
  })

  // ── 首页底部：HTTPS Token（输入走 /git-token 剪贴板命令）──────────
  on('token.set-target', (scope, event) => setTokenTarget(scope, event))
  on('token.pick', (scope, event) => setTokenTarget(scope, event))
  on('token.test', (scope) => {
    const opLabel = L('测试 Token', 'Test token')
    const p = needRepo(scope)
    if (!p) return finishSetup(scope, opLabel, { ok: false, message: L('还没有选择仓库', 'No repository selected') })
    const rem = g.remotes(p)[0]
    if (!rem) return finishSetup(scope, opLabel, { ok: false, message: L('还没有远端地址', 'No remote URL is configured') })
    const parsed = ssh.parseRemote(rem.url)
    if (parsed?.scheme !== 'https') {
      return finishSetup(scope, opLabel, { ok: false, message: L('当前远端不是 HTTPS，无法测试 Token', 'The remote is not HTTPS, so the token cannot be tested') })
    }
    const host = `${parsed.host}${parsed.port ? `:${parsed.port}` : ''}`
    const saved = token.listTokens().filter((it) => it.host === host)
    if (!saved.length) {
      return finishSetup(scope, opLabel, { ok: false, message: L('这个主机还没有保存 Token', 'No token is saved for this host') })
    }
    const target = resolveTokenTarget(scope, rem.url)
    const candidates = []
    if (target.host === host && target.user) candidates.push(target.user)
    if (parsed.user) candidates.push(parsed.user)
    for (const it of saved) candidates.push(it.user)
    const user = candidates.find((name) => name && saved.some((it) => it.user === name)) || ''
    if (!user) return finishSetup(scope, opLabel, { ok: false, message: L('请先在 Token 区设置用户名', 'Set the token username first') })
    return {
      pending: { label: L('正在测试 Token…', 'Testing token…'), timeoutMs: 60000 },
      result: async (signal) => {
        if (signal?.aborted) return { toast: L('已取消', 'Cancelled') }
        const r = token.testRemote(p, rem.url, user)
        if (r.ok) setNote(scope, r.message)
        else setError(scope, opLabel, r.message)
        refreshRepository(scope)
        return { ...(r.ok ? { toast: clipToast(r.message) } : errorToast(r.message)), patch: buildBranchesData(scope) }
      },
    }
  })
  on('token.delete', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    const p = repoFor(scope)
    const remote = p && g.isRepo(p) ? (g.remotes(p)[0]?.url ?? '') : ''
    const target = resolveTokenTarget(scope, remote)
    if (!target.host || !target.user) {
      return finishSetup(scope, L('删除 Token', 'Delete token'), { ok: false, message: L('还没有设置 Token 目标', 'No token target is set') })
    }
    return finishSetup(scope, L('删除 Token', 'Delete token'), token.deleteToken(target.host, target.user))
  })

  // 历史不相关（unrelated histories）的三种处理：合并 / 用远端覆盖本地 / 用本地覆盖远端
  on('hist.merge', (scope) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    return deferred(scope, panel, L('正在合并…', 'Merging…'), L('合并', 'Merge'), () => {
      const info = g.repoInfo(p)
      const args = ['pull', '--no-edit', '--no-rebase', '--allow-unrelated-histories']
      if (!info.upstream) args.push(remoteName(p), info.branch || 'HEAD')
      const r = g.runGit(p, args, 120000)
      if (r.ok) {
        ui(scope).unrelatedHistories = false
        return { ok: true, note: L('已合并两边历史', 'Both histories merged') }
      }
      return r
    })
  })
  on('hist.use-remote', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    return deferred(scope, panel, L('正在采用远端…', 'Applying remote…'), L('采用远端', 'Use remote'), () => {
      const name = remoteName(p)
      const info = g.repoInfo(p)
      // 先把本地当前提交备份成分支，后悔了还能找回来。
      const backup = `backup/local-${new Date().toISOString().slice(0, 10)}`
      g.runGit(p, ['branch', '-f', backup, 'HEAD'], 15000)
      const fetch = g.runGit(p, ['fetch', name], 60000)
      if (!fetch.ok) return fetch
      const r = g.runGit(p, ['reset', '--hard', `${name}/${info.branch || 'HEAD'}`], 60000)
      if (r.ok) {
        ui(scope).unrelatedHistories = false
        return { ok: true, note: L(`已采用远端；本地改动备份在 ${backup}`, `Remote applied; local work backed up to ${backup}`) }
      }
      return r
    })
  })
  on('hist.use-local', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    return deferred(scope, panel, L('正在强制推送…', 'Force pushing…'), L('强制推送', 'Force push'), () => {
      const info = g.repoInfo(p)
      const r = g.runGit(p, ['push', '--force', '-u', remoteName(p), info.branch || 'HEAD'], 120000)
      if (r.ok) {
        ui(scope).unrelatedHistories = false
        return { ok: true, note: L('已用本地覆盖远端', 'Remote overwritten with local') }
      }
      return r
    })
  })

  // 拉取 / 推送 / 一键同步（先拉取再推送）/ 刷新
  on('git.pull', (scope) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    return deferred(scope, panel, L('正在拉取…', 'Pulling…'), L('拉取', 'Pull'), () => {
      const info = g.repoInfo(p)
      // 分支还没关联远程时，显式带上「远程 分支」拉取（不需要跟踪信息）。
      // --no-rebase：本地和远程分叉时用合并方式处理（主流 GUI 默认，不改写本地提交）。
      const args = info.upstream
        ? ['pull', '--no-edit', '--no-rebase']
        : ['pull', '--no-edit', '--no-rebase', remoteName(p), info.branch || 'HEAD']
      const r = g.runGit(p, args, 120000)
      if (r.ok) ui(scope).unrelatedHistories = false
      else if (/unrelated histories/i.test(r.stderr || '')) ui(scope).unrelatedHistories = true
      return r.ok ? { ok: true, note: L('拉取完成', 'Pull done') } : r
    })
  })
  on('git.push', (scope) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    return deferred(scope, panel, L('正在推送…', 'Pushing…'), L('推送', 'Push'), () => {
      const info = g.repoInfo(p)
      const args = info.upstream ? ['push'] : ['push', '-u', remoteName(p), info.branch || 'HEAD']
      const r = g.runGit(p, args, 120000)
      return r.ok ? { ok: true, note: L('推送完成', 'Push done') } : r
    })
  })
  on('git.sync', (scope) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    return deferred(scope, panel, L('正在同步…', 'Syncing…'), L('同步', 'Sync'), () => {
      const info = g.repoInfo(p)
      const pullArgs = info.upstream
        ? ['pull', '--no-edit', '--no-rebase']
        : ['pull', '--no-edit', '--no-rebase', remoteName(p), info.branch || 'HEAD']
      const pull = g.runGit(p, pullArgs, 120000)
      if (pull.ok) ui(scope).unrelatedHistories = false
      else if (/unrelated histories/i.test(pull.stderr || '')) ui(scope).unrelatedHistories = true
      if (!pull.ok) return pull
      const args = info.upstream ? ['push'] : ['push', '-u', remoteName(p), info.branch || 'HEAD']
      const push = g.runGit(p, args, 120000)
      return push.ok ? { ok: true, note: L('同步完成（已拉取并推送）', 'Synced (pulled and pushed)') } : push
    })
  })
  on('git.refresh', (scope) => deferred(scope, panel, L('正在刷新…', 'Refreshing…'), L('刷新', 'Refresh'), () => ({ ok: true, note: L('已刷新', 'Refreshed') })))
  // 提交
  on('commit.do', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const msg = argVal(event, 'msg')
    if (!msg) return errorToast(L('提交信息不能为空', 'Commit message cannot be empty'))
    // 提交成功后清空提交信息输入框（失败保留，方便改了重试）。
    return direct(scope, panel, L('提交', 'Commit'), () => g.runGit(p, ['commit', '-m', msg], 30000), {
      toast: L('已提交', 'Committed'),
      patchExtra: { commitMsg: '' },
    })
  })

  // 文件差异 / 暂存
  on('file.open', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const file = pickPath(event)
    if (!file) return errorToast(L('没有选中文件', 'No file selected'))
    ui(scope).diff = { kind: 'file', path: file, staged: event?.value?.staged === true }
    return { open: 'panel:diff' }
  })
  on('file.stage', (scope, event) => {
    const file = pickPath(event) || ui(scope).diff?.path
    if (!file) return errorToast(L('没有选中文件', 'No file selected'))
    const s = ui(scope)
    return direct(scope, panel, L('暂存', 'Stage'), () => {
      const r = g.runGit(needRepo(scope), ['add', '--', file], 30000)
      if (r.ok && s.diff && s.diff.path === file) s.diff = { ...s.diff, staged: true }
      return r
    }, { toast: L(`已暂存 ${path.basename(file)}`, `Staged ${path.basename(file)}`) })
  })
  on('file.unstage', (scope, event) => {
    const file = pickPath(event) || ui(scope).diff?.path
    if (!file) return errorToast(L('没有选中文件', 'No file selected'))
    const s = ui(scope)
    return direct(scope, panel, L('取消暂存', 'Unstage'), () => {
      let r = g.runGit(needRepo(scope), ['reset', 'HEAD', '--', file], 30000)
      if (!r.ok) r = g.runGit(needRepo(scope), ['rm', '--cached', '--', file], 30000)
      if (r.ok && s.diff && s.diff.path === file) s.diff = { ...s.diff, staged: false }
      return r
    }, { toast: L(`已取消暂存 ${path.basename(file)}`, `Unstaged ${path.basename(file)}`) })
  })
  on('file.history', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const file = argVal(event, 'path') || ui(scope).diff?.path
    if (!file) return errorToast(L('没有选中文件', 'No file selected'))
    ui(scope).diff = { kind: 'history', path: file }
    return { open: 'panel:diff' }
  })

  // 多选暂存：复选框（options 多选）勾选状态 + 「暂存所选 / 看差异」
  on('file.pick', (scope, event) => applyPick(scope, event, 'changes'))
  on('file.pick-staged', (scope, event) => applyPick(scope, event, 'staged'))
  on('file.stage-picked', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const picks = pickedFiles(scope, event)
    if (!picks.length) return errorToast(L('先勾选要暂存的文件', 'Check the files to stage first'))
    return direct(scope, panel, L('暂存', 'Stage'), () => {
      const r = g.runGit(p, ['add', '--', ...picks], 30000)
      if (r.ok) ui(scope).picks = []
      return r
    }, { toast: L(`已暂存 ${picks.length} 个文件`, `Staged ${picks.length} file(s)`) })
  })
  on('file.unstage-picked', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const picks = pickedFiles(scope, event, 'picksStaged')
    if (!picks.length) return errorToast(L('先勾选要取消暂存的文件', 'Check the files to unstage first'))
    return direct(scope, panel, L('取消暂存', 'Unstage'), () => {
      let r = g.runGit(p, ['reset', 'HEAD', '--', ...picks], 30000)
      if (!r.ok) r = g.runGit(p, ['rm', '--cached', '--', ...picks], 30000)
      if (r.ok) ui(scope).picksStaged = []
      return r
    }, { toast: L(`已取消暂存 ${picks.length} 个文件`, `Unstaged ${picks.length} file(s)`) })
  })
  on('file.open-picked', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const picks = pickedFiles(scope, event, event?.value?.staged === true ? 'picksStaged' : 'picks')
    if (!picks.length) return errorToast(L('先勾选一个文件', 'Check one file first'))
    if (picks.length > 1) return errorToast(L('看差异一次只能勾一个文件', 'Select exactly one file to view its diff'))
    ui(scope).diff = { kind: 'file', path: picks[0], staged: event?.value?.staged === true }
    return { open: 'panel:diff' }
  })

  // 提交图（在首页里）：分页加载（一批一批追加）与范围切换
  on('graph.more', (scope) => {
    const s = ui(scope)
    if (s.graphShown >= 120) return errorToast(L('已经显示最近 120 条提交', 'Showing the latest 120 commits already'))
    if (s.graphLayout === 'compact' && !s.graphHasMore) {
      return { toast: L('满宽图文已达数据上限，切回普通图文可显示更多', 'Full-width graph data limit reached; use split layout for more history') }
    }
    s.graphShown = Math.min(120, s.graphShown + 5)
    return { toast: L('已加载更多提交', 'Loaded more commits'), refresh: true }
  })
  on('graph.scope', (scope) => {
    const s = ui(scope)
    s.graphScope = s.graphScope === 'all' ? 'branch' : 'all'
    return {
      refresh: true,
      toast: s.graphScope === 'all' ? L('显示全部提交', 'Showing all commits') : L('只看当前分支', 'Showing current branch only'),
    }
  })
  on('graph.layout', (scope) => {
    const s = ui(scope)
    s.graphLayout = s.graphLayout === 'split' ? 'compact' : 'split'
    return {
      refresh: true,
      toast: s.graphLayout === 'compact' ? L('已切换满宽连续图文', 'Full-width inline graph enabled') : L('已切换普通图文布局', 'Split graph layout enabled'),
    }
  })
  on('commit.open', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return errorToast(L('还没有选择仓库', 'No repository selected'))
    const hash = pickedHash(scope, event)
    if (!hash) return errorToast(L('请先选择提交', 'Select a commit first'))
    ui(scope).selectedCommit = hash
    ui(scope).diff = { kind: 'commit', hash }
    return { open: 'panel:diff', refresh: true }
  })
  on('commit.copy', (scope, event) => {
    const hash = pickedHash(scope, event)
    if (!hash) return errorToast(L('请先选择提交', 'Select a commit first'))
    return { copy: hash, toast: L('已复制提交哈希', 'Commit hash copied') }
  })
  on('canvas.commit.open', (scope, event) => {
    const p = needRepo(scope)
    const hash = argVal(event, 'hash')
    if (!p || !hash || !g.commitDetail(p, hash)) return errorToast(L('没有选中的提交', 'No selected commit'))
    ui(scope).selectedCommit = hash
    ui(scope).diff = { kind: 'commit', hash }
    return { open: 'panel:diff' }
  })
  on('commit.cherry', (scope, event) => {
    const hash = pickedHash(scope, event)
    if (!hash) return errorToast(L('请先选择提交', 'Select a commit first'))
    return gitOp(scope, panel, L('挑取', 'Cherry-pick'), ['cherry-pick', hash], { toast: L(`已挑取 ${hash}`, `Cherry-picked ${hash}`) })
  })
  on('commit.revert', (scope, event) => {
    const hash = pickedHash(scope, event)
    if (!hash) return errorToast(L('请先选择提交', 'Select a commit first'))
    return gitOp(scope, panel, L('还原', 'Revert'), ['revert', '--no-edit', hash], { toast: L(`已还原 ${hash}`, `Reverted ${hash}`) })
  })

  // 分支
  on('sel.branch', (scope, event) => {
    const v = event?.value
    const name = typeof v === 'string' ? v : (v?.value ?? v?.text ?? '')
    if (typeof name === 'string' && name.trim() && name.trim() !== '__none__') ui(scope).pickedBranch = name.trim()
    return {}
  })
  on('branch.switch', (scope, event) => {
    const name = argVal(event, 'name') || ui(scope).pickedBranch
    if (!name) return errorToast(L('请先选择分支', 'Select a branch first'))
    return direct(scope, panel, L('切换分支', 'Switch branch'), () => {
      const r = g.runGit(needRepo(scope), ['checkout', name], 30000)
      if (r.ok) ui(scope).selectedCommit = null
      return r
    }, { toast: L(`已切换到 ${name}`, `Switched to ${name}`) })
  })
  on('branch.create', (scope, event) => {
    const name = argVal(event, 'name')
    if (!name) return errorToast(L('请先填写分支名', 'Enter a branch name first'))
    if (/\s/.test(name)) return errorToast(L('分支名不能有空格', 'Branch name cannot contain spaces'))
    return direct(scope, panel, L('新建分支', 'Create branch'), () => g.runGit(needRepo(scope), ['checkout', '-b', name], 30000), {
      toast: L(`已新建并切换到 ${name}`, `Created and switched to ${name}`),
    })
  })
  on('branch.merge', (scope, event) => {
    const name = argVal(event, 'name') || ui(scope).pickedBranch
    if (!name) return errorToast(L('请先选择分支', 'Select a branch first'))
    return gitOp(scope, panel, L('合并', 'Merge'), ['merge', '--no-edit', name], {
      slow: true,
      label: L('正在合并…', 'Merging…'),
      toast: L(`已合并 ${name}`, `Merged ${name}`),
    })
  })
  on('branch.rebase', (scope, event) => {
    const name = argVal(event, 'name') || ui(scope).pickedBranch
    if (!name) return errorToast(L('请先选择分支', 'Select a branch first'))
    return gitOp(scope, panel, L('变基', 'Rebase'), ['rebase', name], {
      slow: true,
      label: L('正在变基…', 'Rebasing…'),
      toast: L(`已变基到 ${name}`, `Rebased onto ${name}`),
    })
  })
  on('branch.delete', () => ({})) // 由下方确认按钮执行

  // 储藏
  on('stash.push', (scope) => gitOp(scope, panel, L('储藏', 'Stash'), ['stash', 'push'], { toast: L('已储藏当前改动', 'Changes stashed') }))
  on('stash.pop', (scope, event) => {
    const ref = argVal(event, 'ref')
    const args = ref ? ['stash', 'pop', ref] : ['stash', 'pop']
    return gitOp(scope, panel, L('恢复储藏', 'Pop stash'), args, { toast: L('已恢复储藏', 'Stash restored') })
  })

  // 标签
  on('tag.create', (scope, event) => {
    const name = argVal(event, 'name')
    if (!name) return errorToast(L('请先填写标签名', 'Enter a tag name first'))
    return direct(scope, panel, L('打标签', 'Create tag'), () => g.runGit(needRepo(scope), ['tag', name], 30000), {
      toast: L(`已打标签 ${name}`, `Tagged ${name}`),
    })
  })
  on('tag.delete', (scope, event) => {
    const name = argVal(event, 'name')
    if (!name) return errorToast(L('没有选中标签', 'No tag selected'))
    return direct(scope, panel, L('删除标签', 'Delete tag'), () => g.runGit(needRepo(scope), ['tag', '-d', name], 30000), {
      toast: L(`已删除标签 ${name}`, `Deleted tag ${name}`),
    })
  })

  // 确认类（confirm 组件）：event.value = { confirmed }
  on('danger.discard-file', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    const file = ui(scope).diff?.path || argVal(event, 'path')
    if (!file) return errorToast(L('没有选中文件', 'No file selected'))
    return direct(scope, panel, L('丢弃改动', 'Discard changes'), () => {
      let r = g.runGit(needRepo(scope), ['checkout', '--', file], 30000)
      if (!r.ok) r = g.runGit(needRepo(scope), ['clean', '-f', '--', file], 30000)
      return r
    }, { toast: L(`已丢弃 ${path.basename(file)} 的改动`, `Discarded changes in ${path.basename(file)}`) })
  })
  on('danger.reset-commit', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    const hash = ui(scope).selectedCommit
    if (!hash) return errorToast(L('请先在上方选择提交', 'Select a commit above first'))
    return gitOp(scope, panel, L('重置', 'Reset'), ['reset', '--mixed', hash], {
      toast: L(`已重置到 ${hash}，改动保留为未暂存`, `Reset to ${hash}, changes kept unstaged`),
    })
  })
  on('danger.delete-branch', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    const name = ui(scope).pickedBranch
    if (!name) return errorToast(L('请先在下拉框选择分支', 'Select a branch in the dropdown first'))
    return direct(scope, panel, L('删除分支', 'Delete branch'), () => g.runGit(needRepo(scope), ['branch', '-d', name], 30000), {
      toast: L(`已删除分支 ${name}`, `Deleted branch ${name}`),
    })
  })
  on('danger.stash-clear', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    return gitOp(scope, panel, L('清空储藏', 'Clear stash'), ['stash', 'clear'], { toast: L('已清空储藏', 'Stash cleared') })
  })
  on('danger.discard-all', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    return gitOp(scope, panel, L('丢弃改动', 'Discard changes'), ['checkout', '--', '.'], {
      slow: true,
      label: L('正在丢弃…', 'Discarding…'),
      toast: L('已丢弃未暂存的改动', 'Unstaged changes discarded'),
    })
  })
  on('danger.reset-hard', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: L('已取消', 'Cancelled') }
    return gitOp(scope, panel, L('硬重置', 'Hard reset'), ['reset', '--hard', 'HEAD'], {
      slow: true,
      label: L('正在重置…', 'Resetting…'),
      toast: L('已硬重置到 HEAD', 'Hard reset to HEAD'),
    })
  })

  return A
}

const VIEWS = { home: homeView, branches: branchesView, changes: changesView, diff: diffView }

// 面板数据订阅的 emit（面板开着时可用）：后台任务完成后立刻推新数据。
const emitters = new Map() // panel → Map(scopeKey → emit)
const stripEmitters = new Map() // scopeKey → emit
const canvasEmitters = new Map()
const inlineCanvasEmitters = new Map()

export function buildCanvasData(scope, { locale = 'zh' } = {}) {
  const s = ui(scope)
  return canvasRepositoryData(repoFor(scope), {
    shown: s.canvasShown ?? CANVAS_BATCH, scope: s.canvasScope ?? 'all', locale,
  })
}

export function buildInlineCanvasData(scope, { locale = 'zh' } = {}) {
  const s = ui(scope)
  return inlineGraphCanvasData(repoFor(scope), {
    shown: s.inlineShown ?? INLINE_CANVAS_BATCH,
    scope: s.inlineScope ?? 'all',
    locale,
  })
}

function pushDataAll(scope) {
  for (const [panel, byScope] of emitters) {
    const emit = byScope.get(scopeKey(scope))
    if (!emit) continue
    try {
      emit({ ...BUILDERS[panel](scope) })
    } catch { /* 推数据失败不影响使用 */ }
  }
}

function stripPayload(scope) {
  try {
    const p = repoFor(scope)
    if (!g.isRepo(p)) return { text: L('未选仓库', 'No repo'), icon: 'fork', tone: 'muted' }
    const info = g.repoInfo(p)
    const st = g.statusLists(p)
    const stagedAdded = st.staged.filter((e) => e.code === 'A').length
    const changed = st.staged.length + st.unstaged.length - stagedAdded
    const conflicts = st.conflicts.length
    const branch = info.detached ? `HEAD@${info.headShort}` : info.branch
    // 状态条统一默认色（灰）；分支名固定保留，数据之间空两格，放不下截断末尾。
    const all = [`✱${changed}`, `∧${info.ahead}`, `∨${info.behind}`, `！${conflicts}`]
    const stats = all.join('  ')
    let text = `${branch} · ${stats}`
    if (text.length > 24) {
      // 超长时压缩分支名（保住统计数字），而不是砍掉末尾的数据。
      const keep = 24 - stats.length - 3 // 3 = ' · '
      const shortBranch = keep >= 2 ? `${branch.slice(0, keep - 1)}…` : ''
      text = shortBranch ? `${shortBranch} · ${stats}` : stats
    }
    return {
      text: text.slice(0, 24),
      icon: 'fork',
      tone: 'muted', // 文字与图标同色（灰）
    }
  } catch {
    return { text: 'Git', icon: 'fork' }
  }
}

function pushStrip(scope) {
  const emit = stripEmitters.get(scopeKey(scope))
  if (!emit) return
  try { emit(stripPayload(scope)) } catch { /* 推状态条失败不影响使用 */ }
}

// 动作、AI 命令或后台 fetch 完成后，主动重新读取本地 Git 状态。
// 不自动 fetch，也不重复触发 Git 写操作。
function refreshRepository(scope) {
  pushDataAll(scope)
  for (const [key, emitters] of canvasEmitters) {
    if (key !== scopeKey(scope)) continue
    for (const emit of emitters) {
      try { emit(buildCanvasData(scope, { locale: emit.locale })) } catch { /* 画布已关闭 */ }
    }
  }
  for (const [key, emitters] of inlineCanvasEmitters) {
    if (key !== scopeKey(scope)) continue
    for (const emit of emitters) {
      try { emit(buildInlineCanvasData(scope, { locale: emit.locale })) } catch { /* 满宽画布已关闭 */ }
    }
  }
  if (stripEmitters.has(scopeKey(scope))) pushStrip(scope)
}

function makeData(panel) {
  const builder = BUILDERS[panel]
  return (scope, emit) => {
    const key = scopeKey(scope)
    let byScope = emitters.get(panel)
    if (!byScope) {
      byScope = new Map()
      emitters.set(panel, byScope)
    }
    byScope.set(key, emit)
    let first = true
    const tick = () => {
      try {
        emit(builder(scope, { initial: first }))
      } catch (e) {
        emit({ errorText: L(`读取仓库失败：${String(e?.message ?? e)}`, `Failed to read repository: ${String(e?.message ?? e)}`).slice(0, 200) })
      }
      first = false
    }
    tick()
    const timer = setInterval(tick, 120_000)
    return () => {
      clearInterval(timer)
      if (byScope.get(key) === emit) byScope.delete(key)
    }
  }
}

// 动作入口统一注入语言（event.locale）。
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

// 保留真实 Git 数据订阅实现，供数据验收后恢复与回归测试。
export function createGitCanvasDataHandler() {
  return (scope, emit, caps) => {
    setLocale(caps?.locale)
    const key = scopeKey(scope)
    const emitters = canvasEmitters.get(key) ?? new Set()
    canvasEmitters.set(key, emitters)
    const push = (value) => emit(value)
    push.locale = caps?.locale ?? 'zh'
    emitters.add(push)
    push(buildCanvasData(scope, { locale: push.locale }))
    const timer = setInterval(() => push(buildCanvasData(scope, { locale: push.locale })), 30_000)
    return () => {
      clearInterval(timer)
      emitters.delete(push)
      if (!emitters.size) canvasEmitters.delete(key)
    }
  }
}

export function createInlineCanvasDataHandler() {
  return (scope, emit, caps) => {
    setLocale(caps?.locale)
    const key = scopeKey(scope)
    const emitters = inlineCanvasEmitters.get(key) ?? new Set()
    inlineCanvasEmitters.set(key, emitters)
    const push = (value) => emit(value)
    push.locale = caps?.locale ?? 'zh'
    emitters.add(push)
    push(buildInlineCanvasData(scope, { locale: push.locale }))
    const timer = setInterval(() => push(buildInlineCanvasData(scope, { locale: push.locale })), 30_000)
    return () => {
      clearInterval(timer)
      emitters.delete(push)
      if (!emitters.size) inlineCanvasEmitters.delete(key)
    }
  }
}

export function apply(ctx) {
      ctx.inject(['dshGo'], (ctx) => {
      // 旧宿主没有 canvas 接口时仍可正常加载，入口会回到图片面板。
      // 只注册当前声明的画布，不启用 live 数据订阅。
      ctx.dshGo.canvas?.('click-draw-check', {})
      ctx.dshGo.canvas?.('inline-graph', { data: createInlineCanvasDataHandler(), actions: withLocale(actionsFor('home')) })
      for (const panel of ['home', 'branches', 'changes', 'diff']) {
      ctx.dshGo.panel(panel, {
        view: (scope, caps) => {
          setLocale(caps?.locale)
          return VIEWS[panel](scope, caps)
        },
        data: (scope, emit, caps) => {
          setLocale(caps?.locale)
          return makeData(panel)(scope, emit, caps)
        },
        actions: withLocale(actionsFor(panel)),
      })
    }

    ctx.dshGo.on('graph-cmd', (scope, event) => {
      setLocale(event?.locale)
      return askHtmlGraph(scope)
    })

    // 自定义斜杠命令 /git-token：保存剪贴板里的 HTTPS Token（不放进面板输入框）。
    ctx.dshGo.on('token-cmd', (scope, event) => {
      setLocale(event?.locale)
      return saveTokenFromClipboard(scope, event)
    })

    // 直接监听真实宿主事件，绕过旧桥丢失 message.source.callId 的适配问题。
    // 不读取工具参数或聊天内容；只关联调用 ID 和工具名称。
    const completionTracker = createCompletionTracker((scope) => {
      const hasStrip = stripEmitters.has(scopeKey(scope))
      if (hasStrip) refreshRepository(scope)
      refreshTrace.refresh(scope, hasStrip)
    })
    ctx.on?.('session/event', (session, event) => {
      try {
        refreshTrace.sessionEvent(session, event)
        const result = completionTracker.onSessionEvent(session, event)
        if (event?.type === 'tool/result') {
          refreshTrace.correlation({ sessionId: session?.id, backend: 'dsh' }, event.type,
            event.data?.message?.source?.callId || event.data?.callId,
            event.data?.name, result)
        }
      } catch (error) {
        refreshTrace.error({ sessionId: session?.id, backend: 'dsh' }, error?.name)
      }
    })
    // 外部 Agent 与未来修复后的桥仍可使用原生完成事件。
    ctx.dshGo.onEvent?.('agent.toolDone', (event) => {
      try {
        refreshTrace.lifecycle(event, 'agent.toolDone')
        const result = completionTracker.onLifecycle(event, 'agent.toolDone')
        refreshTrace.correlation(event.scope, 'agent.toolDone', event.scope?.callId, event.toolName, result)
      } catch (error) {
        refreshTrace.error(event.scope, error?.name)
      }
    })
    // 兜底覆盖复合脚本、MCP 工具、外部 Agent 及手机手动操作后的回合。
    ctx.dshGo.onEvent?.('turn.completed', (event) => {
      try {
        refreshTrace.lifecycle(event, 'turn.completed')
        const result = completionTracker.onLifecycle(event, 'turn.completed')
        refreshTrace.correlation(event.scope, 'turn.completed', event.scope?.callId, event.toolName, result)
      } catch (error) {
        refreshTrace.error(event.scope, error?.name)
      }
    })

    // 输入框上方的状态条：分支 + 四项统计（✱改动 ∧待推送 ∨待拉取 ！冲突），点按打开首页。
    ctx.dshGo.strip('status-strip', (scope, emit, caps) => {
      setLocale(caps?.locale)
      const key = scopeKey(scope)
      stripEmitters.set(key, emit)
      const tick = () => emit(stripPayload(scope))
      tick()
      const timer = setInterval(tick, 180_000)
      return () => {
        clearInterval(timer)
        if (stripEmitters.get(key) === emit) stripEmitters.delete(key)
      }
    })
  })
}
