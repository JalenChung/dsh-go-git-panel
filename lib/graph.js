// 提交图：解析 git log --graph，按真实父提交关系计算泳道、节点和分叉/合并曲线。
// 图片只画图形，不画时间；可见图区宽度只由泳道数量决定。
//
// 普通布局：每块五行，图高 320dp 与原生五行列表等高；可见图宽按泳道数计算，
// 右侧原生提交说明占满剩余列。窄侧栏：每提交一张连续图文卡片，图区按泳道定宽，
// 提交文字占图区右侧剩余空间，点按卡片直接查看差异。
import { Raster, pngDataUri } from './png.js'
import { drawTextOutlined, fitText, wrapTextLines } from './text.js'

// ── 普通布局几何（dp） ─────────────────────────────────────────────────
const SCALE = 3
export const IMG_H = 320 // App 图片高度上限；aspect=图宽/320 时实际图宽正好等于图宽
export const ROW_H = 64 // 官方 DshUiListBlock.twoLineHeight
export const BLOCK_ROWS = 5 // 5 × 64 = 320，与原生五行列表严格等高
const DOT_Y = 23 // 圆点对齐提交说明第一行
const GRAPH_MIN = 32 // 保留真实泳道宽度差异
const GRAPH_MAX = 151 // 普通页面严格两列可用宽度范围
const PAD_L = 8
const PAD_R = 2
const MAX_PITCH = 18
const LINE_W = 2.1
const DOT_R = 4.5

// ── 窄侧栏图文一体几何 ────────────────────────────────────────────────
const INLINE_SCALE = 2 // 窄侧栏卡片分辨率：2 倍足够清晰，并显著减小数据体积
const INLINE_W = 200 // 参考宽度；实际按可用容器等比缩放
const INLINE_H = 100 // 每提交一张图文卡片，比例 2:1
const INLINE_GRAPH_MAX = 72
const INLINE_DOT_Y = 25
const INLINE_TEXT_GAP = 8
const INLINE_SUBJECT_SIZE = 15
const INLINE_AUTHOR_SIZE = 12

const PALETTE = [
  [79, 134, 217], // 蓝
  [47, 158, 99], // 绿
  [201, 138, 22], // 琥珀
  [138, 98, 214], // 紫
  [210, 96, 152], // 粉
  [217, 113, 60], // 橙
]
const laneColor = (lane) => PALETTE[lane % PALETTE.length]
const rgba = (c) => [c[0], c[1], c[2], 255]
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

// ── 解析 git log --graph ───────────────────────────────────────────────
const MARK = '\x1e'
const FIELD = '\x1f'

function cleanRefs(raw) {
  if (!raw) return ''
  return raw.replace(/^\s*\(/, '').replace(/\)\s*$/, '').trim()
}

/**
 * @param {string} logText git log --graph --pretty 的输出（只取提交行）
 * @returns {{lane:number, short:string, hash:string, author:string, date:string,
 *            refs:string, parents:string[], subject:string, head:boolean}[]}
 */
export function parseCommits(logText) {
  const commits = []
  for (const line of String(logText ?? '').split('\n')) {
    const mark = line.indexOf(MARK)
    if (mark < 0) continue // 只有连线的空行：连线由我们自己算，不需要
    const prefix = line.slice(0, mark)
    const fields = line.slice(mark + 1).split(FIELD)
    if (fields.length < 7) continue
    const star = prefix.indexOf('*')
    if (star < 0) continue
    const [short, hash, author, date, refsRaw, parents, subject] = fields
    const refs = cleanRefs(refsRaw)
    commits.push({
      lane: Math.floor(star / 2),
      short,
      hash,
      author,
      date,
      refs,
      parents: (parents || '').trim().split(/\s+/).filter(Boolean),
      subject,
      head: /(^|,\s*)HEAD(\s*->|\s*$)/.test(refs) || refs === 'HEAD',
    })
  }
  return commits
}

// ── 泳道几何 ───────────────────────────────────────────────────────────
export function graphGeometry(commits, { maxWidth = GRAPH_MAX, bitmapWidth, minWidth = GRAPH_MIN } = {}) {
  const maxLane = commits.reduce((m, c) => Math.max(m, c.lane), 0)
  const lanes = maxLane + 1
  const room = Math.max(0, maxWidth - PAD_L - PAD_R - DOT_R * 2)
  const pitch = lanes > 1 ? Math.min(MAX_PITCH, room / maxLane) : MAX_PITCH
  const width = clamp(Math.ceil(PAD_L + maxLane * pitch + DOT_R * 2 + PAD_R), Math.min(minWidth, maxWidth), maxWidth)
  // 默认图宽就是位图宽；需要在更宽位图中右对齐时，显式传 bitmapWidth。
  const rasterWidth = bitmapWidth ?? width
  const offset = Math.max(0, rasterWidth - width)
  return {
    lanes,
    maxLane,
    pitch,
    width,
    bitmapWidth: rasterWidth,
    x(lane) {
      return offset + PAD_L + DOT_R + lane * pitch
    },
  }
}

// 画一块连续图形：连线画全部（跨块部分由图片边缘自然裁掉），圆点只画本块行。
function drawBlock(raster, commits, rowOf, geom, from, to, { rowHeight = ROW_H, dotY = DOT_Y, height = IMG_H, scale = SCALE } = {}) {
  const S = scale
  const w = (v) => v * S
  const y = (i) => (i - from) * rowHeight + dotY

  // 同一泳道的连续提交必须始终用真实线段连接，不能只依赖父提交记录；
  // 这样分块、过滤范围或根提交缺失时，图形仍是连续泳道而不是孤立圆点。
  const laneRows = new Map()
  for (let i = 0; i < commits.length; i++) {
    const rows = laneRows.get(commits[i].lane) ?? []
    rows.push(i)
    laneRows.set(commits[i].lane, rows)
  }
  for (const [lane, rows] of laneRows) {
    const color = rgba(laneColor(lane))
    const x = w(geom.x(lane))
    for (let k = 1; k < rows.length; k++) {
      raster.stroke([[x, w(y(rows[k - 1]))], [x, w(y(rows[k]))]], w(LINE_W), color)
    }
  }

  for (let i = 0; i < commits.length; i++) {
    const c = commits[i]
    const color = rgba(laneColor(c.lane))
    const xc = geom.x(c.lane)
    const yc = y(i)
    const parents = c.parents.length ? c.parents : []
    for (let pi = 0; pi < parents.length; pi++) {
      const target = rowOf.get(parents[pi])
      const inLog = target !== undefined
      const xp = inLog ? geom.x(commits[target].lane) : xc
      const yp = inLog ? y(target) : height
      if (pi === 0) {
        if (inLog && Math.abs(xp - xc) > 0.5) {
          const bend = Math.min(rowHeight * 0.62, Math.max(16, (yp - yc) * 0.5))
          raster.bezier(w(xc), w(yc), w(xc), w(yc + bend * 0.75), w(xp), w(yp - bend * 0.75), w(xp), w(yp), w(LINE_W), color)
        } else {
          raster.stroke([[w(xc), w(yc)], [w(xc), w(yp)]], w(LINE_W), color)
        }
      } else {
        const bend = Math.min(rowHeight * 0.62, Math.max(16, (yp - yc) * 0.5))
        raster.bezier(w(xc), w(yc), w(xc), w(yc + bend * 0.75), w(xp), w(yp - bend * 0.75), w(xp), w(yp), w(LINE_W), color)
      }
    }
  }

  for (let i = from; i < to; i++) {
    const c = commits[i]
    const color = rgba(laneColor(c.lane))
    const x = w(geom.x(c.lane))
    const cy = w(y(i))
    if (c.head) raster.ring(x, cy, w(DOT_R + 0.9), w(2.2), color)
    else raster.disc(x, cy, w(DOT_R), color)
  }
}

// 渲染结果缓存：提交或几何没变就不重画。
const CACHE = new Map()
function cachedImage(key, draw) {
  let uri = CACHE.get(key)
  if (uri === undefined) {
    uri = draw()
    if (CACHE.size > 48) CACHE.clear()
    CACHE.set(key, uri)
  }
  return uri
}

/**
 * 普通布局的纯图形块：每 BLOCK_ROWS 行一张图，图高与右侧两行列表等高。
 * 图宽只取决于泳道数量，不包含时间或文字。
 */
export function renderGraphBlocks(commits, { maxWidth = GRAPH_MAX } = {}) {
  // 普通位图本身按泳道图宽生成：原生 Image 使用 BoxFit.cover，
  // 若位图更宽会居中裁剪并丢失右侧泳道；等宽位图可保证图形完整。
  const geom = graphGeometry(commits, { maxWidth })
  const rowOf = new Map(commits.map((c, i) => [c.hash, i]))
  const topo = commits.map((c) => `${c.hash}:${c.lane}:${c.head ? 1 : 0}:${c.parents.join('.')}`).join('|')
  const images = []
  for (let from = 0; from < commits.length; from += BLOCK_ROWS) {
    const to = Math.min(commits.length, from + BLOCK_ROWS)
    const key = `graph|${geom.width}|${geom.pitch.toFixed(2)}|${topo}|${from}`
    images.push(cachedImage(key, () => {
      const raster = new Raster(geom.bitmapWidth * SCALE, IMG_H * SCALE)
      drawBlock(raster, commits, rowOf, geom, from, to)
      return pngDataUri(raster.toPng())
    }))
  }
  return { images, geom }
}

/**
 * 窄侧栏连续图文卡片：每提交一张，图区按泳道定宽，文字占图区右侧剩余空间。
 * 每张卡片保留 commit.open 动作，点图片本身即可查看差异；相邻卡片用贯穿上下
 * 边缘的泳道与合并曲线保持连续关系。
 */
export function renderInlineGraphItems(commits) {
  const geom = graphGeometry(commits, { maxWidth: INLINE_GRAPH_MAX, bitmapWidth: 0 })
  const rowOf = new Map(commits.map((c, i) => [c.hash, i]))
  const topo = commits.map((c) => `${c.hash}:${c.lane}:${c.head ? 1 : 0}:${c.parents.join('.')}`).join('|')
  const items = commits.map((c, index) => {
    const key = `inline-item|${geom.width}|${geom.pitch.toFixed(2)}|${topo}|${index}`
    const src = cachedImage(key, () => {
      const raster = new Raster(INLINE_W * INLINE_SCALE, INLINE_H * INLINE_SCALE)
      drawBlock(raster, commits, rowOf, geom, index, index + 1, {
        rowHeight: INLINE_H,
        dotY: INLINE_DOT_Y,
        height: INLINE_H,
        scale: INLINE_SCALE,
      })
      const textX = geom.width + INLINE_TEXT_GAP
      const textMax = INLINE_W - textX - 8
      const ink = [244, 247, 252, 255]
      const muted = [215, 223, 235, 255]
      const outline = [24, 29, 38, 255]
      const subjectLines = wrapTextLines(c.subject || '—', INLINE_SUBJECT_SIZE, textMax, 2)
      for (let line = 0; line < subjectLines.length; line++) {
        drawTextOutlined(raster, subjectLines[line], textX * INLINE_SCALE, (20 + line * 23) * INLINE_SCALE, INLINE_SUBJECT_SIZE * INLINE_SCALE, ink, outline)
      }
      const author = `${c.author || '—'} · ${c.short || ''}`
      const [authorText] = fitText(author, INLINE_AUTHOR_SIZE, textMax)
      drawTextOutlined(raster, authorText, textX * INLINE_SCALE, 70 * INLINE_SCALE, INLINE_AUTHOR_SIZE * INLINE_SCALE, muted, outline)
      return pngDataUri(raster.toPng())
    })
    return {
      src,
      alt: c.subject || c.short,
      action: { id: 'commit.open', args: { hash: c.short } },
      hash: c.hash,
      short: c.short,
      subject: c.subject,
    }
  })
  return {
    items,
    geom: {
      ...geom,
      graphWidth: geom.width,
      width: INLINE_W,
      height: INLINE_H,
      textX: geom.width + INLINE_TEXT_GAP,
    },
  }
}
