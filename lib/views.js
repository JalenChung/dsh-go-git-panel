// 四个面板的视图树：首页 / 分支操作 / Changes / 差异。
// 首页自上而下：当前分支（点按进分支操作）→ Changes 入口 → 提交图。
// 注意（与 App 解析器一致）：badge / codeBlock / 下拉选项 不能用绑定，
// 所以分支下拉选项在视图里现场生成，diff 用数据驱动的分段文本渲染。
import { store, ui, repoFor } from './state.js'
import { isRepo, branches } from './git.js'
import { L } from './i18n.js'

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
  if (!isRepo(p)) return [{ label: L('（先在首页选择仓库）', '(select a repo on Home first)'), value: NONE }]
  const b = branches(p)
  const opts = [...b.local, ...b.remote].map((n) => ({ label: n, value: n }))
  return opts.length ? opts.slice(0, 24) : [{ label: L('（没有分支）', '(no branches)'), value: NONE }]
}

function section(label, children, expanded = false) {
  return { type: 'collapsible', label, expanded, children }
}

// 提交身份内容：本仓库 / 全局分开显示，点「修改身份」展开编辑（首页底部）。
function identityBody(scope) {
  return [
    { type: 'text', text: { $: 'data.identityLocalText' }, spans: { $: 'data.identityLocalSpans' } },
    { type: 'text', text: { $: 'data.identityGlobalText' }, spans: { $: 'data.identityGlobalSpans' } },
    // 编辑区默认收起：点「修改身份」才出现输入框和开关，保存后收回。
    ...(ui(scope).editIdentity
      ? [
          { type: 'textField', label: L('姓名', 'Name'), bind: 'data.cfgName', placeholder: L('提交记录里的作者名', 'Author name in commits') },
          { type: 'textField', label: L('邮箱', 'Email'), bind: 'data.cfgEmail', placeholder: 'you@example.com' },
          { type: 'toggle', label: L('写入全局配置（所有仓库生效）', 'Write to global config (all repos)'), bind: 'data.cfgGlobal' },
          {
            type: 'actions',
            items: [btn(L('保存提交身份', 'Save identity'), 'cfg.save', { name: { $: 'data.cfgName' }, email: { $: 'data.cfgEmail' }, global: { $: 'data.cfgGlobal' } })],
          },
        ]
      : [{ type: 'actions', items: [btn(L('修改身份', 'Edit identity'), 'identity.edit')] }]),
  ]
}

// 仓库：本地仓库、远端仓库各一条地址，点「修改」展开输入框保存（分支操作页）。
function repoSection(scope) {
  const editLocal = ui(scope).editLocalRepo === true
  const editRemote = ui(scope).editRemoteRepo === true
  return section(L('仓库', 'Repository'), [
    { type: 'text', text: L('本地仓库', 'Local repository'), style: { weight: 'semibold' } },
    { type: 'text', text: { $: 'data.repoPath' }, tone: 'muted' },
    ...(editLocal
      ? [
          { type: 'textField', label: L('仓库路径', 'Repository path'), bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
          { type: 'actions', items: [btn(L('保存地址', 'Save'), 'repo.use', { path: { $: 'data.pathInput' } })] },
        ]
      : [{ type: 'actions', items: [btn(L('修改', 'Edit'), 'repo.edit-local')] }]),
    { type: 'text', text: L('远端仓库', 'Remote repository'), style: { weight: 'semibold' } },
    { type: 'text', text: { $: 'data.remoteUrl' }, tone: 'muted' },
    ...(editRemote
      ? [
          { type: 'textField', label: L('远端地址', 'Remote URL'), bind: 'data.remoteInput', placeholder: L('https://… 或 ssh://… 或 git@host:…', 'https://… or ssh://… or git@host:…') },
          { type: 'actions', items: [btn(L('保存地址', 'Save'), 'repo.save-remote', { url: { $: 'data.remoteInput' } })] },
        ]
      : [{ type: 'actions', items: [btn(L('修改', 'Edit'), 'repo.edit-remote')] }]),
  ])
}

// 标签：打标签 / 点按删除（Changes 页底部）。
function tagsSection() {
  return section(L('标签', 'Tags'), [
    { type: 'textField', label: L('标签名', 'Tag name'), bind: 'data.tagName', placeholder: 'v1.0.0' },
    { type: 'actions', items: [btn(L('在当前提交打标签', 'Tag current commit'), 'tag.create', { name: { $: 'data.tagName' } })] },
    { type: 'list', items: { $: 'data.tagItems' } },
    { type: 'text', text: L('点按标签可删除它。', 'Tap a tag to delete it.'), style: { size: 'caption' }, tone: 'muted' },
  ])
}

// 储藏：暂存改动、恢复、清空（Changes 页底部）。
function stashSection() {
  return section(L('储藏', 'Stash'), [
    {
      type: 'actions',
      items: [
        btn(L('储藏当前改动', 'Stash changes'), 'stash.push'),
        btn(L('恢复最新储藏', 'Pop latest stash'), 'stash.pop'),
      ],
    },
    { type: 'text', text: L('清空所有储藏（不可恢复）：', 'Clear all stashes (cannot be undone):'), style: { size: 'caption' }, tone: 'muted' },
    { type: 'confirm', id: 'danger.stash-clear', confirmLabel: L('清空储藏', 'Clear stash'), cancelLabel: L('取消', 'Cancel') },
    { type: 'list', items: { $: 'data.stashItems' } },
    { type: 'text', text: L('点按储藏条目即可恢复它。', 'Tap a stash entry to restore it.'), style: { size: 'caption' }, tone: 'muted' },
  ])
}

// 历史冲突处理：本地和远端历史不相关时给用户选择，不再只报错。
function histSection(scope) {
  return section(L('历史冲突处理', 'History conflict'), [
    {
      type: 'text',
      text: L(
        '只有拉取报 refusing to merge unrelated histories（本地和远端是两套历史，常见于远端仓库后来新建）才用这里，改文件解决不了；普通的合并冲突请直接改文件。按需要选一种：',
        'Use this only when pull reports "refusing to merge unrelated histories" (local and remote have separate histories, e.g. the remote was created later). Editing files cannot fix that; ordinary merge conflicts are resolved by editing files. Pick one:',
      ),
      tone: 'muted',
    },
    { type: 'actions', items: [btn(L('合并两边历史', 'Merge both histories'), 'hist.merge')] },
    { type: 'text', text: L('两边的提交都保留、合到一起；同一处改动会有冲突，解决后提交。', 'Keeps commits from both sides and merges them; overlapping edits become conflicts to resolve.'), style: { size: 'caption' }, tone: 'muted' },
    { type: 'text', text: L('用远端覆盖本地：当前提交先自动备份到 backup/local-日期 分支再重置。注意：未提交的改动会丢，先用储藏保存。', 'Use remote to overwrite local: current commit is backed up to a backup/local-date branch first. Uncommitted changes will be lost — stash them first.'), tone: 'muted' },
    { type: 'confirm', id: 'hist.use-remote', confirmLabel: L('用远端覆盖本地', 'Use remote'), cancelLabel: L('取消', 'Cancel') },
    { type: 'text', text: L('用本地覆盖远端：强制推送，远端的提交会被顶掉；仓库是团队共用时慎用。', 'Use local to overwrite remote: force push, remote commits are replaced. Avoid on shared repositories.'), tone: 'muted' },
    { type: 'confirm', id: 'hist.use-local', confirmLabel: L('覆盖远端', 'Overwrite remote'), cancelLabel: L('取消', 'Cancel') },
  ], ui(scope).unrelatedHistories === true)
}

// ── 面板一：首页（当前分支 → Changes 入口 → 提交图） ───────────────────
export function homeView(scope, caps) {
  const configured = isRepo(repoFor(scope))
  if (!configured) {
    // 还没绑仓库：把选择 / 克隆引导放在首页（这是唯一入口，必须留）。
    return {
      ...ROOT,
      title: L('Git 面板', 'Git Panel'),
      children: [
        { type: 'text', text: L('选择 Git 仓库', 'Select a Git repository'), style: { size: 'title', weight: 'bold' } },
        { type: 'text', text: L('点按识别到的仓库目录，或输入路径 / 克隆远程仓库。', 'Tap a detected repository, enter a path, or clone a remote.'), tone: 'muted' },
        ...statusLines(scope),
        { type: 'list', items: { $: 'data.candidates' } },
        { type: 'text', text: L('输入仓库路径', 'Enter repository path'), style: { weight: 'semibold' } },
        { type: 'textField', label: L('仓库路径', 'Repository path'), bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
        { type: 'actions', items: [btn(L('打开仓库', 'Open repository'), 'repo.use', { path: { $: 'data.pathInput' } })] },
        { type: 'text', text: L('提交身份（首次提交前需要）', 'Commit identity (required before first commit)'), style: { weight: 'semibold' } },
        { type: 'text', text: { $: 'data.identityLocalText' }, spans: { $: 'data.identityLocalSpans' } },
        { type: 'text', text: { $: 'data.identityGlobalText' }, spans: { $: 'data.identityGlobalSpans' } },
        { type: 'textField', label: L('姓名', 'Name'), bind: 'data.cfgName', placeholder: L('提交记录里的作者名', 'Author name in commits') },
        { type: 'textField', label: L('邮箱', 'Email'), bind: 'data.cfgEmail', placeholder: 'you@example.com' },
        { type: 'actions', items: [btn(L('保存身份（全局）', 'Save identity (global)'), 'cfg.save', { name: { $: 'data.cfgName' }, email: { $: 'data.cfgEmail' }, global: true })] },
        { type: 'text', text: L('克隆远程仓库', 'Clone remote repository'), style: { weight: 'semibold' } },
        { type: 'textField', label: L('仓库地址', 'Repository URL'), bind: 'data.cloneUrl', placeholder: 'https://…' },
        { type: 'textField', label: L('目标目录（可选）', 'Target directory (optional)'), bind: 'data.cloneDir', placeholder: L('默认取地址末段', 'Defaults to the last URL segment') },
        { type: 'actions', items: [btn(L('克隆', 'Clone'), 'repo.clone', { url: { $: 'data.cloneUrl' }, dir: { $: 'data.cloneDir' } })] },
      ],
    }
  }
  return {
    ...ROOT,
    title: L('Git 面板', 'Git Panel'),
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
            trailing: L('分支操作', 'Branches'),
            icon: 'fork',
            action: { id: 'nav.open', args: { to: 'branches' } },
          },
          {
            title: 'Changes',
            subtitle: { $: 'data.changeSummary' },
            trailing: L('打开', 'Open'),
            icon: 'diff',
            tone: { $: 'data.changeTone' },
            action: { id: 'nav.open', args: { to: 'changes' } },
          },
        ],
      },
      { type: 'divider' },
      // 1.3 提交图
      { type: 'text', text: L('提交图', 'Commit graph'), style: { weight: 'semibold' } },
      { type: 'actions', items: { $: 'data.graphActions' } },
      { type: 'text', text: { $: 'data.graphCount' }, style: { size: 'caption' }, tone: 'muted' },
      { type: 'stack', style: { gap: 'S' }, children: { $: 'data.blocks' } },
      // 「加载更多」在提交图下方（还有更早提交时才出现）
      ...(ui(scope).graphHasMore ? [{ type: 'actions', items: [btn(L('加载更多', 'Load more'), 'graph.more')] }] : []),
      { type: 'text', text: { $: 'data.graphCaption' }, style: { size: 'caption' }, tone: 'muted' },
      // 首页底部：提交身份（与提交图同级，画线区分）
      { type: 'divider' },
      { type: 'text', text: L('提交身份', 'Commit identity'), style: { weight: 'semibold' } },
      ...identityBody(scope),
    ],
  }
}

// ── 面板二：分支操作 ──────────────────────────────────────────────────
// 上半部分就是原「分支与操作」页里「分支」卡片块的内容；仓库在下方。
export function branchesView(scope, caps) {
  return {
    ...ROOT,
    title: L('分支操作', 'Branches'),
    children: [
      headRow(),
      ...statusLines(scope),
      // 分支卡片块
      { type: 'text', text: L('分支', 'Branches'), style: { weight: 'semibold' } },
      { type: 'select', label: L('选择分支', 'Select branch'), bind: 'data.branchPick', options: branchOptions(scope), placeholder: L('选择分支', 'Select branch'), onChange: 'sel.branch' },
      {
        type: 'actions',
        items: [
          btn(L('切换分支', 'Switch'), 'branch.switch', { name: { $: 'data.branchPick' } }),
          btn(L('合并所选', 'Merge selected'), 'branch.merge', { name: { $: 'data.branchPick' } }),
          btn(L('变基到所选', 'Rebase onto'), 'branch.rebase', { name: { $: 'data.branchPick' } }),
        ],
      },
      { type: 'textField', label: L('新建分支名', 'New branch name'), bind: 'data.newBranch', placeholder: 'feature/…' },
      { type: 'actions', items: [btn(L('新建并切换', 'Create & switch'), 'branch.create', { name: { $: 'data.newBranch' } })] },
      { type: 'text', text: L('删除上拉框所选的分支（未合并时会拒绝，保护你的工作）：', 'Delete the selected branch (refused if unmerged, to protect your work):'), style: { size: 'caption' }, tone: 'muted' },
      { type: 'confirm', id: 'danger.delete-branch', confirmLabel: L('删除分支', 'Delete branch'), cancelLabel: L('取消', 'Cancel') },
      // 仓库：本地仓库、远端仓库
      repoSection(scope),
    ],
  }
}

// ── 面板三：Changes（暂存 → 提交；未暂存 → 暂存） ─────────────────────
export function changesView(scope, caps) {
  return {
    ...ROOT,
    title: 'Changes',
    children: [
      ...statusLines(scope),
      // 历史不相关：明确告诉用户这不靠改文件解决，去「历史冲突处理」选方案
      ...(ui(scope).unrelatedHistories
        ? [{
            type: 'callout',
            tone: 'warn',
            text: L(
              '本地和远端的历史不相关（不是文件冲突）：改文件解决不了，请展开下方「历史冲突处理」选择合并或覆盖。',
              'Local and remote histories are unrelated (not a file conflict): editing files cannot fix this. Open "History conflict" below and choose merge or overwrite.',
            ),
          }]
        : []),
      // 有冲突时的红色警示条（数据驱动文字，冲突解决后自动消失）
      ...(ui(scope).conflictHint ? [{ type: 'callout', tone: 'bad', text: { $: 'data.conflictText' } }] : []),
      // 3.1 已暂存的文件 + 提交信息 + 提交按钮
      { type: 'text', text: { $: 'data.stagedTitle' }, style: { weight: 'semibold' } },
      { type: 'options', id: 'file.pick-staged', multi: true, options: { $: 'data.stagedRows' }, selected: { $: 'data.stagedPicks' } },
      ...(ui(scope).moreText?.staged ? [{ type: 'text', text: { $: 'data.stagedMore' }, style: { size: 'caption' }, tone: 'muted' }] : []),
      {
        type: 'actions',
        items: [
          btn(L('取消暂存所选', 'Unstage selected'), 'file.unstage-picked', { files: { $: 'data.stagedPicks' } }),
          btn(L('看差异', 'View diff'), 'file.open-picked', { files: { $: 'data.stagedPicks' }, staged: true }),
        ],
      },
      {
        type: 'textField',
        label: L('提交信息', 'Commit message'),
        bind: 'data.commitMsg',
        placeholder: L('这次改动做了什么？', 'What changed?'),
        multiline: true,
        maxLines: 4,
        maxLength: 2000,
      },
      {
        type: 'actions',
        items: [btn(L('提交', 'Commit'), 'commit.do', { msg: { $: 'data.commitMsg' } })],
      },
      // 统计行 + 同步按钮（半宽，两行两列，不打勾）
      { type: 'text', text: { $: 'data.quickText' }, spans: { $: 'data.quickSpans' }, style: { weight: 'semibold' } },
      { type: 'actions', items: [btn(L('刷新', 'Refresh'), 'git.refresh'), btn(L('推送', 'Push'), 'git.push')] },
      { type: 'actions', items: [btn(L('拉取', 'Pull'), 'git.pull'), btn(L('同步', 'Sync'), 'git.sync')] },
      // 分隔线：把下面的 Changes 区和上面的 Staged Changes 区分开
      { type: 'divider' },
      // 3.2 还没暂存的文件 + 暂存按钮
      { type: 'text', text: { $: 'data.changeTitle' }, style: { weight: 'semibold' } },
      { type: 'options', id: 'file.pick', multi: true, options: { $: 'data.changeRows' }, selected: { $: 'data.changePicks' } },
      ...(ui(scope).moreText?.changes ? [{ type: 'text', text: { $: 'data.changeMore' }, style: { size: 'caption' }, tone: 'muted' }] : []),
      {
        type: 'actions',
        items: [
          btn(L('暂存所选', 'Stage selected'), 'file.stage-picked', { files: { $: 'data.changePicks' } }),
          btn(L('看差异', 'View diff'), 'file.open-picked', { files: { $: 'data.changePicks' } }),
        ],
      },
      // Changes 区下面一条线，线下面的「更多操作」收纳储藏、标签
      { type: 'divider' },
      { type: 'text', text: L('更多操作', 'More actions'), style: { weight: 'semibold' } },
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
            btn(L('暂存此文件', 'Stage file'), 'file.stage', { path: { $: 'data.diffPath' } }),
            btn(L('取消暂存', 'Unstage'), 'file.unstage', { path: { $: 'data.diffPath' } }),
            btn(L('文件历史', 'File history'), 'file.history', { path: { $: 'data.diffPath' } }),
          ],
        },
        { type: 'text', text: L('丢弃这个文件的改动（不可恢复）：', 'Discard changes to this file (cannot be undone):'), style: { size: 'caption' }, tone: 'muted' },
        { type: 'confirm', id: 'danger.discard-file', confirmLabel: L('丢弃文件改动', 'Discard changes'), cancelLabel: L('取消', 'Cancel') },
      ]
    : kind === 'history'
      ? [
          {
            type: 'actions',
            items: [btn(L('回到差异', 'Back to diff'), 'file.open', { path: { $: 'data.diffPath' }, staged: false })],
          },
        ]
      : kind === 'commit'
      ? [
          {
            type: 'actions',
            items: [
              btn(L('挑取此提交', 'Cherry-pick'), 'commit.cherry', { hash: { $: 'data.diffHash' } }),
              btn(L('还原此提交', 'Revert'), 'commit.revert', { hash: { $: 'data.diffHash' } }),
              btn(L('复制哈希', 'Copy hash'), 'commit.copy', { hash: { $: 'data.diffHash' } }),
            ],
          },
          { type: 'text', text: L('把当前分支重置到此提交（改动保留为未暂存）：', 'Reset current branch to this commit (changes kept unstaged):'), style: { size: 'caption' }, tone: 'muted' },
          { type: 'confirm', id: 'danger.reset-commit', confirmLabel: L('重置到此提交', 'Reset to commit'), cancelLabel: L('取消', 'Cancel') },
        ]
      : []
  return {
    ...ROOT,
    title: L('差异', 'Diff'),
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
