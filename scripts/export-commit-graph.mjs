#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { createHtmlGraph } from '../lib/html-graph.js'

const args = process.argv.slice(2)
let repo = process.cwd()
let limit = 30
let output = null
let reply = false
let scope = 'all'
try {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--repo') repo = args[++i] || ''
    else if (arg === '--limit') limit = Number(args[++i])
    else if (arg === '--output') output = args[++i] || ''
    else if (arg === '--reply') reply = true
    else if (arg === '--scope') scope = args[++i] || ''
    else if (arg === '--help') {
      console.log('用法：node scripts/export-commit-graph.mjs [--repo 路径] [--limit 30] [--scope all|branch] [--output 文件.html] [--reply]')
      process.exit(0)
    } else throw new Error(`未知参数：${arg}`)
  }
  if (!['all', 'branch'].includes(scope)) throw new Error('scope 必须是 all 或 branch')
  if (!Number.isInteger(limit) || limit < 1 || limit > 120) throw new Error('limit 必须是 1–120 的整数')
  let html = createHtmlGraph(repo, { limit })
  if (scope === 'branch') html = html.replace("var scope='all',shown=10", "var scope='branch',shown=10").replace('aria-pressed="true">全部引用','aria-pressed="false">全部引用').replace('aria-pressed="false">当前分支','aria-pressed="true">当前分支')
  if (output) {
    const target = path.resolve(output)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, html, { mode: 0o600 })
    console.log(target)
  } else console.log(reply ? `\`\`\`dsh-app\n${html}\n\`\`\`` : html)
} catch (error) {
  console.error(error.message || String(error))
  process.exitCode = 1
}
