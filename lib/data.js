// 各面板的数据构建器：data() 订阅推送与动作返回的 patch 都用同一套逻辑，保证一致。
// 注意：badge / codeBlock / 下拉选项 不收绑定，动态文本一律放 text / 列表 / 子节点里。
import * as g from './git.js'
import * as ssh from './ssh.js'
import * as token from './token.js'
import { graphGeometry, parseCommits, renderGraphBlocks, renderInlineGraphItems, IMG_H, BLOCK_ROWS } from './graph.js'
import { store, ui, repoFor, sessionWorkspace } from './state.js'
import { L } from './i18n.js'

function clip(s, n) {
  const t = String(s ?? '')
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

// Changes 页的复选框条目：label 文件名、description 状态、value 路径。
function optionItem(entry, staged) {
  const codeText = g.statusText(entry.code)
  const where = entry.code === 'U'
    ? L('冲突', 'conflict')
    : staged ? L('已暂存', 'staged') : entry.code === '?' ? L('未跟踪', 'untracked') : L('未暂存', 'unstaged')
  return { label: clip(entry.path, 80), description: `${where} · ${codeText}`, value: entry.path }
}

// 提交身份的一组（本仓库 / 全局）：标题加粗，名字、邮箱各一行，标签灰、值正常。
function identityGroup(label, name, email) {
  const n = name || L('未配置', 'not set')
  const e = email || L('未配置', 'not set')
  const nameLabel = L('名字：', 'Name: ')
  const emailLabel = L('邮箱：', 'Email: ')
  return {
    text: `${label}\n${nameLabel}${n}\n${emailLabel}${e}`,
    spans: [
      { text: label, weight: 'semibold' },
      { text: '\n' },
      { text: nameLabel, color: 'gray' },
      { text: n },
      { text: '\n' },
      { text: emailLabel, color: 'gray' },
      { text: e },
    ],
  }
}

function baseOut(scope) {
  const s = ui(scope)
  const p = repoFor(scope)
  const id = g.gitIdentities(p && g.isRepo(p) ? p : null)
  const loc = identityGroup(L('本仓库', 'This repo'), id.local.name, id.local.email)
  const glob = identityGroup(L('全局', 'Global'), id.global.name, id.global.email)
  return {
    errorText: '',
    noteText: s.note ? L(`上次操作：${s.note}`, `Last action: ${s.note}`) : '',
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
  out.branchAuthor = L('未设置身份', 'Identity not set')
  if (!g.isRepo(p)) return null
  out.repoReady = true
  out.repoPath = clip(p, 60)
  const info = g.repoInfo(p)
  out.branch = info.detached ? L(`游离 HEAD@${info.headShort}`, `detached HEAD@${info.headShort}`) : info.branch
  out.syncText = info.upstream
    ? `${info.ahead ? `↑${info.ahead} ` : ''}${info.behind ? `↓${info.behind}` : ''}`.trim() || L('与远程同步', 'up to date')
    : L('没有上游分支', 'no upstream')
  out.ahead = info.ahead
  out.behind = info.behind
  const authorChars = Array.from(info.author || '')
  out.branchAuthor = authorChars.length
    ? `${authorChars.slice(0, 32).join('')}${authorChars.length > 32 ? '…' : ''}`
    : L('未设置身份', 'Identity not set')
  return p
}

// 分支操作页里的初始化 Git、SSH、HTTPS Token 共用数据。
// 输入框初始值只在首次打开（initial）时给，避免定时刷新把用户正在输入的内容冲掉。
function setupData(scope, { initial = false, p = null, hasRepo = false } = {}) {
  const s = ui(scope)
  const out = {}
  const remote = hasRepo && p ? (g.remotes(p)[0]?.url ?? '') : ''
  const parsed = remote ? ssh.parseRemote(remote) : null
  const sshTarget = remote ? ssh.sshTargetFromRemote(remote) : null

  // ── 初始化 Git ────────────────────────────────────────────────
  if (initial) {
    const ws = sessionWorkspace(scope)
    out.initPathInput = ws && !g.repoTop(ws) ? ws : ''
    out.initBranchInput = g.defaultInitBranch()
  }

  // ── SSH 密钥 ──────────────────────────────────────────────────
  const sshState = ssh.scanSshState()
  const activePath = ssh.activeKeyPath()
  const activeKey = sshState.keys.find((k) => k.path === activePath) ?? ssh.activeKeyInfo()
  const hasMaterial = sshState.keys.length > 0 || sshState.unpaired.length > 0
  const missing = []
  if (!sshState.tools.ssh) missing.push('ssh')
  if (!sshState.tools.keygen) missing.push('ssh-keygen')

  s.sshShowMissing = !sshState.tools.ready
  s.sshShowGenerate = sshState.tools.ready && !hasMaterial
  s.sshHasPair = sshState.keys.length > 0
  s.sshHasUnpaired = sshState.unpaired.length > 0
  s.sshHasActive = !!activeKey
  s.sshShowTest = sshState.tools.ready && !!activeKey
  s.sshHasFingerprint = !!(s.sshFingerprint && s.sshFingerprint.value)

  if (!sshState.tools.ready) {
    out.sshMissingText = L(
      `缺少 OpenSSH：${missing.join('、')}。先安装 openssh-client，才能生成和测试 SSH 密钥。`,
      `OpenSSH is missing (${missing.join(', ')}). Install openssh-client to generate and test SSH keys.`,
    )
  }
  out.sshInstallCommand = ssh.installCommand
  out.sshKeysSummary = sshState.keys.length
    ? L(`已发现 ${sshState.keys.length} 把 SSH 密钥，不会重复生成。`, `${sshState.keys.length} SSH key(s) found; no duplicates will be generated.`)
    : L('没有发现已有 SSH 密钥。', 'No existing SSH key found.')
  out.sshKeyItems = sshState.keys.slice(0, 8).map((key) => ({
    title: clip(`${key.name} · ${key.type}`, 60),
    subtitle: clip(`${key.fingerprint} · ${key.primary ? L('本机 ~/.ssh', 'device ~/.ssh') : key.dir}`, 110),
    icon: 'terminal',
    trailing: activePath === key.path ? L('使用中', 'in use') : L('使用', 'use'),
    action: { id: 'ssh-use', args: { path: key.path } },
  }))
  if (sshState.unpaired.length) {
    const names = sshState.unpaired.slice(0, 3).map((k) => k.name).join('、')
    out.sshUnpairedText = L(
      `发现 ${sshState.unpaired.length} 个缺少 .pub 的私钥（${names}${sshState.unpaired.length > 3 ? ' 等' : ''}），没有生成新密钥。`,
      `${sshState.unpaired.length} private key(s) without a .pub file were found (${names}${sshState.unpaired.length > 3 ? ', …' : ''}); no new key was generated.`,
    )
  }
  if (activeKey) {
    out.sshActiveName = activeKey.name
    out.sshFingerprintText = activeKey.fingerprint
    out.sshPublicKeyText = clip(activeKey.publicKey, 900)
    out.sshActivePathText = clip(activeKey.path, 90)
  }
  if (initial) {
    out.sshHostInput = sshTarget ? `${sshTarget.host}${sshTarget.port ? `:${sshTarget.port}` : ''}` : ''
    out.sshUserInput = sshTarget?.user || 'git'
  }
  const sshUrl = remote ? ssh.httpsToSshUrl(remote) : null
  s.sshCanConvert = !!sshUrl && !!activeKey
  s.sshRemoteIsSsh = parsed?.scheme === 'ssh'
  if (sshUrl) {
    out.sshConvertText = clip(L(
      `当前远端：${token.redactSecrets(remote)} → ${sshUrl}`,
      `Current remote: ${token.redactSecrets(remote)} → ${sshUrl}`,
    ), 240)
  }
  s.sshShowAdd = !!(activeKey && sshTarget && ssh.platformAddUrl(sshTarget.host))
  out.sshAddUrl = activeKey && sshTarget ? ssh.platformAddUrl(sshTarget.host) : ''
  if (s.sshHasFingerprint) {
    out.sshLastFingerprintText = clip(L(
      `主机指纹（${s.sshFingerprint.host}）：${s.sshFingerprint.value}`,
      `Host fingerprint (${s.sshFingerprint.host}): ${s.sshFingerprint.value}`,
    ), 220)
  }

  // ── HTTPS Token ───────────────────────────────────────────────
  const tokens = token.listTokens()
  const httpsParsed = parsed?.scheme === 'https' ? parsed : null
  const remoteHost = httpsParsed ? `${httpsParsed.host}${httpsParsed.port ? `:${httpsParsed.port}` : ''}` : ''
  const savedForRemote = remoteHost ? tokens.find((t) => t.host === remoteHost) : null
  const remoteUser = httpsParsed?.user || savedForRemote?.user || ''

  const uiTarget = s.tokenTarget
  let target = null
  if (uiTarget && typeof uiTarget.host === 'string' && uiTarget.host.trim() !== '') {
    const host = uiTarget.host.trim().toLowerCase()
    const user = String(uiTarget.user ?? '').trim()
    if (user) target = { host, user }
  }
  if (!target && remoteHost && remoteUser) target = { host: remoteHost, user: remoteUser }
  if (!target && tokens.length === 1) target = tokens[0]

  s.tokenTargetReady = !!target
  s.tokenShowSaved = tokens.length > 0
  s.tokenShowMore = tokens.length > 8
  s.tokenRemoteHttps = !!httpsParsed
  s.tokenCanTest = !!httpsParsed && tokens.some((t) => t.host === remoteHost)
  s.tokenShowDelete = !!target && tokens.some((t) => t.host === target.host && t.user === target.user)
  if (initial) {
    out.tokenHostInput = uiTarget?.host || target?.host || remoteHost || ''
    out.tokenUserInput = uiTarget?.user || target?.user || remoteUser || ''
  }
  out.tokenTargetText = target
    ? L(`Token 目标：${target.host} / ${target.user}`, `Token target: ${target.host} / ${target.user}`)
    : L('Token 目标：未设置', 'Token target: not set')
  out.tokenSavedItems = tokens.slice(0, 8).map((item) => ({
    title: item.host,
    subtitle: `${item.user || '—'} · ********`,
    icon: 'save',
    action: { id: 'token-pick', args: { host: item.host, user: item.user } },
  }))
  if (tokens.length > 8) {
    out.tokenMoreText = L(`还有 ${tokens.length - 8} 条凭据未列出。`, `${tokens.length - 8} more credential(s) not listed.`)
  }

  return out
}

// ── 首页：当前分支 → Changes 入口 → 提交图 ────────────────────────────
export function buildHomeData(scope, { initial = false } = {}) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.changeSummary = ''
  out.changeTone = 'muted'
  out.blocks = []
  out.graphActions = []
  out.graphCount = ''
  out.graphCaption = L('点按任意提交查看它的全部文件差异。', 'Tap a commit to view all its file diffs.')
  const setupRepo = repoFor(scope)
  Object.assign(out, setupData(scope, {
    initial,
    p: setupRepo,
    hasRepo: g.isRepo(setupRepo),
  }))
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
  out.graphScopeLabel = s.graphScope === 'all'
    ? L('范围：全部提交', 'Scope: all commits')
    : L(`范围：${out.branch}`, `Scope: ${out.branch}`)
  const r = g.logGraph(p, { limit: s.graphShown + 1, scope: s.graphScope })
  const commits = r.ok ? parseCommits(r.stdout) : []
  let hasMore = commits.length > s.graphShown
  let shown = hasMore ? commits.slice(0, s.graphShown) : commits
  let compactBudgetLimited = false
  const total = g.commitCount(p, s.graphScope)
  const graphActions = [{ label: L('刷新', 'Refresh'), action: 'git.refresh' }]
  graphActions.push({
    label: s.graphScope === 'all' ? L('只看当前分支', 'Current branch only') : L('看全部提交', 'All commits'),
    action: 'graph.scope',
  })
  graphActions.push({
    label: s.graphLayout === 'split' ? L('满宽图文', 'Full-width graph') : L('普通图文', 'Split graph'),
    action: 'graph.layout',
  })
  out.graphActions = graphActions
  // 「加载更多」放在提交图下方，只在还有更早提交时出现。
  if (!shown.length) {
    s.graphHasMore = false
    out.graphCount = L('已显示 0 条', 'Showing 0')
    out.blocks = [{
      type: 'emptyState',
      title: L('还没有提交', 'No commits yet'),
      message: L('提交一次改动后，这里会画出提交图。', 'The graph appears after your first commit.'),
      icon: 'chart',
    }]
    return out
  }
  if (s.graphLayout === 'compact') {
    const { items, geom } = renderInlineGraphItems(shown)
    const galleries = items.map((item) => ({
      src: item.src,
      alt: item.subject || item.short,
      action: item.action,
    }))
    // 原生数据上限 32KiB；逐张放入，给标题、状态和其他绑定留出余量。
    out.graphCaption = L(
      '满宽连续图文：每张提交图占满整行，点按图片查看完整差异。',
      'Full-width inline graph: each commit picture fills the row. Tap a picture to view its full diff.',
    )
    let keep = galleries.length
    const buildGalleries = () => {
      out.blocks = []
      for (let from = 0; from < keep; from += 24) {
        out.blocks.push({
          type: 'gallery',
          columns: 1,
          aspect: geom.width / geom.height,
          items: galleries.slice(from, Math.min(from + 24, keep)),
        })
      }
    }
    buildGalleries()
    while (keep > 1 && Buffer.byteLength(JSON.stringify(out)) > 28_000) {
      keep--
      compactBudgetLimited = true
      buildGalleries()
    }
    shown = shown.slice(0, keep)
  } else {
    const geom = graphGeometry(shown, { maxWidth: 151 })
    const ordinary = ordinaryGraphLayout(geom.width)
    if (!ordinary) {
      // 原生两列最小宽度无法容纳小泳道图时，不压平图宽；改用连续图文卡片。
      const { items, geom: inlineGeom } = renderInlineGraphItems(shown)
      let keep = items.length
      const buildOrdinaryGalleries = () => {
        out.blocks = []
        for (let from = 0; from < keep; from += 24) {
          out.blocks.push({
            type: 'gallery',
            columns: 1,
            aspect: inlineGeom.width / inlineGeom.height,
            items: items.slice(from, Math.min(from + 24, keep)).map((item) => ({
              src: item.src,
              alt: item.subject || item.short,
              action: item.action,
            })),
          })
        }
      }
      buildOrdinaryGalleries()
      while (keep > 1 && Buffer.byteLength(JSON.stringify(out)) > 28_000) {
        keep--
        compactBudgetLimited = true
        buildOrdinaryGalleries()
      }
      shown = shown.slice(0, keep)
      out.graphCaption = L(
        '图宽按泳道数量计算，满宽提交图占满整行，提交文字紧接图区。点按提交图片查看完整差异。',
        'The graph width follows the lane count, the commit picture fills the row, and text fills the remaining space. Tap a commit picture to view its full diff.',
      )
    } else {
      const { images, geom: blockGeom } = renderGraphBlocks(shown)
      for (let from = 0; from < shown.length; from += BLOCK_ROWS) {
        out.blocks.push({
          type: 'row',
          style: { columns: ordinary.columns, gap: 'none', align: 'start', padding: ordinary.padding === 0 ? 'none' : ordinary.padding === 8 ? 'S' : 'M' },
          children: [
            {
              type: 'stack',
              children: [
                { type: 'image', src: images[from / BLOCK_ROWS], alt: L('提交图', 'Commit graph'), aspect: blockGeom.width / IMG_H },
              ],
            },
            { type: 'list', items: shown.slice(from, from + BLOCK_ROWS).map(commitRow) },
          ],
        })
      }
      if (out.blocks.length > 1) {
        out.graphCaption = L(
          '点按任意提交查看它的全部文件差异。图中的小断口是分块渲染的接缝，不是历史断开。',
          'Tap a commit to view all its file diffs. Small gaps in the graph are seams from block rendering, not breaks in history.',
        )
      }
    }
  }
  s.graphHasMore = hasMore && !compactBudgetLimited
  out.graphCount = L(
    `已显示 ${shown.length} 条${total ? ` · 共 ${total} 条` : ''}${compactBudgetLimited ? ' · 图文卡已达数据上限' : hasMore ? ' · 更早的提交按「加载更多」' : ''}`,
    `Showing ${shown.length}${total ? ` of ${total}` : ''}${compactBudgetLimited ? ' · compact data limit reached' : hasMore ? ' · tap "Load more" for older commits' : ''}`,
  )
  if (compactBudgetLimited) {
    out.graphCaption = L(
      '连续图文已达原生数据上限，点按图片查看差异；切回普通图文可显示更多历史。',
      'Inline graph reached the native data limit. Tap a picture for its diff; switch to split layout for more history.',
    )
  }
  return out
}

const ORDINARY_CONTENT_W = 311.38 // 当前普通页面扣除原生页边距与卡片边距后的内容宽
const ORDINARY_GAP = 0 // 图文紧接，不留额外行间距
const ORDINARY_MIN_COLUMN = 136

// 原生 v2 行的 columns 是 1–12 的整数权重，padding 支持 none/S/M。
// 选出左列不小于图宽且最接近图宽的组合；图片 aspect=图宽/320，
// 因此图片元素宽度严格等于泳道图宽，文字列紧接其后。
export function ordinaryGraphLayout(graphWidth) {
  let best = null
  for (const padding of [0, 8, 12]) {
    const free = ORDINARY_CONTENT_W - padding * 2 - ORDINARY_GAP
    for (let left = 1; left <= 12; left++) {
      for (let right = 1; right <= 12; right++) {
        const leftWidth = free * left / (left + right)
        const rightWidth = free * right / (left + right)
        if (leftWidth + 1e-6 < ORDINARY_MIN_COLUMN || rightWidth + 1e-6 < ORDINARY_MIN_COLUMN) continue
        if (leftWidth + 1e-6 < graphWidth) continue
        const score = Math.abs(leftWidth - graphWidth)
        if (!best || score < best.score) {
          best = { columns: [left, right], padding, leftWidth, score }
        }
      }
    }
  }
  return best && best.score <= 2 ? best : null
}

export function ordinaryGraphColumns(graphWidth) {
  return ordinaryGraphLayout(graphWidth)?.columns ?? null
}

// ── 提交图行 ──────────────────────────────────────────────────────────
function commitRow(c) {
  // 图片不再画时间；右侧上行提交说明，下行提交人与时间，行可点进差异页。
  return {
    title: clip(c.subject, 120),
    subtitle: `${clip(c.author, 40)}${c.date ? ` · ${clip(c.date, 24)}` : ''}`,
    trailing: c.short,
    action: { id: 'commit.open', args: { hash: c.short } },
  }
}

// ── 分支操作：分支卡片 + 仓库 ─────────────────────────────────────────
export function buildBranchesData(scope, { initial = false } = {}) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.remoteUrl = L('未配置', 'not set')
  const p = repoBase(scope, out)
  Object.assign(out, setupData(scope, { initial, p, hasRepo: !!p }))
  if (initial) {
    const id = g.gitIdentities(p)
    out.cfgName = id.local.name || id.global.name
    out.cfgEmail = id.local.email || id.global.email
    out.cfgGlobal = false
  }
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
  out.stagedTitle = L('Staged Changes（0）', 'Staged Changes (0)')
  out.changeTitle = L('Changes（0）', 'Changes (0)')
  out.stagedRows = []
  out.changeRows = []
  out.conflictItems = []
  out.conflictMore = ''
  s.conflictMore = ''
  out.stagedPicks = []
  out.changePicks = []
  out.tagItems = []
  out.stashItems = []
  out.stagedPickAllLabel = L('全选', 'Select all')
  out.changePickAllLabel = L('全选', 'Select all')
  out.stagedMore = ''
  out.changeMore = ''
  out.quickText = '✱0  ∧0  ∨0  ！0'
  out.quickSpans = [{ text: '✱0  ∧0  ∨0  ！0', weight: 'semibold' }]
  out.conflictText = ''
  s.conflictHint = false
  const p = repoBase(scope, out)
  if (!p) {
    out.stagedMore = L('还没有选择仓库，回到「首页」选择或克隆一个仓库。', 'No repository selected. Go to Home to pick or clone one.')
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
    ? L(
        `有 ${st.conflicts.length} 个文件冲突：这是文件内容的冲突，点开下面标「冲突」的文件改好内容，解决后暂存并提交。`,
        `${st.conflicts.length} file conflict(s): these are content conflicts. Open the files marked "conflict" below, fix them, then stage and commit.`,
      )
    : ''
  out.stagedTitle = L(`Staged Changes（${staged.length}）`, `Staged Changes (${staged.length})`)
  out.changeTitle = L(`Changes（${changes.length}）`, `Changes (${changes.length})`)
  // 「更多」里的冲突处理只列文件冲突；列表操作直接打开该文件差异。
  out.conflictItems = st.conflicts.slice(0, CHANGE_LIMIT).map((e) => ({
    title: clip(e.path, 80),
    subtitle: g.statusText(e.code),
    icon: 'diff',
    tone: 'bad',
    action: { id: 'file.open', args: { path: e.path } },
  }))
  s.conflictMore = st.conflicts.length > CHANGE_LIMIT
    ? L(`…还有 ${st.conflicts.length - CHANGE_LIMIT} 个冲突文件没列出，请在 Changes 中查看。`, `…${st.conflicts.length - CHANGE_LIMIT} more conflict(s) not listed. View them in Changes.`)
    : ''
  out.conflictMore = s.conflictMore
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
  out.stagedPickAllLabel = s.picksStaged.includes(ALL_PICK) ? L('取消全选', 'Deselect all') : L('全选', 'Select all')
  out.changePickAllLabel = s.picks.includes(ALL_PICK) ? L('取消全选', 'Deselect all') : L('全选', 'Select all')
  if (out.stagedRows.length) out.stagedRows.push({ label: out.stagedPickAllLabel, value: ALL_PICK })
  if (out.changeRows.length) out.changeRows.push({ label: out.changePickAllLabel, value: ALL_PICK })
  out.stagedMore = staged.length > CHANGE_LIMIT
    ? L(`…还有 ${staged.length - CHANGE_LIMIT} 个已暂存文件没列出。`, `…${staged.length - CHANGE_LIMIT} more staged file(s) not listed.`)
    : staged.length ? '' : L('还没有已暂存的文件，在下面勾选后「暂存所选」。', 'Nothing staged yet. Check files below and tap "Stage selected".')
  out.changeMore = changes.length > CHANGE_LIMIT
    ? L(`…还有 ${changes.length - CHANGE_LIMIT} 个改动没列出。`, `…${changes.length - CHANGE_LIMIT} more change(s) not listed.`)
    : changes.length ? '' : L('工作区是干净的，没有未暂存的改动。', 'Working tree is clean. No unstaged changes.')
  // 视图按这个标志决定要不要画提示行，避免空行撑出空隙。
  s.moreText = { staged: out.stagedMore, changes: out.changeMore, conflicts: s.conflictMore }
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
  if (!chunks.length) chunks.push({ type: 'text', text: L('（没有可显示的差异）', '(no diff to show)'), tone: 'muted' })
  if (truncated) chunks.push({ type: 'text', text: L('…（差异过长，只显示前面部分）', '…(diff too long, showing the first part only)'), tone: 'muted' })
  return chunks
}

export function buildDiffData(scope) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.diffKind = 'none'
  out.diffLabel = L('在首页点按一个提交，或在 Changes 里点按一个文件。', 'Tap a commit on Home, or a file in Changes.')
  out.diffPath = ''
  out.diffHash = ''
  out.diffInfo = []
  out.diffChunks = [{ type: 'text', text: L('（还没有选择差异）', '(no diff selected)'), tone: 'muted' }]
  const p = repoBase(scope, out)
  if (!s.diff || !p) return out
  const d = s.diff
  if (d.kind === 'history') {
    const h = g.fileHistory(p, d.path)
    out.diffKind = 'history'
    out.diffLabel = L(`提交历史 · ${d.path}`, `History · ${d.path}`)
    out.diffPath = d.path ?? ''
    out.diffChunks = [{ type: 'text', text: h.text || L('（这个文件还没有提交历史）', '(no history for this file)'), style: { size: 'mono', maxLines: 20 } }]
  if (!h.ok && h.stderr) {
    out.diffInfo = [{
      type: 'callout',
      tone: 'bad',
      text: L('无法读取文件历史，请检查仓库后重试。', 'Unable to read file history. Check the repository and try again.'),
    }]
  }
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
      out.diffLabel = L(`提交 ${det.short} · ${det.subject}`, `Commit ${det.short} · ${det.subject}`)
      out.diffInfo = [
        {
          type: 'keyValue',
          items: [
            [L('提交', 'Commit'), det.short],
            [L('作者', 'Author'), clip(det.author, 40)],
            [L('时间', 'Date'), det.date],
            [L('标签', 'Refs'), det.refs ? clip(det.refs, 40) : '—'],
          ],
        },
        ...(det.body ? [{ type: 'text', text: clip(det.body, 600), tone: 'muted', style: { size: 'caption', maxLines: 6 } }] : []),
      ]
    }
  }
  if (!r.ok && r.stderr) {
    out.diffInfo = [{
      type: 'callout',
      tone: 'bad',
      text: L('无法读取差异，文件可能已移动或删除，请刷新后重试。', 'Unable to read the diff. The file may have moved or been deleted. Refresh and try again.'),
    }]
  }
  return out
}
