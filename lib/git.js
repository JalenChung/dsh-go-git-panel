// git 命令封装与数据采集。所有命令都在绑定的仓库目录里同步执行，超时或失败都返回结构化结果，不抛异常。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const GIT_ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
  GIT_OPTIONAL_LOCKS: '0',
  LC_ALL: 'C.UTF-8',
  LANG: 'C.UTF-8',
}

export function runGit(repoPath, args, timeout = 30000) {
  try {
    const stdout = execFileSync('git', args, {
      cwd: repoPath || undefined,
      encoding: 'utf8',
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: GIT_ENV,
    })
    return { ok: true, code: 0, stdout: stdout ?? '', stderr: '' }
  } catch (e) {
    const stderr = String(e.stderr ?? e.message ?? '')
    return { ok: false, code: e.status ?? (e.killed ? -2 : -1), stdout: String(e.stdout ?? ''), stderr }
  }
}

// 把 git 的英文报错翻成人话，并挑出关键行。
export function humanError(op, r) {
  const raw = String(r?.stderr || r?.stdout || '').trim()
  const lower = raw.toLowerCase()
  let message = ''
  if (r?.killed || r?.code === -2) message = `${op}超时了，仓库可能太大或网络太慢。`
  else if (lower.includes('not a git repository')) message = '这个目录不是 Git 仓库。'
  else if (lower.includes('please tell me who you are') || lower.includes('unable to auto-detect email')) {
    message = '还没有配置 Git 用户名/邮箱：请在终端执行 git config --global user.name 与 user.email。'
  } else if (lower.includes('conflict')) {
    message = `${op}出现冲突（CONFLICT），请解决冲突后提交。`
  } else if (lower.includes('index.lock')) message = '另一个 Git 操作正在进行（index.lock），稍后再试。'
  else if (lower.includes('could not resolve host') || lower.includes('unable to access') || lower.includes('network')) {
    message = `${op}失败：网络不通或远程地址不对。`
  } else if (lower.includes('authentication') || lower.includes('permission denied') || lower.includes('403') || lower.includes('401')) {
    message = `${op}失败：没有权限，请检查账号或密钥。`
  } else if (lower.includes('non-fast-forward') || lower.includes('fetch first') || lower.includes('rejected')) {
    message = `${op}被拒绝：远程有新提交，先拉取（或勾选变基拉取）再试。`
  } else if (lower.includes('did not match any file')) message = `${op}失败：找不到对应的文件或提交。`
  else if (lower.includes('unknown revision') || lower.includes('bad revision') || lower.includes('needed a single revision')) {
    message = `${op}失败：提交号或分支名不对。`
  }
  else if (lower.includes('nothing to commit') || lower.includes('no changes added')) message = '没有可提交的改动。'
  else if (lower.includes('nothing staged') || lower.includes('did not match any')) message = '没有对应的改动。'
  else if (raw) {
    const line = raw.split('\n').find((l) => l.trim() !== '' && !l.startsWith('error:')) || raw.split('\n')[0]
    message = `${op}失败：${line.trim().replace(/^(fatal|error|warning|hint):\s*/i, '')}`
  } else message = `${op}失败。`
  // 附带一行 git 原文，方便定位。
  const keyLine = raw.split('\n').map((l) => l.trim()).filter((l) => l && /error|fatal|conflict|hint/i.test(l))[0]
  if (keyLine && !message.includes(keyLine)) message = `${message}（${keyLine.slice(0, 120)}）`
  return message.slice(0, 400)
}

export function isRepo(p) {
  if (!p) return false
  const r = runGit(p, ['rev-parse', '--is-inside-work-tree'], 10000)
  return r.ok && r.stdout.trim() === 'true'
}

// 分支 / 上游 / 领先落后，一次 status 拿到。
export function repoInfo(p) {
  const r = runGit(p, ['status', '--porcelain=v2', '--branch', '--untracked-files=all'], 20000)
  const info = { branch: '', detached: false, upstream: '', ahead: 0, behind: 0, headShort: '', ok: r.ok }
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
      if (m) { info.ahead = Number(m[1]); info.behind = Number(m[2]) }
    }
  }
  if (info.detached) {
    const h = runGit(p, ['rev-parse', '--short', 'HEAD'], 10000)
    info.headShort = h.ok ? h.stdout.trim() : '?'
  }
  return info
}

export const STATUS_TEXT = { M: '修改', A: '新增', D: '删除', R: '重命名', C: '复制', T: '类型改变', U: '冲突', '?': '未跟踪' }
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
    label = `提交 ${d.hash}`
  } else if (d.staged) {
    args = ['diff', '--cached', '--', d.path]
    label = `${d.path}（已暂存）`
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
    if (text.trim() === '') text = '（这个文件没有差异）'
  }
  const truncated = text.length > DIFF_LIMIT
  if (truncated) text = `${text.slice(0, DIFF_LIMIT)}\n…（差异太长，已截断）`
  return { label, text, truncated, ok: true, stderr: '' }
}

// 某个文件的提交历史（简表）。
export function fileHistory(p, filePath) {
  const r = runGit(p, ['log', '-n', '20', '--format=%h  %ad  %an  %s', '--date=format:%m-%d %H:%M', '--', filePath], 15000)
  if (!r.ok) return { ok: false, text: '', stderr: r.stderr }
  return { ok: true, text: r.stdout.trim() || '（这个文件还没有提交历史）', stderr: '' }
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
