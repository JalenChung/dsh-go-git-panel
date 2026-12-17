// 四个面板的视图树：首页 / 分支操作 / Changes / 差异。
// 首页自上而下：当前分支（点按进分支操作）→ Changes 入口 → 提交图。
// 注意（与 App 解析器一致）：badge / codeBlock / 下拉选项 不能用绑定，
// 所以分支下拉选项在视图里现场生成，diff 用数据驱动的分段文本渲染。
import { store, ui, repoFor } from './state.js'
import { isRepo, branches, statusLists, repoInfo } from './git.js'

// 根容器：外框（PluginFrame）本身就是卡片，这里不再叠一层卡片和内边距——
// 省下的 24dp 直接决定「图 + 文」两列能不能并排（App 要求每列 ≥ 136dp × 字号倍率）。
const ROOT = { v: 2, type: 'stack', accent: 'app', style: { card: 'plain', gap: 'S' } }

const btn = (label, id, args) => ({
  label,
  action: args ? { id, args } : id,
})

// 错误 / 操作提示：没内容时不渲染，免得空行把标题顶出一截空隙。
function statusLines(scope) {
  const s = ui(scope)
  const out = []
  if (s.error?.message) out.push({ type: 'text', text: { $: 'data.errorText' }, style: { color: 'red', weight: 'medium', maxLines: 8 } })
  if (s.note) out.push({ type: 'text', text: { $: 'data.noteText' }, style: { size: 'caption', maxLines: 2 } })
  return out
}

function headRow() {
  return {
    type: 'row',
    style: { gap: 'M', align: 'start' },
    children: [
      { type: 'text', text: { $: 'data.branch' }, style: { weight: 'semibold', size: 'subtitle', color: 'blue' } },
      { type: 'text', text: { $: 'data.syncText' }, tone: 'muted' },
    ],
  }
}

const NONE = '__none__'

function branchOptions(scope) {
  const p = repoFor(scope)
  if (!isRepo(p)) return [{ label: '（先在首页选择仓库）', value: NONE }]
  const b = branches(p)
  const opts = [...b.local, ...b.remote].map((n) => ({ label: n, value: n }))
  return opts.length ? opts.slice(0, 24) : [{ label: '（没有分支）', value: NONE }]
}

// 「同步操作 ∧n  ∨m」标题：n = 提交待推送（领先）、m = 远端待拉取（落后）。
function quickLine(scope) {
  const p = repoFor(scope)
  const info = isRepo(p) ? repoInfo(p) : null
  const ahead = info?.ahead ?? 0
  const behind = info?.behind ?? 0
  return {
    text: `同步操作 ∧${ahead}  ∨${behind}`,
    spans: [
      { text: '同步操作 ', weight: 'semibold' },
      { text: '∧', weight: 'bold', color: 'green' },
      { text: String(ahead), weight: 'semibold', color: 'green' },
      { text: '  ', weight: 'semibold' },
      { text: '∨', weight: 'bold', color: 'blue' },
      { text: String(behind), weight: 'semibold', color: 'blue' },
    ],
  }
}

function section(label, children, expanded = false) {
  return { type: 'collapsible', label, expanded, children }
}

// 提交身份内容：本仓库 / 全局分开显示，点「修改身份」展开编辑（首页底部）。
function identityBody(scope) {
  return [
    { type: 'text', text: '本仓库配置', style: { weight: 'semibold' } },
    { type: 'keyValue', items: { $: 'data.identityLocal' } },
    { type: 'text', text: '全局配置', style: { weight: 'semibold' } },
    { type: 'keyValue', items: { $: 'data.identityGlobal' } },
    // 编辑区默认收起：点「修改身份」才出现输入框和开关，保存后收回。
    ...(ui(scope).editIdentity
      ? [
          { type: 'textField', label: '姓名', bind: 'data.cfgName', placeholder: '提交记录里的作者名' },
          { type: 'textField', label: '邮箱', bind: 'data.cfgEmail', placeholder: 'you@example.com' },
          { type: 'toggle', label: '写入全局配置（所有仓库生效）', bind: 'data.cfgGlobal' },
          {
            type: 'actions',
            items: [btn('保存提交身份', 'cfg.save', { name: { $: 'data.cfgName' }, email: { $: 'data.cfgEmail' }, global: { $: 'data.cfgGlobal' } })],
          },
        ]
      : [{ type: 'actions', items: [btn('修改身份', 'identity.edit')] }]),
  ]
}

// 仓库：本地仓库、远端仓库各一条地址，点「修改」展开输入框保存（分支操作页）。
function repoSection(scope) {
  const editLocal = ui(scope).editLocalRepo === true
  const editRemote = ui(scope).editRemoteRepo === true
  return section('仓库', [
    { type: 'text', text: '本地仓库', style: { weight: 'semibold' } },
    { type: 'text', text: { $: 'data.repoPath' }, tone: 'muted' },
    ...(editLocal
      ? [
          { type: 'textField', label: '仓库路径', bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
          { type: 'actions', items: [btn('保存地址', 'repo.use', { path: { $: 'data.pathInput' } })] },
        ]
      : [{ type: 'actions', items: [btn('修改', 'repo.edit-local')] }]),
    { type: 'text', text: '远端仓库', style: { weight: 'semibold' } },
    { type: 'text', text: { $: 'data.remoteUrl' }, tone: 'muted' },
    ...(editRemote
      ? [
          { type: 'textField', label: '远端地址', bind: 'data.remoteInput', placeholder: 'https://… 或 ssh://… 或 git@host:…' },
          { type: 'actions', items: [btn('保存地址', 'repo.save-remote', { url: { $: 'data.remoteInput' } })] },
        ]
      : [{ type: 'actions', items: [btn('修改', 'repo.edit-remote')] }]),
  ])
}

// 标签：打标签 / 点按删除（Changes 页底部）。
function tagsSection() {
  return section('标签', [
    { type: 'textField', label: '标签名', bind: 'data.tagName', placeholder: 'v1.0.0' },
    { type: 'actions', items: [btn('在当前提交打标签', 'tag.create', { name: { $: 'data.tagName' } })] },
    { type: 'list', items: { $: 'data.tagItems' } },
    { type: 'text', text: '点按标签可删除它。', style: { size: 'caption' }, tone: 'muted' },
  ])
}

// 储藏：暂存改动、恢复、清空（Changes 页底部）。
function stashSection() {
  return section('储藏', [
    {
      type: 'actions',
      items: [
        btn('储藏当前改动', 'stash.push'),
        btn('恢复最新储藏', 'stash.pop'),
      ],
    },
    { type: 'text', text: '清空所有储藏（不可恢复）：', style: { size: 'caption' }, tone: 'muted' },
    { type: 'confirm', id: 'danger.stash-clear', confirmLabel: '清空储藏', cancelLabel: '取消' },
    { type: 'list', items: { $: 'data.stashItems' } },
    { type: 'text', text: '点按储藏条目即可恢复它。', style: { size: 'caption' }, tone: 'muted' },
  ])
}

// 历史冲突处理：本地和远端历史不相关时给用户选择，不再只报错。
function histSection(scope) {
  return section('历史冲突处理', [
    { type: 'text', text: '本地和远端的历史不相关（常见于远端仓库是后来新建的），拉取会报 refusing to merge unrelated histories。按需要选一种：', tone: 'muted' },
    { type: 'actions', items: [btn('合并两边历史', 'hist.merge')] },
    { type: 'text', text: '两边的提交都保留、合到一起；同一处改动会有冲突，解决后提交。', style: { size: 'caption' }, tone: 'muted' },
    { type: 'text', text: '用远端覆盖本地：当前提交先自动备份到 backup/local-日期 分支再重置。注意：未提交的改动会丢，先用储藏保存。', tone: 'muted' },
    { type: 'confirm', id: 'hist.use-remote', confirmLabel: '用远端覆盖本地', cancelLabel: '取消' },
    { type: 'text', text: '用本地覆盖远端：强制推送，远端的提交会被顶掉；仓库是团队共用时慎用。', tone: 'muted' },
    { type: 'confirm', id: 'hist.use-local', confirmLabel: '覆盖远端', cancelLabel: '取消' },
  ], ui(scope).unrelatedHistories === true)
}

// ── 面板一：首页（当前分支 → Changes 入口 → 提交图） ───────────────────
export function homeView(scope, caps) {
  const configured = isRepo(repoFor(scope))
  if (!configured) {
    // 还没绑仓库：把选择 / 克隆引导放在首页（这是唯一入口，必须留）。
    return {
      ...ROOT,
      title: 'Git 面板',
      children: [
        { type: 'text', text: '选择 Git 仓库', style: { size: 'title', weight: 'bold' } },
        { type: 'text', text: '点按识别到的仓库目录，或输入路径 / 克隆远程仓库。', tone: 'muted' },
        ...statusLines(scope),
        { type: 'list', items: { $: 'data.candidates' } },
        { type: 'text', text: '输入仓库路径', style: { weight: 'semibold' } },
        { type: 'textField', label: '仓库路径', bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
        { type: 'actions', items: [btn('打开仓库', 'repo.use', { path: { $: 'data.pathInput' } })] },
        { type: 'text', text: '提交身份（首次提交前需要）', style: { weight: 'semibold' } },
        { type: 'keyValue', items: { $: 'data.identityLocal' } },
        { type: 'keyValue', items: { $: 'data.identityGlobal' } },
        { type: 'textField', label: '姓名', bind: 'data.cfgName', placeholder: '提交记录里的作者名' },
        { type: 'textField', label: '邮箱', bind: 'data.cfgEmail', placeholder: 'you@example.com' },
        { type: 'actions', items: [btn('保存身份（全局）', 'cfg.save', { name: { $: 'data.cfgName' }, email: { $: 'data.cfgEmail' }, global: true })] },
        { type: 'text', text: '克隆远程仓库', style: { weight: 'semibold' } },
        { type: 'textField', label: '仓库地址', bind: 'data.cloneUrl', placeholder: 'https://…' },
        { type: 'textField', label: '目标目录（可选）', bind: 'data.cloneDir', placeholder: '默认取地址末段' },
        { type: 'actions', items: [btn('克隆', 'repo.clone', { url: { $: 'data.cloneUrl' }, dir: { $: 'data.cloneDir' } })] },
      ],
    }
  }
  return {
    ...ROOT,
    title: 'Git 面板',
    children: [
      { type: 'text', text: { $: 'data.repoPath' }, style: { size: 'caption' }, tone: 'muted' },
      ...statusLines(scope),
      // 1.1 当前分支（点按进入分支操作页）+ 1.2 Changes 入口
      {
        type: 'list',
        items: [
          {
            title: { $: 'data.branch' },
            subtitle: { $: 'data.syncText' },
            trailing: '分支操作',
            icon: 'fork',
            action: { id: 'nav.open', args: { to: 'branches' } },
          },
          {
            title: 'Changes',
            subtitle: { $: 'data.changeSummary' },
            trailing: '打开',
            icon: 'diff',
            tone: { $: 'data.changeTone' },
            action: { id: 'nav.open', args: { to: 'changes' } },
          },
        ],
      },
      { type: 'divider' },
      // 1.3 提交图
      { type: 'text', text: '提交图', style: { weight: 'semibold' } },
      { type: 'actions', items: { $: 'data.graphActions' } },
      { type: 'text', text: { $: 'data.graphCount' }, style: { size: 'caption' }, tone: 'muted' },
      { type: 'stack', style: { gap: 'S' }, children: { $: 'data.blocks' } },
      { type: 'text', text: '点按任意提交查看它的全部文件差异。', style: { size: 'caption' }, tone: 'muted' },
      // 首页底部：提交身份（与提交图同级，画线区分）
      { type: 'divider' },
      { type: 'text', text: '提交身份', style: { weight: 'semibold' } },
      ...identityBody(scope),
    ],
  }
}

// ── 面板二：分支操作 ──────────────────────────────────────────────────
// 上半部分就是原「分支与操作」页里「分支」卡片块的内容；
// 其余功能（同步、身份、储藏、标签、远程、仓库、危险操作）收在下方。
export function branchesView(scope, caps) {
  return {
    ...ROOT,
    title: '分支操作',
    children: [
      headRow(),
      ...statusLines(scope),
      // 分支卡片块
      { type: 'text', text: '分支', style: { weight: 'semibold' } },
      { type: 'select', label: '选择分支', bind: 'data.branchPick', options: branchOptions(scope), placeholder: '选择分支', onChange: 'sel.branch' },
      {
        type: 'actions',
        items: [
          btn('切换分支', 'branch.switch', { name: { $: 'data.branchPick' } }),
          btn('合并所选', 'branch.merge', { name: { $: 'data.branchPick' } }),
          btn('变基到所选', 'branch.rebase', { name: { $: 'data.branchPick' } }),
        ],
      },
      { type: 'textField', label: '新建分支名', bind: 'data.newBranch', placeholder: 'feature/…' },
      { type: 'actions', items: [btn('新建并切换', 'branch.create', { name: { $: 'data.newBranch' } })] },
      { type: 'text', text: '删除上拉框所选的分支（未合并时会拒绝，保护你的工作）：', style: { size: 'caption' }, tone: 'muted' },
      { type: 'confirm', id: 'danger.delete-branch', confirmLabel: '删除分支', cancelLabel: '取消' },
      // 仓库：本地仓库、远端仓库
      repoSection(scope),
    ],
  }
}

// ── 面板三：Changes（暂存 → 提交；未暂存 → 暂存） ─────────────────────
// 每个文件一行：点按文件进差异页；旁边一个「暂存 / 取消暂存」按钮。
export function changesView(scope, caps) {
  const ql = quickLine(scope)
  return {
    ...ROOT,
    title: 'Changes',
    children: [
      ...statusLines(scope),
      // 3.1 已暂存的文件 + 提交信息 + 提交按钮
      { type: 'text', text: { $: 'data.stagedTitle' }, style: { weight: 'semibold' } },
      { type: 'options', id: 'file.pick-staged', multi: true, options: { $: 'data.stagedRows' }, selected: { $: 'data.stagedPicks' } },
      ...(ui(scope).moreText?.staged ? [{ type: 'text', text: { $: 'data.stagedMore' }, style: { size: 'caption' }, tone: 'muted' }] : []),
      {
        type: 'actions',
        items: [
          btn('取消暂存所选', 'file.unstage-picked', { files: { $: 'data.stagedPicks' } }),
          btn('看差异', 'file.open-picked', { files: { $: 'data.stagedPicks' }, staged: true }),
        ],
      },
      {
        type: 'textField',
        label: '提交信息',
        bind: 'data.commitMsg',
        placeholder: '这次改动做了什么？',
        multiline: true,
        maxLines: 4,
        maxLength: 2000,
      },
      {
        type: 'actions',
        items: [btn('提交', 'commit.do', { msg: { $: 'data.commitMsg' } })],
      },
      // 「同步操作 ∧n  ∨m」标题 + 同步按钮（半宽，两行两列，不打勾）
      { type: 'text', text: ql.text, spans: ql.spans, style: { weight: 'semibold' } },
      { type: 'actions', items: [btn('刷新', 'git.refresh'), btn('推送', 'git.push')] },
      { type: 'actions', items: [btn('拉取', 'git.pull'), btn('同步', 'git.sync')] },
      // 分隔线：把下面的 Changes 区和上面的 Staged Changes 区分开
      { type: 'divider' },
      // 3.2 还没暂存的文件 + 暂存按钮
      { type: 'text', text: { $: 'data.changeTitle' }, style: { weight: 'semibold' } },
      { type: 'options', id: 'file.pick', multi: true, options: { $: 'data.changeRows' }, selected: { $: 'data.changePicks' } },
      ...(ui(scope).moreText?.changes ? [{ type: 'text', text: { $: 'data.changeMore' }, style: { size: 'caption' }, tone: 'muted' }] : []),
      {
        type: 'actions',
        items: [
          btn('暂存所选', 'file.stage-picked', { files: { $: 'data.changePicks' } }),
          btn('看差异', 'file.open-picked', { files: { $: 'data.changePicks' } }),
        ],
      },
      // Changes 区下面一条线，线下面的「更多操作」收纳储藏、标签
      { type: 'divider' },
      { type: 'text', text: '更多操作', style: { weight: 'semibold' } },
      histSection(scope),
      stashSection(),
      tagsSection(),
    ],
  }
}

// ── 面板四：差异 ──────────────────────────────────────────────────────
// 提交差异 = 这个提交所有文件的差异；文件差异可暂存、取消暂存、丢弃、看历史。
export function diffView(scope, caps) {
  const s = ui(scope)
  const kind = s.diff?.kind ?? 'none'
  const fileOps = kind === 'file'
    ? [
        {
          type: 'actions',
          items: [
            btn('暂存此文件', 'file.stage', { path: { $: 'data.diffPath' } }),
            btn('取消暂存', 'file.unstage', { path: { $: 'data.diffPath' } }),
            btn('文件历史', 'file.history', { path: { $: 'data.diffPath' } }),
          ],
        },
        { type: 'text', text: '丢弃这个文件的改动（不可恢复）：', style: { size: 'caption' }, tone: 'muted' },
        { type: 'confirm', id: 'danger.discard-file', confirmLabel: '丢弃文件改动', cancelLabel: '取消' },
      ]
    : kind === 'history'
      ? [
          {
            type: 'actions',
            items: [btn('回到差异', 'file.open', { path: { $: 'data.diffPath' }, staged: false })],
          },
        ]
      : kind === 'commit'
      ? [
          {
            type: 'actions',
            items: [
              btn('挑取此提交', 'commit.cherry', { hash: { $: 'data.diffHash' } }),
              btn('还原此提交', 'commit.revert', { hash: { $: 'data.diffHash' } }),
              btn('复制哈希', 'commit.copy', { hash: { $: 'data.diffHash' } }),
            ],
          },
          { type: 'text', text: '把当前分支重置到此提交（改动保留为未暂存）：', style: { size: 'caption' }, tone: 'muted' },
          { type: 'confirm', id: 'danger.reset-commit', confirmLabel: '重置到此提交', cancelLabel: '取消' },
        ]
      : []
  return {
    ...ROOT,
    title: '差异',
    children: [
      { type: 'text', text: { $: 'data.diffLabel' }, style: { weight: 'semibold' } },
      ...statusLines(scope),
      ...fileOps,
      { type: 'stack', children: { $: 'data.diffInfo' } },
      { type: 'divider' },
      { type: 'stack', children: { $: 'data.diffChunks' } },
    ],
  }
}
