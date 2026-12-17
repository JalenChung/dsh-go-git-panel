// 各面板的数据构建器：data() 订阅推送与动作返回的 patch 都用同一套逻辑，保证一致。
// 注意：badge / codeBlock / 下拉选项 不收绑定，动态文本一律放 text / 列表 / 子节点里。
import * as g from './git.js'
import { parseCommits, renderGraphBlocks, IMG_H, BLOCK_ROWS } from './graph.js'
import { store, ui, repoFor } from './state.js'

function clip(s, n) {
  const t = String(s ?? '')
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

// Changes 页的复选框条目：label 文件名、description 状态、value 路径。
function optionItem(entry, staged) {
  const codeText = g.STATUS_TEXT[entry.code] ?? entry.code
  const where = entry.code === 'U' ? '冲突' : staged ? '已暂存' : entry.code === '?' ? '未跟踪' : '未暂存'
  return { label: clip(entry.path, 80), description: `${where} · ${codeText}`, value: entry.path }
}

// 提交身份的一组（本仓库 / 全局）：标题加粗，名字、邮箱各一行，标签灰、值正常。
function identityGroup(label, name, email) {
  const n = name || '未配置'
  const e = email || '未配置'
  return {
    text: `${label}\n名字：${n}\n邮箱：${e}`,
    spans: [
      { text: label, weight: 'semibold' },
      { text: '\n' },
      { text: '名字：', color: 'gray' },
      { text: n },
      { text: '\n' },
      { text: '邮箱：', color: 'gray' },
      { text: e },
    ],
  }
}

function baseOut(scope) {
  const s = ui(scope)
  const p = repoFor(scope)
  const id = g.gitIdentities(p && g.isRepo(p) ? p : null)
  const loc = identityGroup('本仓库', id.local.name, id.local.email)
  const glob = identityGroup('全局', id.global.name, id.global.email)
  return {
    errorText: s.error ? s.error.message : '',
    noteText: s.note ? `上次操作：${s.note}` : '',
    branch: '—',
    // 提交身份：本仓库 / 全局各一组，名字、邮箱分行显示。
    identityLocalText: loc.text,
    identityLocalSpans: loc.spans,
    identityGlobalText: glob.text,
    identityGlobalSpans: glob.spans,
  }
}

// 仓库基本信息（分支、领先落后），各面板共用。
function repoBase(scope, out) {
  const p = repoFor(scope)
  out.repoReady = false
  out.repoPath = ''
  out.syncText = ''
  if (!g.isRepo(p)) return null
  out.repoReady = true
  out.repoPath = clip(p, 60)
  const info = g.repoInfo(p)
  out.branch = info.detached ? `游离 HEAD@${info.headShort}` : info.branch
  out.syncText = info.upstream
    ? `${info.ahead ? `↑${info.ahead} ` : ''}${info.behind ? `↓${info.behind}` : ''}`.trim() || '与远程同步'
    : '没有上游分支'
  out.ahead = info.ahead
  out.behind = info.behind
  return p
}

// ── 首页：当前分支 → Changes 入口 → 提交图 ────────────────────────────
export function buildHomeData(scope) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.changeSummary = ''
  out.changeTone = 'muted'
  out.blocks = []
  out.graphActions = []
  out.graphCount = ''
  out.graphCaption = '点按任意提交查看它的全部文件差异。'
  const p = repoBase(scope, out)
  if (!p) {
    out.candidates = g.repoCandidates().map((c) => ({
      title: c.name,
      subtitle: clip(c.path, 60),
      icon: 'folder',
      action: { id: 'repo.use', args: { path: c.path } },
    }))
    return out
  }
  const st = g.statusLists(p)
  const conflicts = st.conflicts.length
  const changed = st.staged.length + st.unstaged.length + st.untracked.length
  // 入口灰字：∧提交待推送数  ∨远端待拉取数（类似 VSCode 底部状态栏）。
  out.changeSummary = `∧${out.ahead ?? 0}  ∨${out.behind ?? 0}`
  out.changeTone = conflicts ? 'bad' : changed ? 'warn' : 'good'
  // 提交图
  out.graphScopeLabel = s.graphScope === 'all' ? '范围：全部提交' : `范围：${out.branch}`
  const r = g.logGraph(p, { limit: s.graphShown + 1, scope: s.graphScope })
  const commits = r.ok ? parseCommits(r.stdout) : []
  const hasMore = commits.length > s.graphShown
  const shown = hasMore ? commits.slice(0, s.graphShown) : commits
  const total = g.commitCount(p, s.graphScope)
  out.graphCount = `已显示 ${shown.length} 条${total ? ` · 共 ${total} 条` : ''}${hasMore ? ' · 更早的提交按「加载更多」' : ''}`
  const graphActions = [{ label: '刷新', action: 'git.refresh' }]
  if (hasMore) graphActions.push({ label: '加载更多', action: 'graph.more', style: 'primary' })
  graphActions.push({ label: s.graphScope === 'all' ? '只看当前分支' : '看全部提交', action: 'graph.scope' })
  out.graphActions = graphActions
  if (!shown.length) {
    out.blocks = [{ type: 'emptyState', title: '还没有提交', message: '提交一次改动后，这里会画出提交图。', icon: 'chart' }]
    return out
  }
  const { images, geom } = renderGraphBlocks(shown)
  for (let from = 0; from < shown.length; from += BLOCK_ROWS) {
    out.blocks.push({
      type: 'row',
      style: { columns: [1, 1], gap: 'S', align: 'start' },
      children: [
        { type: 'image', src: images[from / BLOCK_ROWS], alt: '提交图', aspect: geom.width / IMG_H },
        { type: 'list', items: shown.slice(from, from + BLOCK_ROWS).map(commitRow) },
      ],
    })
  }
  // 超过一块时块间有 App 强制的 8dp 缝（软件的图片高度限制所致），说明一下免得被当成历史断开。
  if (out.blocks.length > 1) {
    out.graphCaption = '点按任意提交查看它的全部文件差异。图中的小断口是分块渲染的接缝，由软件的图片高度限制导致，不是历史断开。'
  }
  return out
}

// ── 提交图行 ──────────────────────────────────────────────────────────
function commitRow(c) {
  // 图里是图形+时间；行里上行提交说明、下行提交人（灰），行可点进差异页。
  return {
    title: clip(c.subject, 120),
    subtitle: clip(c.author, 40),
    action: { id: 'commit.open', args: { hash: c.short } },
  }
}

// ── 分支操作：分支卡片 + 同步 / 身份 / 储藏 / 标签 / 远程 / 仓库 / 危险 ──
export function buildBranchesData(scope, { initial = false } = {}) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.remoteUrl = '未配置'
  const p = repoBase(scope, out)
  if (!p) return out
  const info = g.repoInfo(p)
  const rem = g.remotes(p)
  if (rem.length) out.remoteUrl = rem[0].url
  if (initial) out.branchPick = info.detached ? '' : info.branch
  return out
}

// ── Changes：已暂存 → 提交；未暂存 → 暂存 ────────────────────────────
// 每个文件一行（点按进差异页 + 单文件暂存按钮），列表截断保护视图预算。
const CHANGE_LIMIT = 12

// 「全选」伪条目的取值标记：勾上它 = 全选，取消 = 清空。
export const ALL_PICK = '__all__'

// 列表里实际显示的文件路径（复选框条目顺序与截断规则与构建器一致）。
export function listedChangePaths(p, side) {
  const st = g.statusLists(p)
  const list = side === 'staged' ? st.staged : [...st.conflicts, ...st.unstaged, ...st.untracked]
  return list.slice(0, CHANGE_LIMIT).map((e) => e.path)
}

// 规范化勾选：显示的文件全勾上时带上「全选」标记（条目显示为已勾选），否则去掉标记。
export function normalizePicks(shownPaths, files) {
  const set = new Set((files ?? []).filter((x) => x !== ALL_PICK && shownPaths.includes(x)))
  const done = shownPaths.length > 0 && shownPaths.every((x) => set.has(x))
  return done ? [ALL_PICK, ...shownPaths] : [...set]
}

export function buildChangesData(scope) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.stagedTitle = 'Staged Changes（0）'
  out.changeTitle = 'Changes（0）'
  out.stagedRows = []
  out.changeRows = []
  out.stagedPicks = []
  out.changePicks = []
  out.tagItems = []
  out.stashItems = []
  out.stagedPickAllLabel = '全选'
  out.changePickAllLabel = '全选'
  out.stagedMore = ''
  out.changeMore = ''
  out.quickText = '同步操作 ∧0  ∨0'
  out.quickSpans = [{ text: '同步操作 ∧0  ∨0', weight: 'semibold' }]
  out.conflictText = ''
  s.conflictHint = false
  const p = repoBase(scope, out)
  if (!p) {
    out.stagedMore = '还没有选择仓库，回到「首页」选择或克隆一个仓库。'
    s.moreText = { staged: out.stagedMore, changes: '' }
    return out
  }
  const st = g.statusLists(p)
  const staged = st.staged
  // 冲突也算「还没暂存」，排在最前面，优先处理。
  const changes = [...st.conflicts, ...st.unstaged, ...st.untracked]
  // 四项统计（彩色版）：✱改动 ∧待推送 ∨待拉取 ！冲突。
  // 放在数据里（而不是视图里现算），慢操作完成后的补丁也能刷新它。
  const stagedAdded = st.staged.filter((e) => e.code === 'A').length
  const changed = st.staged.length + st.unstaged.length - stagedAdded
  const ahead = out.ahead ?? 0
  const behind = out.behind ?? 0
  const conflicts = st.conflicts.length
  out.quickText = `✱${changed}  ∧${ahead}  ∨${behind}  ！${conflicts}`
  out.quickSpans = [
    { text: '✱', weight: 'bold', color: '#FFD700' },
    { text: String(changed), weight: 'semibold', color: '#FFD700' },
    { text: '  ', weight: 'semibold' },
    { text: '∧', weight: 'bold', color: 'green' },
    { text: String(ahead), weight: 'semibold', color: 'green' },
    { text: '  ', weight: 'semibold' },
    { text: '∨', weight: 'bold', color: 'blue' },
    { text: String(behind), weight: 'semibold', color: 'blue' },
    { text: '  ', weight: 'semibold' },
    { text: '！', weight: 'bold', color: 'red' },
    { text: String(conflicts), weight: 'semibold', color: 'red' },
  ]
  // 冲突警示：有冲突期间 Changes 页顶部显示红条，提醒先解决冲突。
  s.conflictHint = st.conflicts.length > 0
  out.conflictText = st.conflicts.length
    ? `有 ${st.conflicts.length} 个文件冲突：这是文件内容的冲突，点开下面标「冲突」的文件改好内容，解决后暂存并提交。`
    : ''
  out.stagedTitle = `Staged Changes（${staged.length}）`
  out.changeTitle = `Changes（${changes.length}）`
  // 标签（Changes 页底部）：点按删除。
  out.tagItems = g.branches(p).tags.map((t) => ({
    title: t,
    icon: 'flag',
    action: { id: 'tag.delete', args: { name: t } },
  }))
  // 储藏（Changes 页底部）：点按恢复。
  out.stashItems = g.stashes(p).map((it) => ({
    title: clip(it.text, 60),
    subtitle: it.ref,
    icon: 'archive',
    action: { id: 'stash.pop', args: { ref: it.ref } },
  }))
  out.stagedRows = staged.slice(0, CHANGE_LIMIT).map((e) => optionItem(e, true))
  out.changeRows = changes.slice(0, CHANGE_LIMIT).map((e) => optionItem(e, false))
  // 勾选状态（多选暂存 / 取消暂存）：刷新后保留，文件已消失的自动清掉。
  const shownStaged = out.stagedRows.map((r) => r.value)
  const shownChanges = out.changeRows.map((r) => r.value)
  s.picksStaged = normalizePicks(shownStaged, s.picksStaged)
  s.picks = normalizePicks(shownChanges, s.picks)
  out.stagedPicks = [...s.picksStaged]
  out.changePicks = [...s.picks]
  // 「全选 / 取消全选」做成列表最后一项（列表为空时不出现）。
  out.stagedPickAllLabel = s.picksStaged.includes(ALL_PICK) ? '取消全选' : '全选'
  out.changePickAllLabel = s.picks.includes(ALL_PICK) ? '取消全选' : '全选'
  if (out.stagedRows.length) out.stagedRows.push({ label: out.stagedPickAllLabel, value: ALL_PICK })
  if (out.changeRows.length) out.changeRows.push({ label: out.changePickAllLabel, value: ALL_PICK })
  out.stagedMore = staged.length > CHANGE_LIMIT
    ? `…还有 ${staged.length - CHANGE_LIMIT} 个已暂存文件没列出。`
    : staged.length ? '' : '还没有已暂存的文件，在下面勾选后「暂存所选」。'
  out.changeMore = changes.length > CHANGE_LIMIT
    ? `…还有 ${changes.length - CHANGE_LIMIT} 个改动没列出。`
    : changes.length ? '' : '工作区是干净的，没有未暂存的改动。'
  // 视图按这个标志决定要不要画提示行，避免空行撑出空隙。
  s.moreText = { staged: out.stagedMore, changes: out.changeMore }
  return out
}

// diff → 分段的等宽着色文本节点（+ 绿 − 红 @@ 蓝，其余灰）。
function lineClass(line) {
  if (line.startsWith('+++') || line.startsWith('---')) return 'gray'
  if (line.startsWith('+')) return 'green'
  if (line.startsWith('-')) return 'red'
  if (line.startsWith('@@')) return 'blue'
  if (/^(diff |index |new file|deleted file|rename |old mode|new mode)/.test(line)) return 'gray'
  return null
}

export function diffChunks(text) {
  const lines = String(text ?? '').split('\n')
  const chunks = []
  let buf = []
  const flush = () => {
    if (!buf.length) return
    const runs = []
    for (const line of buf) {
      const cls = lineClass(line)
      const last = runs[runs.length - 1]
      if (last && last.cls === cls) last.text += `\n${line}`
      else runs.push({ cls, text: line })
    }
    const spans = runs.slice(0, 32).map((r) => (r.cls ? { text: r.text, color: r.cls, mono: true } : { text: r.text, mono: true }))
    chunks.push({ type: 'text', text: buf.join('\n'), spans, style: { size: 'mono', maxLines: 20 } })
    buf = []
  }
  let at = 0
  while (at < lines.length && chunks.length < 6) {
    buf.push(lines[at++])
    if (buf.length >= 16 || buf.join('\n').length > 1500) flush()
  }
  flush()
  const truncated = at < lines.length
  if (!chunks.length) chunks.push({ type: 'text', text: '（没有可显示的差异）', tone: 'muted' })
  if (truncated) chunks.push({ type: 'text', text: '…（差异过长，只显示前面部分）', tone: 'muted' })
  return chunks
}

export function buildDiffData(scope) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.diffKind = 'none'
  out.diffLabel = '在首页点按一个提交，或在 Changes 里点按一个文件。'
  out.diffPath = ''
  out.diffHash = ''
  out.diffInfo = []
  out.diffChunks = [{ type: 'text', text: '（还没有选择差异）', tone: 'muted' }]
  const p = repoBase(scope, out)
  if (!s.diff || !p) return out
  const d = s.diff
  if (d.kind === 'history') {
    const h = g.fileHistory(p, d.path)
    out.diffKind = 'history'
    out.diffLabel = `提交历史 · ${d.path}`
    out.diffPath = d.path ?? ''
    out.diffChunks = [{ type: 'text', text: h.text || '（这个文件还没有提交历史）', style: { size: 'mono', maxLines: 20 } }]
    if (!h.ok && h.stderr) out.errorText = g.humanError('查看历史', h)
    return out
  }
  const r = g.diffFor(p, d)
  out.diffKind = d.kind
  out.diffLabel = r.label
  out.diffPath = d.path ?? ''
  out.diffHash = d.hash ?? ''
  out.diffChunks = diffChunks(r.text)
  if (d.kind === 'commit') {
    // 提交差异：补上作者、时间、标签和提交说明，省得回提交图再看一遍。
    const det = g.commitDetail(p, d.hash)
    if (det) {
      out.diffLabel = `提交 ${det.short} · ${det.subject}`
      out.diffInfo = [
        {
          type: 'keyValue',
          items: [
            ['提交', det.short],
            ['作者', clip(det.author, 40)],
            ['时间', det.date],
            ['标签', det.refs ? clip(det.refs, 40) : '—'],
          ],
        },
        ...(det.body ? [{ type: 'text', text: clip(det.body, 600), tone: 'muted', style: { size: 'caption', maxLines: 6 } }] : []),
      ]
    }
  }
  if (!r.ok && r.stderr) out.errorText = g.humanError('查看差异', r)
  return out
}
