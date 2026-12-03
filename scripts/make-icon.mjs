// PUSULA simgesini bağımlılık olmadan üretir: resources/icon.png, icon.ico, tray.png
// Çizim: turkuaz yuvarlatılmış kare + beyaz halka + kırmızı/beyaz pusula iğnesi (SDF ile kenar yumuşatma)
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources')
mkdirSync(out, { recursive: true })

const CRC = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
const crc32 = (buf) => {
  let c = -1
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function png(size, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(td))
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const clamp = (v) => Math.max(0, Math.min(1, v))
// İşaretli mesafe fonksiyonları (birim: simge genişliğinin oranı, merkez 0,0)
const sdRoundBox = (x, y, b, r) => {
  const qx = Math.abs(x) - b + r
  const qy = Math.abs(y) - b + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
const sdTri = (px, py, a, b, c) => {
  // üçgen (Inigo Quilez)
  const e0 = [b[0] - a[0], b[1] - a[1]], e1 = [c[0] - b[0], c[1] - b[1]], e2 = [a[0] - c[0], a[1] - c[1]]
  const v0 = [px - a[0], py - a[1]], v1 = [px - b[0], py - b[1]], v2 = [px - c[0], py - c[1]]
  const pq = (v, e) => {
    const t = clamp((v[0] * e[0] + v[1] * e[1]) / (e[0] * e[0] + e[1] * e[1]))
    return [v[0] - e[0] * t, v[1] - e[1] * t]
  }
  const q0 = pq(v0, e0), q1 = pq(v1, e1), q2 = pq(v2, e2)
  const s = Math.sign(e0[0] * e2[1] - e0[1] * e2[0])
  const d0 = [q0[0] ** 2 + q0[1] ** 2, s * (v0[0] * e0[1] - v0[1] * e0[0])]
  const d1 = [q1[0] ** 2 + q1[1] ** 2, s * (v1[0] * e1[1] - v1[1] * e1[0])]
  const d2 = [q2[0] ** 2 + q2[1] ** 2, s * (v2[0] * e2[1] - v2[1] * e2[0])]
  const d = [Math.min(d0[0], d1[0], d2[0]), Math.min(d0[1], d1[1], d2[1])]
  return -Math.sqrt(d[0]) * Math.sign(d[1])
}

function render(size, { plain = false } = {}) {
  const buf = Buffer.alloc(size * size * 4)
  const aa = 1.2 / size
  const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]
  const ang = Math.PI / 4
  const N = rot(0, -0.3, ang), S = rot(0, 0.3, ang), L = rot(-0.085, 0, ang), R = rot(0.085, 0, ang)
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / size - 0.5
      const y = (j + 0.5) / size - 0.5
      let col = [0, 0, 0], a = 0
      const over = (c, cov) => {
        col = col.map((v, k) => v * (1 - cov) + c[k] * cov)
        a = a + cov * (1 - a)
      }
      const cov = (d) => clamp(0.5 - d / aa)
      // zemin
      const bg = cov(sdRoundBox(x, y, plain ? 0.5 : 0.46, plain ? 0.12 : 0.11))
      if (bg > 0) {
        // hafif dikey degrade
        const t = (y + 0.5)
        over([13 + t * -4, 148 - t * 30, 136 - t * 26], bg)
      }
      // halka
      const ring = Math.abs(Math.hypot(x, y) - 0.33) - 0.028
      over([255, 255, 255], cov(ring) * 0.95)
      // kuzey (kırmızı) ve güney (beyaz) iğne yarıları
      over([248, 250, 252], cov(sdTri(x, y, S, L, R)))
      over([239, 68, 68], cov(sdTri(x, y, N, R, L)))
      // merkez
      over([15, 23, 42], cov(Math.hypot(x, y) - 0.03))
      const o = (j * size + i) * 4
      // ön çarpımlı rengi düz renge çevir
      buf[o] = a ? Math.round(col[0] / a * a) : 0
      buf[o + 1] = a ? Math.round(col[1]) : 0
      buf[o + 2] = a ? Math.round(col[2]) : 0
      buf[o + 3] = Math.round(a * 255)
    }
  // renk değerleri "over" ile alfa ağırlıklı karıştırıldı; alfa ile böl
  for (let p = 0; p < buf.length; p += 4) {
    const al = buf[p + 3] / 255
    if (al > 0 && al < 1) for (let k = 0; k < 3; k++) buf[p + k] = Math.min(255, Math.round(buf[p + k] / al))
  }
  return buf
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs = Object.fromEntries(sizes.map((s) => [s, png(s, render(s))]))
writeFileSync(join(out, 'icon.png'), png(512, render(512)))
writeFileSync(join(out, 'tray.png'), png(32, render(32, { plain: true })))
writeFileSync(join(out, 'tray@2x.png'), png(64, render(64, { plain: true })))

// ICO: PNG gömülü girdiler
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = 6 + 16 * sizes.length
const entries = []
for (const s of sizes) {
  const e = Buffer.alloc(16)
  e[0] = s >= 256 ? 0 : s
  e[1] = s >= 256 ? 0 : s
  e.writeUInt16LE(1, 4)
  e.writeUInt16LE(32, 6)
  e.writeUInt32LE(pngs[s].length, 8)
  e.writeUInt32LE(offset, 12)
  offset += pngs[s].length
  entries.push(e)
}
writeFileSync(join(out, 'icon.ico'), Buffer.concat([header, ...entries, ...sizes.map((s) => pngs[s])]))
console.log('Simgeler üretildi →', out)
