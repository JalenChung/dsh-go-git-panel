// HTTPS Token 凭据库：只给本插件发出的 git 命令使用。
// Token 通过 git credential-store 写入权限 600 的文件，不放进插件状态、视图或命令行参数。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { L } from './i18n.js'

const HOME = os.homedir()
const STATE_DIR = path.join(HOME, '.dsh', 'dsh-go')
export const credentialFile = path.join(STATE_DIR, 'git-panel-credentials')

const BASE_ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
  GIT_OPTIONAL_LOCKS: '0',
  LC_ALL: 'C.UTF-8',
  LANG: 'C.UTF-8',
}

const HOST_RE = /^[A-Za-z0-9._-]+(?::\d{1,5})?$/
const MAX_TOKEN = 12000

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

// git 的 credential.helper 会交给 shell 解析；普通路径不加引号，含空格等字符时才加。
function helperSpec() {
  const p = credentialFile
  const simple = /^[A-Za-z0-9_./-]+$/.test(p)
  return `store --file=${simple ? p : shellQuote(p)}`
}

export function redactSecrets(text, secrets = []) {
  let out = String(text ?? '')
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length < 4) continue
    out = out.split(secret).join('***')
  }
  // https://user:token@host → https://***@host
  out = out.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)([^/\s@]+)@/gi, '$1***@')
  return out
}

// 让本插件发出的 git 命令能读取自己的凭据库；不改 ~/.gitconfig。
export function applyTokenEnv(env) {
  if (!env || typeof env !== 'object') return env
  let n = Number.parseInt(env.GIT_CONFIG_COUNT ?? '0', 10)
  if (!Number.isInteger(n) || n < 0 || n > 500) n = 0
  env.GIT_CONFIG_COUNT = String(n + 1)
  env[`GIT_CONFIG_KEY_${n}`] = 'credential.helper'
  env[`GIT_CONFIG_VALUE_${n}`] = helperSpec()
  return env
}

function normalizeHost(value) {
  const host = String(value ?? '').trim().toLowerCase()
  return HOST_RE.test(host) ? host : ''
}

function normalizeUser(value) {
  const user = String(value ?? '').trim()
  if (!user || /[\s\r\n]/.test(user)) return ''
  return user
}

function normalizeToken(value) {
  const token = String(value ?? '').trim()
  if (!token || token.length > MAX_TOKEN || /[\s\r\n]/.test(token)) return ''
  return token
}

export function normalizeTarget(hostIn, userIn) {
  const host = normalizeHost(hostIn)
  const user = normalizeUser(userIn)
  if (!host) return { ok: false, message: L('Token 主机名不正确', 'Invalid token host') }
  if (!user) return { ok: false, message: L('请填写 Token 用户名', 'Enter the token username') }
  return { ok: true, host, user }
}

function ensurePermissions() {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
    fs.chmodSync(STATE_DIR, 0o700)
    if (fs.existsSync(credentialFile)) fs.chmodSync(credentialFile, 0o600)
  } catch { /* 权限设置失败不影响后面的 git 报错 */ }
}

function credentialOp(op, input) {
  const args = [
    '-c', 'credential.helper=',
    '-c', `credential.helper=${helperSpec()}`,
    'credential', op,
  ]
  let r
  try {
    r = spawnSync('git', args, {
      input,
      encoding: 'utf8',
      timeout: 15000,
      env: BASE_ENV,
    })
  } catch (e) {
    return { ok: false, stderr: redactSecrets(String(e?.message ?? e)) }
  }
  if (r.error) return { ok: false, stderr: String(r.error.message ?? r.error) }
  return { ok: r.status === 0, stderr: redactSecrets(r.stderr || '') }
}

function saveFailure(r) {
  const detail = String(r?.stderr ?? '').trim().replace(/\s+/g, ' ').slice(0, 200)
  const base = L('保存 Token 失败：写不进本机凭据库', 'Could not save the token to the local credential store')
  return { ok: false, message: detail ? `${base}（${detail}）` : base }
}

export function saveToken(hostIn, userIn, tokenIn) {
  const target = normalizeTarget(hostIn, userIn)
  if (!target.ok) return target
  const { host, user } = target
  const token = normalizeToken(tokenIn)
  if (!token) return { ok: false, message: L('Token 为空或格式不正确', 'The token is empty or malformed') }

  const input = `protocol=https\nhost=${host}\nusername=${user}\npassword=${token}\n\n`
  const r = credentialOp('approve', input)
  if (!r.ok) return saveFailure(r)
  ensurePermissions()
  return { ok: true, message: L(`Token 已保存（${host}）`, `Token saved (${host})`) }
}

export function deleteToken(hostIn, userIn) {
  const host = normalizeHost(hostIn)
  if (!host) return { ok: false, message: L('Token 主机名不正确', 'Invalid token host') }
  const user = normalizeUser(userIn)
  let input = `protocol=https\nhost=${host}\n`
  if (user) input += `username=${user}\n`
  input += '\n'
  const r = credentialOp('reject', input)
  if (!r.ok) {
    const base = L('删除 Token 失败', 'Could not delete the token')
    const detail = String(r.stderr ?? '').trim().replace(/\s+/g, ' ').slice(0, 200)
    return { ok: false, message: detail ? `${base}（${detail}）` : base }
  }
  ensurePermissions()
  return { ok: true, message: L(`已删除 ${host} 的 Token`, `Token removed for ${host}`) }
}

function decodePart(value) {
  try { return decodeURIComponent(String(value ?? '')) } catch { return String(value ?? '') }
}

// 只列出主机和用户名，不读取/返回 token 内容。
export function listTokens() {
  let raw = ''
  try {
    const stat = fs.statSync(credentialFile)
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return []
    raw = fs.readFileSync(credentialFile, 'utf8')
  } catch {
    return []
  }
  const seen = new Set()
  const out = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let u
    try { u = new URL(trimmed) } catch { continue }
    if (u.protocol !== 'https:') continue
    const host = normalizeHost(u.host)
    if (!host) continue
    const user = decodePart(u.username)
    const key = `${host}\0${user}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ host, user })
  }
  return out.sort((a, b) => `${a.host}\0${a.user}`.localeCompare(`${b.host}\0${b.user}`))
}

/** 测试当前 HTTPS 远端；可指定本插件保存过 Token 的用户名。 */
export function testRemote(repoPath, remoteUrl, username = '') {
  let u
  try { u = new URL(String(remoteUrl ?? '')) } catch {
    return { ok: false, message: L('当前远端不是 https 地址，无法测试 Token', 'The remote is not an https URL, so the token cannot be tested') }
  }
  if (u.protocol !== 'https:') {
    return { ok: false, message: L('当前远端不是 https 地址，无法测试 Token', 'The remote is not an https URL, so the token cannot be tested') }
  }
  const host = normalizeHost(u.host)
  if (!host) return { ok: false, message: L('当前远端主机名不正确', 'The remote host is invalid') }
  const user = normalizeUser(username) || decodePart(u.username)
  const saved = listTokens().some((it) => it.host === host && (!user || it.user === user))
  if (!saved) {
    return { ok: false, message: L('这个主机还没有保存 Token', 'No token is saved for this host') }
  }
  // 测试时去掉 URL 里可能残留的密码，确保用的是本插件保存的凭据。
  const clean = new URL(u.href)
  clean.username = ''
  clean.password = ''
  if (user) clean.username = user

  const args = [
    '-c', 'credential.helper=',
    '-c', `credential.helper=${helperSpec()}`,
    'ls-remote', clean.href, 'HEAD',
  ]
  let r
  try {
    r = spawnSync('git', args, {
      cwd: repoPath,
      encoding: 'utf8',
      timeout: 50000,
      env: BASE_ENV,
    })
  } catch (e) {
    return { ok: false, message: `${L('测试 Token 失败：', 'Token test failed: ')}${redactSecrets(String(e?.message ?? e)).slice(0, 200)}` }
  }
  if (r.error) {
    const timedOut = r.error.code === 'ETIMEDOUT'
    return {
      ok: false,
      message: timedOut
        ? L('测试 Token 超时', 'Token test timed out')
        : `${L('测试 Token 失败：', 'Token test failed: ')}${redactSecrets(String(r.error.message ?? r.error)).slice(0, 200)}`,
    }
  }
  if (r.status === 0) return { ok: true, message: L('HTTPS 连接成功，Token 可用', 'HTTPS connection succeeded; the token works') }
  const detail = redactSecrets(`${r.stderr || ''}${r.stdout || ''}`).trim().replace(/\s+/g, ' ').slice(0, 260)
  return {
    ok: false,
    message: detail
      ? `${L('测试 Token 失败：', 'Token test failed: ')}${detail}`
      : L('测试 Token 失败，请检查主机、用户名和 Token 权限', 'Token test failed; check the host, username, and token permissions'),
  }
}
