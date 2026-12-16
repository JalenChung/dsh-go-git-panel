// local-git-panel：dsh-go 原生 Git 面板。
// 面板结构来自 lib/views.js，数据来自 lib/data.js，git 命令来自 lib/git.js。
// 慢操作（联网 / 大仓库）用 pending + 延后结果；快操作直接返回效果。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as g from './git.js'
import { buildRepoData, buildGraphData, buildOpsData, buildDiffData } from './data.js'
import { repoView, graphView, opsView, diffView } from './views.js'
import { store, ui, setError, setNote, setManualRepo, repoFor } from './state.js'

export const name = 'local-git-panel'

const BUILDERS = { repo: buildRepoData, graph: buildGraphData, ops: buildOpsData, diff: buildDiffData }

function clipToast(msg) {
  return String(msg).replace(/\s+/g, ' ').slice(0, 40)
}

function needRepo(scope) {
  const p = repoFor(scope); return g.isRepo(p) ? p : null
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

// 直接返回：动作 + 数据刷新。refresh 让面板重建结构（错误提示、详情区等）。
function direct(scope, panel, opLabel, run, opts = {}) {
  if (!needRepo(scope)) return { toast: '还没有选择仓库' }
  const builder = BUILDERS[panel]
  let r
  try {
    r = run()
  } catch (e) {
    r = { ok: false, stderr: String(e?.message ?? e) }
  }
  if (r && r.ok) {
    setNote(scope, opts.note ?? `${opLabel}完成`)
    return {
      ...(opts.effects ?? {}),
      toast: clipToast(opts.toast ?? `${opLabel}成功`),
      patch: builder(scope),
      refresh: true,
    }
  }
  const msg = g.humanError(opLabel, r ?? { stderr: '' })
  setError(scope, opLabel, msg)
  return {
    ...(opts.effects ?? {}),
    toast: clipToast(msg),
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
        if (signal?.aborted) return { toast: '已取消' }
        r = run()
      } catch (e) {
        r = { ok: false, stderr: String(e?.message ?? e) }
      }
      if (r && r.ok) {
        setNote(scope, r.note ?? `${opLabel}完成`)
        return { toast: clipToast(r.note ?? `${opLabel}完成`), patch: builder(scope) }
      }
      const msg = g.humanError(opLabel, r ?? { stderr: '' })
      setError(scope, opLabel, msg)
      return { toast: clipToast(msg), patch: builder(scope) }
    },
  }
}

function gitOp(scope, panel, opLabel, args, opts = {}) {
  const p = needRepo(scope)
  if (!p) return { toast: '还没有选择仓库' }
  const run = () => {
    const r = g.runGit(p, args, opts.timeout ?? 30000)
    return r.ok ? { ok: true, note: opts.toast } : r
  }
  return opts.slow
    ? deferred(scope, panel, opts.label ?? '正在处理…', opLabel, run)
    : direct(scope, panel, opLabel, run, opts)
}

// ── 各面板的动作表 ────────────────────────────────────────────────────
function actionsFor(panel) {
  const A = {}
  const on = (id, fn) => { A[id] = fn }

  // 顶部导航：四个视图互跳
  on('nav.open', (scope, event) => {
    const to = argVal(event, 'to')
    if (!['repo', 'graph', 'ops', 'diff'].includes(to)) return {}
    return { open: `panel:${to}` }
  })

  // 提交身份：git config user.name / user.email（默认当前仓库，可勾选全局）
  on('cfg.save', (scope, event) => {
    const name = argVal(event, 'name')
    const email = argVal(event, 'email')
    const global = event?.value?.global === true || event?.value?.global === 'true'
    if (!name && !email) return { toast: '请先填写姓名或邮箱' }
    const target = global ? undefined : needRepo(scope)
    if (!global && !target) return { toast: '请先选仓库，或勾选全局配置' }
    const flag = global ? '--global' : '--local'
    let r = { ok: true }
    try {
      if (name) r = g.runGit(target, ['config', flag, 'user.name', name], 10000)
      if (r.ok && email) r = g.runGit(target, ['config', flag, 'user.email', email], 10000)
    } catch (e) {
      r = { ok: false, stderr: String(e?.message ?? e) }
    }
    if (r.ok) {
      setNote(scope, global ? '已保存全局提交身份' : '已保存本仓库提交身份')
      return { toast: global ? '已保存全局提交身份' : '已保存本仓库提交身份', patch: BUILDERS[panel](scope), refresh: true }
    }
    const msg = g.humanError('保存身份', r)
    setError(scope, '保存身份', msg)
    return { toast: clipToast(msg), patch: BUILDERS[panel](scope), refresh: true }
  })

  // 仓库选择 / 克隆
  on('repo.use', (scope, event) => {
    const p = argVal(event, 'path')
    if (!p) return { toast: '请先输入仓库路径' }
    if (!g.isRepo(p)) return { toast: '这个目录不是 Git 仓库' }
    setManualRepo(scope, p)
    ui(scope).selectedCommit = null
    ui(scope).diff = null
    ui(scope).graphShown = 12
    setNote(scope, '已打开仓库')
    return { toast: `已打开 ${path.basename(p)}`, patch: BUILDERS[panel](scope), refresh: true }
  })
  on('repo.clone', (scope, event) => {
    const url = argVal(event, 'url')
    if (!url) return { toast: '请先填写仓库地址' }
    const base = fs.existsSync('/sdcard/projects') ? '/sdcard/projects' : path.join(os.homedir(), 'workspace')
    const dir = argVal(event, 'dir') || path.basename(url).replace(/\.git$/, '') || 'repo'
    const target = path.isAbsolute(dir) ? dir : path.join(base, dir)
    return deferred(scope, panel, '正在克隆…', '克隆', () => {
      const r = g.runGit(undefined, ['clone', url, target], 300000)
      return r.ok ? { ok: true, note: `克隆完成：${path.basename(target)}，点按列表打开` } : r
    })
  })

  // 拉取 / 推送 / 抓取 / 刷新
  on('git.pull', (scope) => gitOp(scope, panel, '拉取', ['pull', '--no-edit'], { slow: true, label: '正在拉取…', toast: '拉取完成' }))
  on('git.push', (scope) => {
    const p = needRepo(scope)
    if (!p) return { toast: '还没有选择仓库' }
    return deferred(scope, panel, '正在推送…', '推送', () => {
      const info = g.repoInfo(p)
      const args = info.upstream ? ['push'] : ['push', '-u', 'origin', info.branch || 'HEAD']
      const r = g.runGit(p, args, 120000)
      return r.ok ? { ok: true, note: '推送完成' } : r
    })
  })
  on('git.fetch', (scope) => gitOp(scope, panel, '抓取', ['fetch', '--all', '--prune'], { slow: true, label: '正在抓取…', toast: '抓取完成' }))
  on('git.refresh', (scope) => deferred(scope, panel, '正在刷新…', '刷新', () => ({ ok: true, note: '已刷新' })))

  // 暂存
  on('git.stage-all', (scope) => gitOp(scope, panel, '暂存', ['add', '-A'], { toast: '已暂存全部改动' }))
  on('git.unstage-all', (scope) => gitOp(scope, panel, '取消暂存', ['reset'], { toast: '已取消全部暂存' }))

  // 提交
  on('commit.do', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return { toast: '还没有选择仓库' }
    const msg = argVal(event, 'msg')
    if (!msg) return { toast: '提交信息不能为空' }
    const stageAll = event?.value?.stageAll === true || event?.value?.stageAll === 'true'
    return direct(scope, panel, '提交', () => {
      if (stageAll) {
        const add = g.runGit(p, ['add', '-A'], 30000)
        if (!add.ok) return add
      }
      return g.runGit(p, ['commit', '-m', msg], 30000)
    }, { toast: '已提交' })
  })
  on('commit.amend', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return { toast: '还没有选择仓库' }
    const msg = argVal(event, 'msg')
    const args = msg ? ['commit', '--amend', '-m', msg] : ['commit', '--amend', '--no-edit']
    return direct(scope, panel, '修改提交', () => g.runGit(p, args, 30000), { toast: '已修改上次提交' })
  })

  // 文件差异 / 暂存
  on('file.open', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return { toast: '还没有选择仓库' }
    const file = argVal(event, 'path')
    if (!file) return { toast: '没有选中文件' }
    ui(scope).diff = { kind: 'file', path: file, staged: event?.value?.staged === true }
    return { open: 'panel:diff' }
  })
  on('file.stage', (scope, event) => {
    const file = argVal(event, 'path') || ui(scope).diff?.path
    if (!file) return { toast: '没有选中文件' }
    const s = ui(scope)
    return direct(scope, panel, '暂存', () => {
      const r = g.runGit(needRepo(scope), ['add', '--', file], 30000)
      if (r.ok && s.diff && s.diff.path === file) s.diff = { ...s.diff, staged: true }
      return r
    }, { toast: `已暂存 ${path.basename(file)}` })
  })
  on('file.unstage', (scope, event) => {
    const file = argVal(event, 'path') || ui(scope).diff?.path
    if (!file) return { toast: '没有选中文件' }
    const s = ui(scope)
    return direct(scope, panel, '取消暂存', () => {
      let r = g.runGit(needRepo(scope), ['reset', 'HEAD', '--', file], 30000)
      if (!r.ok) r = g.runGit(needRepo(scope), ['rm', '--cached', '--', file], 30000)
      if (r.ok && s.diff && s.diff.path === file) s.diff = { ...s.diff, staged: false }
      return r
    }, { toast: `已取消暂存 ${path.basename(file)}` })
  })
  on('file.history', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return { toast: '还没有选择仓库' }
    const file = argVal(event, 'path') || ui(scope).diff?.path
    if (!file) return { toast: '没有选中文件' }
    ui(scope).diff = { kind: 'history', path: file }
    return { open: 'panel:diff' }
  })

  // 提交图：分页加载（一批一批追加，不把全部历史一次铺开）与范围切换
  on('graph.more', (scope) => {
    const s = ui(scope)
    if (s.graphShown >= 120) return { toast: '已经显示最近 120 条提交' }
    s.graphShown = Math.min(120, s.graphShown + 12)
    return { patch: buildGraphData(scope), toast: '已加载更多提交' }
  })
  on('graph.scope', (scope) => {
    const s = ui(scope)
    s.graphScope = s.graphScope === 'all' ? 'branch' : 'all'
    return { patch: buildGraphData(scope), toast: s.graphScope === 'all' ? '显示全部提交' : '只看当前分支' }
  })
  on('commit.open', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return { toast: '还没有选择仓库' }
    const hash = pickedHash(scope, event)
    if (!hash) return { toast: '请先选择提交' }
    ui(scope).selectedCommit = hash
    ui(scope).diff = { kind: 'commit', hash }
    return { open: 'panel:diff', patch: buildGraphData(scope) }
  })
  on('commit.copy', (scope, event) => {
    const hash = pickedHash(scope, event)
    if (!hash) return { toast: '请先选择提交' }
    return { copy: hash, toast: '已复制提交哈希' }
  })
  on('commit.diff', (scope, event) => {
    const p = needRepo(scope)
    if (!p) return { toast: '还没有选择仓库' }
    const hash = pickedHash(scope, event)
    if (!hash) return { toast: '请先选择提交' }
    ui(scope).diff = { kind: 'commit', hash }
    return { open: 'panel:diff' }
  })
  on('commit.cherry', (scope, event) => {
    const hash = pickedHash(scope, event)
    if (!hash) return { toast: '请先选择提交' }
    return gitOp(scope, panel, '挑取', ['cherry-pick', hash], { toast: `已挑取 ${hash}` })
  })
  on('commit.revert', (scope, event) => {
    const hash = pickedHash(scope, event)
    if (!hash) return { toast: '请先选择提交' }
    return gitOp(scope, panel, '还原', ['revert', '--no-edit', hash], { toast: `已还原 ${hash}` })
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
    if (!name) return { toast: '请先选择分支' }
    return direct(scope, panel, '切换分支', () => {
      const r = g.runGit(needRepo(scope), ['checkout', name], 30000)
      if (r.ok) ui(scope).selectedCommit = null
      return r
    }, { toast: `已切换到 ${name}` })
  })
  on('branch.create', (scope, event) => {
    const name = argVal(event, 'name')
    if (!name) return { toast: '请先填写分支名' }
    if (/\s/.test(name)) return { toast: '分支名不能有空格' }
    return direct(scope, panel, '新建分支', () => g.runGit(needRepo(scope), ['checkout', '-b', name], 30000), { toast: `已新建并切换到 ${name}` })
  })
  on('branch.merge', (scope, event) => {
    const name = argVal(event, 'name') || ui(scope).pickedBranch
    if (!name) return { toast: '请先选择分支' }
    return gitOp(scope, panel, '合并', ['merge', '--no-edit', name], { slow: true, label: '正在合并…', toast: `已合并 ${name}` })
  })
  on('branch.rebase', (scope, event) => {
    const name = argVal(event, 'name') || ui(scope).pickedBranch
    if (!name) return { toast: '请先选择分支' }
    return gitOp(scope, panel, '变基', ['rebase', name], { slow: true, label: '正在变基…', toast: `已变基到 ${name}` })
  })
  on('branch.delete', () => ({})) // 由下方确认按钮执行

  // 储藏
  on('stash.push', (scope) => gitOp(scope, panel, '储藏', ['stash', 'push'], { toast: '已储藏当前改动' }))
  on('stash.pop', (scope, event) => {
    const ref = argVal(event, 'ref')
    const args = ref ? ['stash', 'pop', ref] : ['stash', 'pop']
    return gitOp(scope, panel, '恢复储藏', args, { toast: '已恢复储藏' })
  })

  // 标签
  on('tag.create', (scope, event) => {
    const name = argVal(event, 'name')
    if (!name) return { toast: '请先填写标签名' }
    return direct(scope, panel, '打标签', () => g.runGit(needRepo(scope), ['tag', name], 30000), { toast: `已打标签 ${name}` })
  })
  on('tag.delete', (scope, event) => {
    const name = argVal(event, 'name')
    if (!name) return { toast: '没有选中标签' }
    return direct(scope, panel, '删除标签', () => g.runGit(needRepo(scope), ['tag', '-d', name], 30000), { toast: `已删除标签 ${name}` })
  })

  // 远程
  on('remote.fetch', (scope) => gitOp(scope, panel, '抓取', ['fetch', '--all', '--prune'], { slow: true, label: '正在抓取…', toast: '抓取完成' }))

  // 确认类（confirm 组件）：event.value = { confirmed }
  on('danger.discard-file', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: '已取消' }
    const file = ui(scope).diff?.path || argVal(event, 'path')
    if (!file) return { toast: '没有选中文件' }
    return direct(scope, panel, '丢弃改动', () => {
      let r = g.runGit(needRepo(scope), ['checkout', '--', file], 30000)
      if (!r.ok) r = g.runGit(needRepo(scope), ['clean', '-f', '--', file], 30000)
      return r
    }, { toast: `已丢弃 ${path.basename(file)} 的改动` })
  })
  on('danger.reset-commit', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: '已取消' }
    const hash = ui(scope).selectedCommit
    if (!hash) return { toast: '请先在上方选择提交' }
    return gitOp(scope, panel, '重置', ['reset', '--mixed', hash], { toast: `已重置到 ${hash}，改动保留为未暂存` })
  })
  on('danger.delete-branch', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: '已取消' }
    const name = ui(scope).pickedBranch
    if (!name) return { toast: '请先在下拉框选择分支' }
    return direct(scope, panel, '删除分支', () => g.runGit(needRepo(scope), ['branch', '-d', name], 30000), {
      toast: `已删除分支 ${name}`,
    })
  })
  on('danger.stash-clear', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: '已取消' }
    return gitOp(scope, panel, '清空储藏', ['stash', 'clear'], { toast: '已清空储藏' })
  })
  on('danger.discard-all', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: '已取消' }
    return gitOp(scope, panel, '丢弃改动', ['checkout', '--', '.'], { slow: true, label: '正在丢弃…', toast: '已丢弃未暂存的改动' })
  })
  on('danger.reset-hard', (scope, event) => {
    if (event?.value?.confirmed !== true) return { toast: '已取消' }
    return gitOp(scope, panel, '硬重置', ['reset', '--hard', 'HEAD'], { slow: true, label: '正在重置…', toast: '已硬重置到 HEAD' })
  })

  return A
}

const VIEWS = { repo: repoView, graph: graphView, ops: opsView, diff: diffView }

function makeData(panel) {
  const builder = BUILDERS[panel]
  return (scope, emit) => {
    let first = true
    const tick = () => {
      try {
        emit(builder(scope, { initial: first }))
      } catch (e) {
        emit({ errorText: `读取仓库失败：${String(e?.message ?? e)}`.slice(0, 200) })
      }
      first = false
    }
    tick()
    const timer = setInterval(tick, 120_000)
    return () => clearInterval(timer)
  }
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    for (const panel of ['repo', 'graph', 'ops', 'diff']) {
      ctx.dshGo.panel(panel, {
        view: (scope, caps) => VIEWS[panel](scope, caps),
        data: makeData(panel),
        actions: actionsFor(panel),
      })
    }

    // 输入框上方的状态条：⎇ 分支 ↑↓ · 改动数，点按打开仓库面板。
    ctx.dshGo.strip('status-strip', (scope, emit) => {
      const tick = () => {
        try {
          const p = repoFor(scope)
          if (!g.isRepo(p)) return emit({ text: 'Git 未选择仓库', icon: 'fork', tone: 'muted' })
          const info = g.repoInfo(p)
          const st = g.statusLists(p)
          const changed = st.staged.length + st.unstaged.length + st.untracked.length
          const branch = info.detached ? `HEAD@${info.headShort}` : info.branch
          const sync = `${info.ahead ? `↑${info.ahead}` : ''}${info.behind ? `↓${info.behind}` : ''}`
          const text = `${branch}${sync ? ` ${sync}` : ''} · ${changed}改`
          emit({
            text: text.slice(0, 24),
            icon: 'fork',
            tone: st.conflicts.length ? 'bad' : changed ? 'warn' : 'good',
          })
        } catch {
          emit({ text: 'Git', icon: 'fork' })
        }
      }
      tick()
      const timer = setInterval(tick, 180_000)
      return () => clearInterval(timer)
    })
  })
}
