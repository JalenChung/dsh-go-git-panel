// 提交图：把 git log --graph 的输出解析成提交序列，自己算泳道与连线，
// 首页则把节点与连线直接写进每条提交文字，避免 App 在窄侧栏里把图和文字拆成上下两块。
//
// 布局对标 VSCode / IDEA：
//   · 每个提交一个圆点，圆点在行中心，与右侧文本行同高对齐；
//   · 主线（第一父）沿同一条泳道竖直下行；
//   · 合并（其余父）从子节点画一条 S 形曲线拐到父泳道，再直线连到父节点；
//   · 每条泳道一种颜色，HEAD 画成空心圆环，深浅色主题都能看。
//
// 之所以按「块」渲染：插件视图的 image 高度 = 宽 / aspect 且最高 320dp，
// 唯一能精确对齐的做法是「一块图 + 一块等高文本行」；块内的行距由文本行高
// （52dp）决定，图按同样的行距切片，圆点自然压在每一行文字的中心。
// 块与块之间只有一条 8dp 的缝（容器间距的下限），连线在图片边缘断开一点点。
import { Raster, pngDataUri } from './png.js'
import { measure, drawText, fitText } from './text.js'

// ── 几何（dp；图片按 SCALE 倍分辨率画硬边，App 缩放时自然抗锯齿） ─────────
const SCALE = 3
export const IMG_H = 320 // 图片高（dp）—— 与 App 的图片高度上限一致，保证尺寸固定
export const ROW_H = 64 // 一行提交的高（与 list 两行行高一致：说明 + 提交人）
export const BLOCK_ROWS = 5 // 一块几行（5 × 64 = 320，正好铺满图片）
const DOT_Y = 23 // 圆点在行内的纵向位置：对齐「提交说明」那一行（下方是提交人）
const IMG_MIN = 80 // 图片最窄（dp）：宽高比下限 0.25 × 高 320
const IMG_MAX = 148 // 图片最宽（dp）：必须窄于列宽，保证按 320 高取景
const PAD_L = 10
const PAD_R = 6
const TEXT_GAP = 6 // 图形区与时间的间距
const TEXT_SIZE = 14 // 提交说明字号（dp，位图字）
const META_SIZE = 11 // 时间字号（dp，位图字）
const META_DY = -13.5 // 提交人+时间的基线偏移：位于说明文字左上方（避开重叠）
const MAX_PITCH = 18
const LINE_W = 2.1
const DOT_R = 4.7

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
      graph: prefix.slice(0, star + 1),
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

// ── 与文字同排的提交图 ─────────────────────────────────────────────────
// 不使用「图片列 + 文字列」：原生 row 在窄侧栏会自动折行，而这里图和文字在同一个
// list 条目的同一段文字里，宽度变化也不会把提交图整块甩到文字上方。
function rawGraph(c) {
  // 兼容调用方手工构造、但没有原始 --graph 前缀的提交对象。
  return typeof c.graph === 'string'
    ? c.graph
    : `${'│ '.repeat(Math.max(0, c.lane ?? 0))}*`
}

function graphGlyphs(raw, c) {
  return raw
    .replace(/\*/g, c.head ? '◎' : '●')
    .replace(/\|/g, '│')
    .replace(/\//g, '╱')
    .replace(/\\/g, '╲')
    .replace(/_/g, '─')
}

/** 提交说明左侧的图：节点与原始 Git 输出里的连线。 */
export function graphLabel(c) {
  return `${graphGlyphs(rawGraph(c), c)} `
}

/** 提交人、时间、哈希左侧的连线延续。 */
export function graphContinuation(c) {
  const raw = rawGraph(c).replace(/\*/g, ' ')
  return `${graphGlyphs(raw, c)} `
}

// ── 渲染 ───────────────────────────────────────────────────────────────
function metaLine(c) {
  return c.date || ''
}

function geometry(commits) {
  const maxLane = commits.reduce((m, c) => Math.max(m, c.lane), 0)
  const lanes = maxLane + 1
  // 泳道间距：够用就好，泳道多时自动收紧。
  const pitch = lanes > 1 ? Math.min(MAX_PITCH, (IMG_MAX - PAD_L - DOT_R * 2) / maxLane) : MAX_PITCH
  // 图形区贴左、时间紧挨其右；图宽随内容（泳道数 + 时间长度）收放。
  const textX = PAD_L + maxLane * pitch + DOT_R * 2 + TEXT_GAP
  let textW = 0
  for (const c of commits) textW = Math.max(textW, measure(metaLine(c), META_SIZE))
  const width = Math.max(IMG_MIN, Math.min(IMG_MAX, Math.ceil(textX + textW + PAD_R)))
  return {
    pitch,
    width,
    textX,
    x(lane) {
      return PAD_L + lane * pitch
    },
  }
}

// 画一块（from..to 行）：连线画全部（跨块的部分被图片边缘自然裁掉，下一块
// 从自己的顶边接着画，块间因此是连贯的），圆点只画本块的行。
function drawBlock(raster, commits, rowOf, geom, from, to) {
  const S = SCALE
  const w = (v) => v * S
  // 全局行号 → 本图内的 y（dp）：圆点压在「说明文字」行上，线贯通整行
  const y = (i) => (i - from) * ROW_H + DOT_Y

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
      const yp = inLog ? y(target) : IMG_H
      if (pi === 0) {
        if (inLog && Math.abs(xp - xc) > 0.5) {
          // 第一父换了泳道（少见）：拐一下再连过去。
          const bend = Math.min(ROW_H * 0.62, Math.max(16, (yp - yc) * 0.5))
          raster.bezier(w(xc), w(yc), w(xc), w(yc + bend * 0.75), w(xp), w(yp - bend * 0.75), w(xp), w(yp), w(LINE_W), color)
        } else {
          // 同泳道直连；父在窗口外就直通图底。
          raster.stroke([[w(xc), w(yc)], [w(xc), w(yp)]], w(LINE_W), color)
        }
      } else {
        // 合并：S 形曲线拐到父泳道，之后自然接上竖线到父节点。
        const bend = Math.min(ROW_H * 0.62, Math.max(16, (yp - yc) * 0.5))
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

  // 图里只放时间（灰色位图字，紧挨图形区）；提交说明是行里的原生文字。
  const meta = [138, 148, 166, 255] // 时间：灰
  for (let i = from; i < to; i++) {
    const c = commits[i]
    const [mt] = fitText(metaLine(c), META_SIZE, geom.width - geom.textX - 2)
    drawText(raster, mt, w(geom.textX), w(y(i) + META_SIZE * 0.36), w(META_SIZE), meta)
  }
}

// 渲染结果缓存：提交没变就不重画（data 每次订阅都会重建一遍）。
const CACHE = new Map()

/**
 * 渲染提交图：每 BLOCK_ROWS 行一张小图，与右侧文本行逐行对齐。
 * @returns {{images: string[], geom: object}} images = data URI 列表
 */
export function renderGraphBlocks(commits) {
  const geom = geometry(commits)
  const rowOf = new Map(commits.map((c, i) => [c.hash, i]))
  const topo = commits.map((c) => `${c.hash}:${c.lane}:${c.head ? 1 : 0}:${c.parents.join('.')}`).join('|')
  const images = []
  for (let from = 0; from < commits.length; from += BLOCK_ROWS) {
    const to = Math.min(commits.length, from + BLOCK_ROWS)
    const key = `${geom.width}|${geom.pitch.toFixed(2)}|${topo}|${from}`
    let uri = CACHE.get(key)
    if (uri === undefined) {
      const raster = new Raster(geom.width * SCALE, IMG_H * SCALE)
      drawBlock(raster, commits, rowOf, geom, from, to)
      uri = pngDataUri(raster.toPng())
      if (CACHE.size > 48) CACHE.clear()
      CACHE.set(key, uri)
    }
    images.push(uri)
  }
  return { images, geom }
}
