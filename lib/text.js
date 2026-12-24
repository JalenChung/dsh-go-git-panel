// 位图文字：用手机自带的 Noto Sans CJK 把文字画进 PNG（插件环境没有画布，
// 字形轮廓自己展平、自己做扫描线填充）。字形来自 /system/fonts 的系统字体，
// 与界面文字观感一致。首次加载约 70ms，之后缓存。
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const fontkit = require('fontkit')

let FONT = null

function font() {
  if (!FONT) {
    const col = fontkit.openSync('/system/fonts/NotoSansCJK-Regular.ttc')
    FONT = Array.isArray(col.fonts)
      ? col.fonts.find((f) => /SC/.test(f.familyName || '')) || col.fonts[0]
      : col
  }
  return FONT
}

/** 文字宽度（dp）。 */
export function measure(text, size) {
  const f = font()
  return f.layout(String(text)).advanceWidth / f.unitsPerEm * size
}

// 把字形轮廓展平成多段折线（贝塞尔细分成 8–12 段），坐标翻转到 y 向下的光栅系。
function flatten(path, ox, oy, scale) {
  const contours = []
  let cur = null
  let cx = 0
  let cy = 0
  for (const c of path.commands) {
    const a = c.args
    switch (c.command) {
      case 'moveTo':
        cur = []
        contours.push(cur)
        cur.push([ox + a[0] * scale, oy - a[1] * scale])
        cx = a[0]
        cy = a[1]
        break
      case 'lineTo':
        cur.push([ox + a[0] * scale, oy - a[1] * scale])
        cx = a[0]
        cy = a[1]
        break
      case 'quadraticCurveTo': {
        const [qx, qy, x1, y1] = a
        for (let i = 1; i <= 8; i++) {
          const t = i / 8
          const u = 1 - t
          cur.push([
            ox + (u * u * cx + 2 * u * t * qx + t * t * x1) * scale,
            oy - (u * u * cy + 2 * u * t * qy + t * t * y1) * scale,
          ])
        }
        cx = x1
        cy = y1
        break
      }
      case 'bezierCurveTo': {
        const [x1, y1, x2, y2, x3, y3] = a
        for (let i = 1; i <= 12; i++) {
          const t = i / 12
          const u = 1 - t
          cur.push([
            ox + (u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3) * scale,
            oy - (u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3) * scale,
          ])
        }
        cx = x3
        cy = y3
        break
      }
      case 'closePath':
        if (cur && cur.length) cur.push(cur[0])
        break
    }
  }
  return contours.filter((c) => c.length > 2)
}

// 奇偶规则的扫描线填充（自动处理中文字形的内部孔洞）。
function fill(contours, raster, rgba) {
  let minY = Infinity
  let maxY = -Infinity
  for (const c of contours) {
    for (const [, y] of c) {
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  const y0 = Math.max(0, Math.floor(minY))
  const y1 = Math.min(raster.h - 1, Math.ceil(maxY))
  for (let py = y0; py <= y1; py++) {
    const yc = py + 0.5
    const xs = []
    for (const c of contours) {
      for (let i = 1; i < c.length; i++) {
        const [ax, ay] = c[i - 1]
        const [bx, by] = c[i]
        if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) {
          xs.push(ax + ((bx - ax) * (yc - ay)) / (by - ay))
        }
      }
    }
    xs.sort((p, q) => p - q)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      raster.fillRect(xs[i], py, xs[i + 1] + 1, py + 1, rgba)
    }
  }
}

/**
 * 把一行文字画到光栅上（基线对齐）。
 * @param raster png.js 的 Raster
 * @param text 文字（超长由调用方先截断）
 * @param x 左边缘（dp）
 * @param baselineY 基线 y（dp，向下为正）
 * @param size 字号（dp）
 */
export function drawText(raster, text, x, baselineY, size, rgba) {
  const f = font()
  const scale = size / f.unitsPerEm
  const run = f.layout(String(text))
  let pen = 0
  for (const g of run.glyphs) {
    const contours = flatten(g.path, x + pen * scale, baselineY, scale)
    fill(contours, raster, rgba)
    pen += g.advanceWidth
  }
}

/** 深浅背景都可读的描边文字：先画深色轮廓，再画浅色字面。 */
export function drawTextOutlined(raster, text, x, baselineY, size, fillColor, outlineColor) {
  const d = Math.max(1, Math.round(size * 0.045))
  for (const [dx, dy] of [[-d, 0], [d, 0], [0, -d], [0, d], [-d, -d], [d, -d], [-d, d], [d, d]]) {
    drawText(raster, text, x + dx, baselineY + dy, size, outlineColor)
  }
  drawText(raster, text, x, baselineY, size, fillColor)
}

/** 按宽度截断（超出加 …），返回 [截断后的文字, 实际宽度]。 */
export function fitText(text, size, maxWidth) {
  const s = String(text)
  const full = measure(s, size)
  if (full <= maxWidth) return [s, full]
  const ell = '…'
  const ellW = measure(ell, size)
  let out = ''
  let w = 0
  for (const ch of s) {
    const cw = measure(ch, size)
    if (w + cw + ellW > maxWidth) break
    out += ch
    w += cw
  }
  return [out + ell, w + ellW]
}

/** 按宽度折行；最后一行仍超宽时加省略号，最多 maxLines 行。 */
export function wrapTextLines(text, size, maxWidth, maxLines = 2) {
  let remaining = String(text)
  const lines = []
  while (remaining && lines.length < maxLines) {
    if (lines.length === maxLines - 1) {
      lines.push(fitText(remaining, size, maxWidth)[0])
      break
    }
    let current = ''
    let width = 0
    for (const ch of remaining) {
      const charWidth = measure(ch, size)
      if (current && width + charWidth > maxWidth) break
      current += ch
      width += charWidth
    }
    if (!current) {
      current = remaining[0]
      width = measure(current, size)
    }
    lines.push(current)
    remaining = remaining.slice(current.length)
  }
  return lines
}
