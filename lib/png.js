// 极简 PNG 编码器 + 光栅图元（零依赖，node:zlib 压缩）。
// 用途：把提交图的泳道、节点、合并曲线画成真正的图形（而不是文字符号），
// 输出小体积的索引色 PNG，交给插件视图的 image 组件显示。
// 在 3 倍分辨率上作硬边作图，由 App 缩放时自然抗锯齿，PNG 因此非常小。
import zlib from 'node:zlib'

// ── CRC32（PNG 分块校验） ────────────────────────────────────────────────
const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[n] = c >>> 0
}
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

// ── 光栅画布（RGBA） ────────────────────────────────────────────────────
export class Raster {
  constructor(width, height) {
    this.w = width
    this.h = height
    this.px = new Uint8Array(width * height * 4)
  }

  _set(x, y, rgba) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const i = (y * this.w + x) * 4
    this.px[i] = rgba[0]
    this.px[i + 1] = rgba[1]
    this.px[i + 2] = rgba[2]
    this.px[i + 3] = rgba[3]
  }

  fillRect(x0, y0, x1, y1, rgba) {
    const xs = Math.max(0, Math.round(x0))
    const ys = Math.max(0, Math.round(y0))
    const xe = Math.min(this.w, Math.round(x1))
    const ye = Math.min(this.h, Math.round(y1))
    for (let y = ys; y < ye; y++) for (let x = xs; x < xe; x++) this._set(x, y, rgba)
  }

  // 实心圆（硬边）。
  disc(cx, cy, r, rgba) {
    const r2 = r * r
    const y0 = Math.max(0, Math.floor(cy - r))
    const y1 = Math.min(this.h - 1, Math.ceil(cy + r))
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy
      const dx2 = r2 - dy * dy
      if (dx2 <= 0) continue
      const dx = Math.sqrt(dx2)
      this.fillRect(cx - dx, y, cx + dx + 1, y + 1, rgba)
    }
  }

  // 圆环（中心透明，深浅色主题都能透出底色）。
  ring(cx, cy, r, thickness, rgba) {
    const r2 = r * r
    const inner = Math.max(0, r - thickness)
    const inner2 = inner * inner
    const y0 = Math.max(0, Math.floor(cy - r))
    const y1 = Math.min(this.h - 1, Math.ceil(cy + r))
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy
      const d2 = dy * dy
      const outerDx = r2 - d2
      if (outerDx <= 0) continue
      const ox = Math.sqrt(outerDx)
      const ix = inner2 - d2 > 0 ? Math.sqrt(inner2 - d2) : 0
      this.fillRect(cx - ox, y, cx - ix + 1, y + 1, rgba)
      this.fillRect(cx + ix, y, cx + ox + 1, y + 1, rgba)
    }
  }

  // 粗折线 / 曲线：沿路径盖圆点，步距足够密就是平滑笔画。
  // 轴对齐的直线走快速通道（提交图里绝大多数是竖线）。
  stroke(points, width, rgba) {
    const r = width / 2
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1]
      const [x1, y1] = points[i]
      if (Math.abs(x1 - x0) < 0.01) {
        this.fillRect(x0 - r, Math.min(y0, y1), x0 + r + 1, Math.max(y0, y1) + 1, rgba)
        continue
      }
      if (Math.abs(y1 - y0) < 0.01) {
        this.fillRect(Math.min(x0, x1), y0 - r, Math.max(x0, x1) + 1, y0 + r + 1, rgba)
        continue
      }
      const d = Math.hypot(x1 - x0, y1 - y0)
      const step = Math.max(0.35, r * 0.45)
      const n = Math.max(1, Math.ceil(d / step))
      for (let k = 0; k <= n; k++) {
        const t = k / n
        this.disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, rgba)
      }
    }
  }

  // 三次贝塞尔（合并曲线的 S 形）。
  bezier(x0, y0, x1, y1, x2, y2, x3, y3, width, rgba, steps = 24) {
    const pts = []
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const u = 1 - t
      const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3
      const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
      pts.push([x, y])
    }
    this.stroke(pts, width, rgba)
  }

  // 编码为索引色 PNG（≤256 色，含透明），返回 Buffer。
  toPng() {
    const { w, h, px } = this
    const index = new Map()
    const palette = []
    const alpha = []
    const pixels = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) {
      const r = px[i * 4]
      const g = px[i * 4 + 1]
      const b = px[i * 4 + 2]
      const a = px[i * 4 + 3]
      const key = (r << 24) | (g << 16) | (b << 8) | a
      let idx = index.get(key)
      if (idx === undefined) {
        const entries = palette.length / 3
        if (entries >= 256) idx = 0 // 兜底：并入第一色（正常用不到）
        else {
          idx = entries
          index.set(key, idx)
          palette.push(r, g, b)
          alpha.push(a)
        }
      }
      pixels[i] = idx
    }

    // 扫描线：自适应选择 None / Sub / Up / Paeth 滤波，压缩率接近最优。
    const raw = Buffer.alloc(h * (w + 1))
    const line = new Uint8Array(w)
    const prev = new Uint8Array(w)
    let at = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) line[x] = pixels[y * w + x]
      const cand = [Buffer.alloc(w), Buffer.alloc(w), Buffer.alloc(w), Buffer.alloc(w)]
      for (let x = 0; x < w; x++) {
        const left = x > 0 ? line[x - 1] : 0
        const up = prev[x]
        const upLeft = x > 0 ? prev[x - 1] : 0
        const p = left + up - upLeft
        const pa = Math.abs(p - left)
        const pb = Math.abs(p - up)
        const pc = Math.abs(p - upLeft)
        const pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
        cand[0][x] = line[x]
        cand[1][x] = (line[x] - left) & 0xff
        cand[2][x] = (line[x] - up) & 0xff
        cand[3][x] = (line[x] - pred) & 0xff
      }
      let best = 0
      let bestScore = Infinity
      for (let f = 0; f < 4; f++) {
        let score = 0
        for (let x = 0; x < w; x++) {
          const v = cand[f][x]
          score += v < 128 ? v : 256 - v
        }
        if (score < bestScore) {
          bestScore = score
          best = f
        }
      }
      // 候选 3 是 Paeth，对应的滤波编号是 4（3 是 Average，我们没实现）。
      raw[at++] = best === 3 ? 4 : best
      cand[best].copy(raw, at)
      at += w
      prev.set(line)
    }

    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(w, 0)
    ihdr.writeUInt32BE(h, 4)
    ihdr[8] = 8 // 位深
    ihdr[9] = 3 // 索引色
    ihdr[10] = 0
    ihdr[11] = 0
    ihdr[12] = 0
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('PLTE', Buffer.from(palette)),
      chunk('tRNS', Buffer.from(alpha)),
      chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ])
  }
}

export function pngDataUri(buffer) {
  return `data:image/png;base64,${buffer.toString('base64')}`
}
