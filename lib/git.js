// git 命令封装与数据采集。所有命令都在绑定的仓库目录里同步执行，超时或失败都返回结构化结果，不抛异常。
import { execFileSync, execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { L } from './i18n.js'
import { applySshEnv } from './ssh.js'
import { applyTokenEnv, redactSecrets } from './token.js'

// 每次执行时现算：SSH 选中的密钥和 Token 凭据库可能刚在面板里改过。
function gitEnv() {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_PAGER: 'cat',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C.UTF-8',
    LANG: 'C.UTF-8',
  }
  return applySshEnv(applyTokenEnv(env))
}

export function runGit(repoPath, args, timeout = 30000) {
  try {
    const stdout = execFileSync('git', args, {
      cwd: repoPath || undefined,
      encoding: 'utf8',
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: gitEnv(),
    })
    return { ok: true, code: 0, stdout: stdout ?? '', stderr: '' }
  } catch (e) {
    const stderr = String(e.stderr ?? e.message ?? '')
    return { ok: false, code: e.status ?? (e.killed ? -2 : -1), stdout: String(e.stdout ?? ''), stderr }
  }
}

// 后台跑一条 git 命令（不阻塞引擎）；不管成败，结束时回调一次。
export function runGitAsync(repoPath, args, timeout = 60000, done) {
  try {
    execFile('git', args, {
      cwd: repoPath || undefined,
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: gitEnv(),
    }, () => done?.())
  } catch {
    done?.()
  }
}

// 报错直接显示 git 原文（不翻译）；命令没有任何输出时才兜底一句。
export function humanError(op, r) {
  const raw = redactSecrets(String(r?.stderr || r?.stdout || '').trim())
  if (raw) return raw.slice(0, 400)
  if (r?.killed || r?.code === -2) return L(`${op}超时了。`, `${op} timed out.`)
  return L(`${op}失败。`, `${op} failed.`)
}

// 新建仓库时的默认初始分支：尊重 git 自己的 init.defaultBranch，未设置用 main。
export function defaultInitBranch() {
  const r = runGit(undefined, ['config', '--get', 'init.defaultBranch'], 5000)
  const name = r.ok ? r.stdout.trim() : ''
  return name || 'main'
}

// 用 git 自己的规则验证分支名，顺便排除被当成选项的风险。
export function validBranchName(name) {
  const branch = String(name ?? '').trim()
  if (!branch || branch.startsWith('-')) return false
  return runGit(undefined, ['check-ref-format', '--branch', branch], 5000).ok
}

// 目录所在（或自身）的仓库根；不在仓库里返回空串。用来拒绝在已有仓库里再 init。
export function repoTop(p) {
  const r = runGit(p, ['rev-parse', '--show-toplevel'], 10000)
  return r.ok ? r.stdout.trim() : ''
}

export function isRepo(p) {
  if (!p) return false
  const r = runGit(p, ['rev-parse', '--is-inside-work-tree'], 10000)
  return r.ok && r.stdout.trim() === 'true'
}

// 分支 / 上游 / 领先落后，一次 status 拿到。
function refExists(p, ref) {
  return runGit(p, ['rev-parse', '--verify', '--quiet', ref], 10000).ok
}

function configValue(p, key) {
  const r = runGit(p, ['config', '--get', key], 10000)
  return r.ok ? r.stdout.trim() : ''
}

function compareHeadWith(p, baseRef) {
  const r = runGit(p, ['rev-list', '--left-right', '--count', `${baseRef}...HEAD`], 10000)
  if (!r.ok) return null
  const m = r.stdout.trim().match(/^(\d+)\s+(\d+)$/)
  if (!m) return null
  return { ahead: Number(m[2]), behind: Number(m[1]) }
}

function upstreamIsRemote(p, info) {
  const branchRemote = configValue(p, `branch.${info.branch}.remote`)
  if (branchRemote) return branchRemote !== '.' && info.upstream.startsWith(`${branchRemote}/`)
  return remotes(p).some((item) => info.upstream.startsWith(`${item.name}/`))
}

// 与 VS Code Git SCM 一致：只有可解析的 upstream 才产生 ahead/behind。
// 没有 upstream 时不借用其他远端分支，由“发布分支”动作建立 upstream。
function fillRemoteComparison(p, info) {
  if (!info.ok || info.detached || !info.branch) return
  if (!info.upstream) {
    info.ahead = 0
    info.behind = 0
    info.upstreamRemote = false
    return
  }
  info.configuredUpstream = info.upstream
  const branchRemote = configValue(p, `branch.${info.branch}.remote`)
  if (branchRemote === '.') {
    const localRef = `refs/heads/${info.upstream}`
    if (refExists(p, localRef)) {
      const counts = compareHeadWith(p, localRef)
      if (counts) {
        info.ahead = counts.ahead
        info.behind = counts.behind
        info.comparisonRef = info.upstream
      }
    } else {
      info.upstream = ''
      info.upstreamMissing = true
      info.upstreamMissingLocal = true
      info.ahead = 0
      info.behind = 0
    }
    info.upstreamRemote = false
    return
  }
  if (!refExists(p, info.upstream)) {
    info.upstream = ''
    info.upstreamMissing = true
    info.ahead = 0
    info.behind = 0
    info.upstreamRemote = false
    return
  }
  if (!info.hasAheadBehind) {
    const counts = compareHeadWith(p, info.upstream)
    if (counts) {
      info.ahead = counts.ahead
      info.behind = counts.behind
      info.comparisonRef = info.upstream
      info.hasAheadBehind = true
    }
  }
  if (info.hasAheadBehind) info.comparisonRef = info.upstream
}

export function repoInfo(p) {
  const r = runGit(p, ['status', '--porcelain=v2', '--branch', '--untracked-files=all'], 20000)
  const info = { branch: '', detached: false, upstream: '', ahead: 0, behind: 0, hasAheadBehind: false, headShort: '', ok: r.ok }
  for (const line of r.stdout.split('\n')) {
    if (!line.startsWith('# branch.')) continue
    const [, keyRaw, ...rest] = line.split(' ')
    const key = keyRaw.replace('branch.', '')
    const val = rest.join(' ')
    if (key === 'head') {
      if (val === '(detached)') info.detached = true
      else info.branch = val
    } else if (key === 'upstream') info.upstream = val
    else if (key === 'ab') {
      const m = val.match(/\+(\d+)\s+-(\d+)/)
      if (m) { info.ahead = Number(m[1]); info.behind = Number(m[2]); info.hasAheadBehind = true }
    }
  }
  if (info.detached) {
    const h = runGit(p, ['rev-parse', '--short', 'HEAD'], 10000)
    info.headShort = h.ok ? h.stdout.trim() : '?'
  }
  // 展示当前 HEAD 提交实际记录的提交人，而不是本次将要提交的配置身份。
  const author = runGit(p, ['log', '-1', '--format=%an', 'HEAD'], 10000)
  info.author = author.ok ? author.stdout.trim() : ''
  info.upstreamRemote = info.upstream ? upstreamIsRemote(p, info) : false
  fillRemoteComparison(p, info)
  return info
}

const STATUS_ZH = { M: '修改', A: '新增', D: '删除', R: '重命名', C: '复制', T: '类型改变', U: '冲突', '?': '未跟踪' }
const STATUS_EN = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', T: 'type changed', U: 'conflict', '?': 'untracked' }

// 文件状态的文字（跟随语言）。
export function statusText(code) {
  return L(STATUS_ZH[code] ?? code, STATUS_EN[code] ?? code)
}
const CONFLICT_XY = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])

export function statusLists(p) {
  const r = runGit(p, ['status', '--porcelain', '--untracked-files=all'], 20000)
  const out = { staged: [], unstaged: [], untracked: [], conflicts: [], ok: r.ok }
  for (const line of r.stdout.split('\n')) {
    if (line.length < 4) continue
    const x = line[0]
    const y = line[1]
    let file = line.slice(3)
    if (file.startsWith('"')) file = file.slice(1, -1)
    if (file.includes(' -> ')) file = file.split(' -> ').pop()
    if (x === '?' && y === '?') { out.untracked.push({ path: file, code: '?' }); continue }
    if (CONFLICT_XY.has(x + y)) { out.conflicts.push({ path: file, code: 'U' }); continue }
    if (x !== ' ') out.staged.push({ path: file, code: x })
    if (y !== ' ') out.unstaged.push({ path: file, code: y })
  }
  return out
}

// 更改待提交的文件数：已暂存、未暂存、未跟踪、冲突合并去重，冲突数量另行提供。
export function changeCount(st) {
  const paths = new Set()
  for (const entry of [...st.staged, ...st.unstaged, ...st.untracked, ...st.conflicts]) {
    if (entry?.path) paths.add(entry.path)
  }
  return paths.size
}

// 状态条与插件面板共用的四个 Git 变量。
export function gitVariables(p, info = repoInfo(p), st = statusLists(p)) {
  if (info.ok === false || st.ok === false) {
    return { changed: null, ahead: null, behind: null, conflicts: null, ok: false }
  }
  const hasUpstream = Boolean(info.upstream && info.comparisonRef === info.upstream)
  return {
    changed: changeCount(st),
    ahead: hasUpstream ? info.ahead || 0 : null,
    behind: hasUpstream ? info.behind || 0 : null,
    conflicts: st.conflicts.length,
  }
}

export function hasSyncCounts(vars) {
  return Number.isFinite(vars.ahead) && Number.isFinite(vars.behind) && (vars.ahead > 0 || vars.behind > 0)
}

export function formatGitVariables(vars) {
  const value = (n) => Number.isFinite(n) ? String(n) : '—'
  if (!hasSyncCounts(vars)) return `✱${value(vars.changed)}  ！${value(vars.conflicts)}`
  return `✱${value(vars.changed)}  ∧${value(vars.ahead)}  ∨${value(vars.behind)}  ！${value(vars.conflicts)}`
}

// 只有有效远端 upstream 才能拉取；无 upstream 时由发布分支动作建立关系。
export function pullTarget(p, info = repoInfo(p)) {
  if (info.ok === false) return null
  const ref = info.comparisonRef || info.upstream
  if (!ref) return null
  // branch.<name>.remote='.' 表示本地上游；无论引用存在与否都不能按远端名称解析。
  if (!info.detached && info.branch && configValue(p, `branch.${info.branch}.remote`) === '.') return null
  if (info.upstream && info.upstreamRemote === false && info.comparisonRef === info.upstream) return null
  const remoteList = remotes(p).sort((a, b) => b.name.length - a.name.length)
  for (const remote of remoteList) {
    const prefix = `${remote.name}/`
    if (ref.startsWith(prefix) && ref.length > prefix.length) {
      return { remote: remote.name, branch: ref.slice(prefix.length), ref }
    }
  }
  return null
}

export function branches(p) {
  const local = runGit(p, ['branch', '--format=%(refname:short)'], 10000)
  const remote = runGit(p, ['branch', '-r', '--format=%(refname:short)', '--no-contains', 'HEAD'], 10000)
  const tags = runGit(p, ['tag', '--sort=-creatordate'], 10000)
  return {
    local: local.ok ? local.stdout.split('\n').map((s) => s.trim()).filter(Boolean) : [],
    remote: remote.ok ? remote.stdout.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 12) : [],
    tags: tags.ok ? tags.stdout.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 12) : [],
  }
}

const LOG_FORMAT = ['--pretty=format:%x1e%h%x1f%H%x1f%an%x1f%ad%x1f%D%x1f%P%x1f%s', '--date=format:%m-%d %H:%M']

export function logGraph(p, { limit = 24, scope = 'all' } = {}) {
  const args = ['log', '--graph', '--date-order', `--max-count=${limit}`]
  if (scope === 'branch') args.push('HEAD')
  else args.push('--all')
  args.push(...LOG_FORMAT)
  return runGit(p, args, 20000)
}

// 提交总数（提交图右上角的计数）。
export function commitCount(p, scope = 'all') {
  const args = scope === 'branch' ? ['rev-list', '--count', 'HEAD'] : ['rev-list', '--count', '--all']
  const r = runGit(p, args, 10000)
  return r.ok ? Number(r.stdout.trim()) || 0 : 0
}

// 最近提交（供下拉选项用）：短哈希 + 说明。
export function recentCommits(p, limit = 24) {
  const r = runGit(p, ['log', '--all', `--max-count=${limit}`, '--pretty=format:%h%x1f%s'], 15000)
  if (!r.ok) return []
  return r.stdout.split('\n').filter(Boolean).map((line) => {
    const [short, ...rest] = line.split('\x1f')
    return { short: short.trim(), subject: rest.join('\x1f').trim() }
  })
}

export function commitDetail(p, hash) {
  const r = runGit(p, ['show', '-s', '--format=%H%x1f%h%x1f%an <%ae>%x1f%ad%x1f%D%x1f%B', '--date=format:%Y-%m-%d %H:%M', hash], 15000)
  if (!r.ok) return null
  const [full, short, author, date, refsRaw, bodyRaw] = r.stdout.split('\x1f')
  const body = (bodyRaw ?? '').trim()
  const lines = body.split('\n')
  return {
    full,
    short,
    author,
    date,
    refs: (refsRaw ?? '').replace(/^\s*\(/, '').replace(/\)\s*$/, '').trim(),
    subject: lines[0] ?? '',
    body: lines.slice(1).join('\n').trim(),
  }
}

const DIFF_LIMIT = 8000

export function diffFor(p, d) {
  let args
  let label
  if (d.kind === 'commit') {
    args = ['show', '--format=commit %h%n%s%n', '--patch', '--stat', d.hash]
    label = L(`提交 ${d.hash}`, `Commit ${d.hash}`)
  } else if (d.staged) {
    args = ['diff', '--cached', '--', d.path]
    label = L(`${d.path}（已暂存）`, `${d.path} (staged)`)
  } else {
    args = ['diff', 'HEAD', '--', d.path]
    label = `${d.path}`
  }
  const r = runGit(p, args, 20000)
  if (!r.ok) return { label, text: '', truncated: false, ok: false, stderr: r.stderr }
  let text = r.stdout
  if (text.trim() === '') {
    // 未跟踪文件没有 diff，直接把内容列出来。
    if (d.kind === 'file' && !d.staged) {
      const f = runGit(p, ['show', `HEAD:${d.path}`], 10000)
      if (!f.ok) {
        try {
          const raw = fs.readFileSync(path.join(p, d.path), 'utf8')
          text = raw.split('\n').slice(0, 200).map((l) => `+${l}`).join('\n')
        } catch { text = '' }
      }
    }
    if (text.trim() === '') text = L('（这个文件没有差异）', '(no changes in this file)')
  }
  const truncated = text.length > DIFF_LIMIT
  if (truncated) text = `${text.slice(0, DIFF_LIMIT)}\n…（差异太长，已截断）`
  return { label, text, truncated, ok: true, stderr: '' }
}

// 某个文件的提交历史（简表）。
export function fileHistory(p, filePath) {
  const r = runGit(p, ['log', '-n', '20', '--format=%h  %ad  %an  %s', '--date=format:%m-%d %H:%M', '--', filePath], 15000)
  if (!r.ok) return { ok: false, text: '', stderr: r.stderr }
  return { ok: true, text: r.stdout.trim() || L('（这个文件还没有提交历史）', '(no history for this file)'), stderr: '' }
}

export function stashes(p) {
  const r = runGit(p, ['stash', 'list', '--format=%gd%x1f%gs'], 10000)
  if (!r.ok) return []
  return r.stdout.split('\n').filter(Boolean).map((line) => {
    const [ref, ...rest] = line.split('\x1f')
    return { ref: ref.trim(), text: rest.join('\x1f').trim() }
  }).slice(0, 10)
}

export function remotes(p) {
  const r = runGit(p, ['remote', '-v'], 10000)
  const seen = new Map()
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)$/)
    if (m && !seen.has(m[1])) seen.set(m[1], m[2])
  }
  return [...seen.entries()].map(([name, url]) => ({ name, url }))
}

// 当前生效的提交身份（仓库本地优先，其次全局）。
export function gitIdentity(p) {
  const name = runGit(p, ['config', 'user.name'], 8000)
  const email = runGit(p, ['config', 'user.email'], 8000)
  return {
    name: name.ok ? name.stdout.trim() : '',
    email: email.ok ? email.stdout.trim() : '',
  }
}

// 分开读取提交身份：本仓库（--local）与全局（--global）各自独立。
export function gitIdentities(p) {
  const get = (target, scope, key) => {
    const r = runGit(target, ['config', scope, key], 8000)
    return r.ok ? r.stdout.trim() : ''
  }
  return {
    local: {
      name: p ? get(p, '--local', 'user.name') : '',
      email: p ? get(p, '--local', 'user.email') : '',
    },
    global: {
      name: get(undefined, '--global', 'user.name'),
      email: get(undefined, '--global', 'user.email'),
    },
  }
}

// 扫描常见目录，找出带 .git 的项目，供首次选择仓库。
export function repoCandidates() {
  const bases = [
    path.join(os.homedir(), 'workspace'),
    '/sdcard/projects',
    '/sdcard/Download',
    process.cwd(),
  ]
  const found = new Map()
  for (const base of bases) {
    let entries = []
    try { entries = fs.readdirSync(base, { withFileTypes: true }) } catch { continue }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue
      const full = path.join(base, ent.name)
      if (found.has(full)) continue
      try {
        if (fs.existsSync(path.join(full, '.git'))) {
          let mtime = 0
          try { mtime = fs.statSync(full).mtimeMs } catch { /* 忽略 */ }
          found.set(full, { path: full, name: ent.name, mtime })
        }
      } catch { /* 忽略 */ }
    }
    if (found.size >= 16) break
  }
  return [...found.values()].sort((a, b) => b.mtime - a.mtime).slice(0, 12)
}
