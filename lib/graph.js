// 提交图：解析 git log --graph，按真实父提交关系计算泳道、节点和分叉/合并曲线。
// 主分支布局：左侧图形包含日期及下一行的提交人/短哈希，右侧两行显示提交信息，箭头在信息右边。
//
// 主分支布局：每块五行，图与右侧双行提交信息均为 320dp 高；图片包含日期，
// 日期下一行显示提交人/短哈希，右侧用原生双行列表显示提交信息并用箭头查看差异。
// 窄侧栏紧凑模式保留每提交一张真实连续图文，点按图片直接查看差异。
import { Raster, pngDataUri } from './png.js'
import { drawTextOutlined, drawText, fitText, measure, wrapTextLines } from './text.js'

// ── 普通布局几何（dp） ─────────────────────────────────────────────────
const SCALE = 3
export const IMG_H = 320 // 与 App 图片实际绘制高度一致
export const ROW_H = 64 // 原生双行 list 的固定行高
export const BLOCK_ROWS = 5 // 5 × 64 = 320，与右侧双行提交信息严格对齐
const DOT_Y = 23 // 圆点中心对齐右侧双行提交信息第一行
const GRAPH_MIN = 80 // 主分支图宽下限
const GRAPH_MAX = 160 // 与普通两列左列匹配，容纳 15/14dp 图片文字
const PAD_L = 10
const PAD_R = 6
const TEXT_GAP = 6
const TEXT_SIZE = 14
const META_SIZE = 15
const IDENTITY_SIZE = 14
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
export function graphGeometry(commits, { maxWidth = GRAPH_MAX, bitmapWidth, minWidth = GRAPH_MIN, showTime = true } = {}) {
  const maxLane = commits.reduce((m, c) => Math.max(m, c.lane), 0)
  const lanes = maxLane + 1
  const room = Math.max(0, maxWidth - PAD_L - PAD_R - DOT_R * 2)
  const pitch = lanes > 1 ? Math.min(MAX_PITCH, room / maxLane) : MAX_PITCH
  const textX0 = PAD_L + DOT_R * 2 + maxLane * pitch + TEXT_GAP
  let textW = 0
  if (showTime) for (const c of commits) {
    textW = Math.max(textW, measure(c.date || '', META_SIZE), measure(`${c.author || ''} · ${c.short || ''}`, IDENTITY_SIZE))
  }
  const width = clamp(Math.ceil(textX0 + textW + PAD_R), Math.min(minWidth, maxWidth), maxWidth)
  const rasterWidth = bitmapWidth ?? width
  const offset = Math.max(0, rasterWidth - width)
  return {
    lanes,
    maxLane,
    pitch,
    width,
    bitmapWidth: rasterWidth,
    textX: offset + textX0,
    x(lane) {
      return offset + PAD_L + DOT_R + lane * pitch
    },
  }
}

// 画一块连续图形：连线画全部（跨块部分由图片边缘自然裁掉），圆点只画本块行。
function drawBlock(raster, commits, rowOf, geom, from, to, { rowHeight = ROW_H, dotY = DOT_Y, height = IMG_H, scale = SCALE, showTime = true } = {}) {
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

  if (showTime) {
    const meta = [138, 148, 166, 255]
    const identity = [113, 123, 138, 255]
    for (let i = from; i < to; i++) {
      const c = commits[i]
      const maxText = geom.bitmapWidth - geom.textX - 2
      const [dateText] = fitText(c.date || '', META_SIZE, maxText)
      drawText(raster, dateText, w(geom.textX), w(y(i) + META_SIZE * 0.36), w(META_SIZE), meta)
      const short = c.short || ''
      const shortWidth = measure(short, IDENTITY_SIZE)
      const separator = ' · '
      const separatorWidth = measure(separator, IDENTITY_SIZE)
      const authorWidth = Math.max(0, maxText - shortWidth - separatorWidth)
      const [authorFitted] = fitText(c.author || '', IDENTITY_SIZE, authorWidth)
      const identityFitted = `${authorFitted}${separator}${short}`
      drawText(raster, identityFitted, w(geom.textX), w(y(i) + 22), w(IDENTITY_SIZE), identity)
    }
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
 * 主分支图形块：每 BLOCK_ROWS 行一张图，与右侧小字号提交卡等高。
 * 图形保留日期、连续泳道、节点和真实分叉合并曲线。
 */
export function renderGraphBlocks(commits, { maxWidth = GRAPH_MAX } = {}) {
  // 普通位图本身按泳道图宽生成：原生 Image 使用 BoxFit.cover，
  // 若位图更宽会居中裁剪并丢失右侧泳道；等宽位图可保证图形完整。
  const geom = graphGeometry(commits, { maxWidth })
  const rowOf = new Map(commits.map((c, i) => [c.hash, i]))
  const topo = commits.map((c) => `${c.hash}:${c.short}:${c.author}:${c.lane}:${c.head ? 1 : 0}:${c.parents.join('.')}:${c.date || ''}`).join('|')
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
  const geom = graphGeometry(commits, { maxWidth: INLINE_GRAPH_MAX, bitmapWidth: 0, showTime: false })
  const rowOf = new Map(commits.map((c, i) => [c.hash, i]))
  const topo = commits.map((c) => `${c.hash}:${c.short}:${c.author}:${c.lane}:${c.head ? 1 : 0}:${c.parents.join('.')}:${c.date || ''}`).join('|')
  const items = commits.map((c, index) => {
    const key = `inline-item|${geom.width}|${geom.pitch.toFixed(2)}|${topo}|${index}`
    const src = cachedImage(key, () => {
      const raster = new Raster(INLINE_W * INLINE_SCALE, INLINE_H * INLINE_SCALE)
      drawBlock(raster, commits, rowOf, geom, index, index + 1, {
        rowHeight: INLINE_H,
        dotY: INLINE_DOT_Y,
        height: INLINE_H,
        scale: INLINE_SCALE,
        showTime: false,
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
