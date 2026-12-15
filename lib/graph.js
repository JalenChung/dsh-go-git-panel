// 把 git log --graph 的输出解析成提交图行：
// 每行 = 一列等宽彩色的图形前缀（● 节点 / │ 泳道 / │/\_ 连线）+ 短哈希 + 提交说明 + 作者与时间 + 标签。
// 行以视图节点（text + spans）的形式放进 data.rows，由面板整体绑定渲染。

const CHAR_MAP = { '*': '●', '|': '│' }

const COLORS = {
  node: 'accent',
  line: 'blue',
  head: 'red',
  refs: 'green',
  meta: 'gray',
}

function mapChar(ch) {
  return CHAR_MAP[ch] ?? ch
}

// 图形前缀 → 若干个同色连续段。
function prefixRuns(prefix, headHere) {
  const runs = []
  for (const ch of prefix) {
    const mapped = mapChar(ch)
    const cls = ch === '*' ? (headHere ? 'head' : 'node') : 'line'
    const last = runs[runs.length - 1]
    if (last && last.cls === cls) last.text += mapped
    else runs.push({ cls, text: mapped })
  }
  return runs.map((r) => ({ text: r.text, color: COLORS[r.cls], mono: true }))
}

function rowSpans(runs, { short, subject, author, date, refs }) {
  const spans = [...runs]
  if (short) spans.push({ text: ` ${short} `, color: 'gray', mono: true })
  spans.push({ text: subject, weight: 'medium' })
  if (author || date) spans.push({ text: `  ${author}${author && date ? ' · ' : ''}${date}`, color: 'gray' })
  if (refs) spans.push({ text: `  ⇄ ${refs}`, color: 'green' })
  return spans
}

function plainRow(prefixText, { short, subject, author, date, refs }) {
  let out = prefixText
  if (short) out += ` ${short} `
  out += subject
  if (author || date) out += `  ${author}${author && date ? ' · ' : ''}${date}`
  if (refs) out += `  ⇄ ${refs}`
  return out
}

function cleanRefs(raw) {
  if (!raw) return ''
  return raw.replace(/^\s*\(/, '').replace(/\)\s*$/, '').trim()
}

/**
 * @param {string} logText git log --graph 的输出
 * @param {{maxRows?: number, maxSpans?: number}} opts
 * @returns {{rows: object[], commits: object[], hasMore: boolean}}
 */
export function buildGraphRows(logText, opts = {}) {
  const maxRows = opts.maxRows ?? 24
  const maxSpans = opts.maxSpans ?? 170
  const rows = []
  const commits = []
  let spans = 0
  let hasMore = false

  for (const line of logText.split('\n')) {
    const mark = line.indexOf('\x1e')
    let prefix
    let fields = null
    if (mark >= 0) {
      prefix = line.slice(0, mark)
      fields = line.slice(mark + 1).split('\x1f')
      if (fields.length < 7) fields = null
    } else {
      prefix = line
    }
    if (prefix === '' && fields === null) continue

    if (rows.length >= maxRows || spans >= maxSpans) {
      if (fields !== null) hasMore = true
      continue
    }

    if (fields === null) {
      // 只有连线的空行：保留，图形才连贯。
      const runs = prefixRuns(prefix, false)
      const node = { type: 'text', text: prefix.split('').map(mapChar).join(''), spans: runs }
      rows.push(node)
      spans += runs.length
      continue
    }

    const [short, hash, author, date, refsRaw, parents, subject] = fields
    const refs = cleanRefs(refsRaw)
    const headHere = /(^|,\s*)HEAD(\s*->|\s*$)/.test(refs) || refs === 'HEAD'
    const runs = prefixRuns(prefix, headHere)
    const info = { short, subject, author, date, refs }
    const node = { type: 'text', text: plainRow(prefix.split('').map(mapChar).join(''), info), spans: rowSpans(runs, info) }
    rows.push(node)
    spans += node.spans.length
    commits.push({ short, hash, author, date, refs, subject, parents: parents || '' })
  }
  return { rows, commits, hasMore }
}
