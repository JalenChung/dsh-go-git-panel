// 首页提交图与提交差异所需的最小 Git 命令封装。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { L } from './i18n.js'

function gitEnv() {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_PAGER: 'cat',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C.UTF-8',
    LANG: 'C.UTF-8',
  }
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
    return { ok: false, code: e.status ?? (e.killed ? -2 : -1), stdout: String(e.stdout ?? ''), stderr: String(e.stderr ?? e.message ?? '') }
  }
}

export function isRepo(p) {
  if (!p) return false
  const r = runGit(p, ['rev-parse', '--is-inside-work-tree'], 10000)
  return r.ok && r.stdout.trim() === 'true'
}

const LOG_FORMAT = ['--pretty=format:%x1e%h%x1f%H%x1f%an%x1f%ad%x1f%D%x1f%P%x1f%s', '--date=format:%m-%d %H:%M']

export function logGraph(p, { limit = 24, scope = 'all' } = {}) {
  const args = ['log', '--graph', '--date-order', `--max-count=${limit}`]
  if (scope === 'branch') args.push('HEAD')
  else args.push('--all')
  args.push(...LOG_FORMAT)
  return runGit(p, args, 20000)
}

export function commitCount(p, scope = 'all') {
  const args = scope === 'branch' ? ['rev-list', '--count', 'HEAD'] : ['rev-list', '--count', '--all']
  const r = runGit(p, args, 10000)
  return r.ok ? Number(r.stdout.trim()) || 0 : 0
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
  const args = ['show', '--format=commit %h%n%s%n', '--patch', '--stat', d.hash]
  const label = L(`提交 ${d.hash}`, `Commit ${d.hash}`)
  const r = runGit(p, args, 20000)
  if (!r.ok) return { label, text: '', truncated: false, ok: false, stderr: r.stderr }
  let text = r.stdout
  if (text.trim() === '') text = L('（这个提交没有可显示的差异）', '(no changes in this commit)')
  const truncated = text.length > DIFF_LIMIT
  if (truncated) text = `${text.slice(0, DIFF_LIMIT)}\n…（差异太长，已截断）`
  return { label, text, truncated, ok: true, stderr: '' }
}

export function repoCandidates() {
  const roots = ['/sdcard/projects', path.join(process.cwd() || '.', '..'), process.cwd() || '.']
  const found = new Map()
  for (const root of roots) {
    try {
      for (const name of fs.readdirSync(root)) {
        const dir = path.join(root, name)
        if (isRepo(dir)) found.set(dir, dir)
      }
    } catch { /* 目录不可读就跳过 */ }
  }
  return [...found.values()].slice(0, 12).map(p => ({ name: path.basename(p), path: p }))
}
