// จำลอง API ของ Scriptable เพื่อทดสอบ widget.js บนคอมพิวเตอร์ และเรนเดอร์เป็น HTML ดูหน้าตา
// ใช้: node preview/mock_scriptable.js out/ตารางสอน.js out/preview.html
const fs = require('fs')

const [, , scriptPath, outPath] = process.argv
const source = fs.readFileSync(scriptPath, 'utf8')

// ---------- mock API ----------
class Color {
  constructor(hex, alpha = 1) { this.hex = hex.replace('#', ''); this.alpha = alpha }
  static dynamic(light) { return light }
  css() {
    const h = this.hex.length === 3 ? this.hex.split('').map(c => c + c).join('') : this.hex
    const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))
    return `rgba(${r},${g},${b},${this.alpha})`
  }
}
const font = (weight, mono) => size => ({ weight, size, mono })
const Font = {
  heavyRoundedSystemFont: font(800), boldRoundedSystemFont: font(700), semiboldRoundedSystemFont: font(600),
  mediumRoundedSystemFont: font(500), regularRoundedSystemFont: font(400), boldSystemFont: font(700),
  semiboldMonospacedSystemFont: font(600, true),
}
class Size { constructor(w, h) { this.width = w; this.height = h } }
class Point { constructor(x, y) { this.x = x; this.y = y } }
class Rect { constructor(x, y, w, h) { Object.assign(this, { x, y, width: w, height: h }) } }
class Path {
  constructor() { this.items = [] }
  addRoundedRect(r, rx) { this.items.push(['rrect', r, rx]) }
  addEllipse(r) { this.items.push(['ellipse', r]) }
  move(p) { this.items.push(['move', p]) }
  addLine(p) { this.items.push(['line', p]) }
}
class LinearGradient { }
// DrawContext บันทึกคำสั่งวาดไว้ แล้วหน้า HTML จะวาดซ้ำลง <canvas>
class DrawContext {
  constructor() { this.ops = []; this.st = { fill: null, stroke: null, lw: 1, font: null, color: null, align: 'left' } }
  setFillColor(c) { this.st.fill = c.css() }
  setStrokeColor(c) { this.st.stroke = c.css() }
  setLineWidth(n) { this.st.lw = n }
  setFont(f) { this.st.font = f }
  setTextColor(c) { this.st.color = c.css() }
  setTextAlignedCenter() { this.st.align = 'center' }
  setTextAlignedLeft() { this.st.align = 'left' }
  addPath(p) { this.path = p }
  fillPath() { this.ops.push({ op: 'fillPath', items: this.path.items, fill: this.st.fill }) }
  strokePath() { this.ops.push({ op: 'strokePath', items: this.path.items, stroke: this.st.stroke, lw: this.st.lw }) }
  fillRect(r) { this.ops.push({ op: 'fillRect', r, fill: this.st.fill }) }
  fillEllipse(r) { this.ops.push({ op: 'fillEllipse', r, fill: this.st.fill }) }
  drawImageInRect(img, r) { if (img) this.ops.push({ op: 'image', img, r }) }
  drawImageAtPoint(img, p) { if (img) this.ops.push({ op: 'image', img, r: { x: p.x, y: p.y, width: img.size.width, height: img.size.height } }) }
  drawTextInRect(text, r) { this.ops.push({ op: 'text', text, r, font: this.st.font, color: this.st.color, align: this.st.align }) }
  getImage() { return { kind: 'draw', size: this.size, ops: this.ops } }
}

class Node {
  constructor(kind) { this.kind = kind; this.children = []; this.vertical = kind === 'widget' }
  addStack() { return this.push(new Node('stack')) }
  addText(s) { return this.push(Object.assign(new Node('text'), { text: String(s) })) }
  addDate(d) { return this.push(Object.assign(new Node('date'), { date: d, applyTimerStyle() { this.timer = true } })) }
  addImage(img) { return this.push(Object.assign(new Node('image'), { image: img })) }
  addSpacer(n) { return this.push(Object.assign(new Node('spacer'), { length: n })) }
  push(n) { this.children.push(n); return n }
  layoutVertically() { this.vertical = true }
  layoutHorizontally() { this.vertical = false }
  centerAlignContent() { this.align = 'center' }
  topAlignContent() { this.align = 'flex-start' }
  bottomAlignContent() { this.align = 'flex-end' }
  centerAlignText() { this.textAlign = 'center' }
  setPadding(t, l, b, r) { this.padding = [t, r, b, l] }
}
class ListWidget extends Node {
  constructor() { super('widget') }
  presentSmall() { } presentMedium() { } presentLarge() { }
}

const SFSymbol = { named: name => ({ image: { kind: 'symbol', name } }) }
const files = {}
const FileManager = {
  iCloud: () => ({
    documentsDirectory: () => '/icloud', joinPath: (a, b) => `${a}/${b}`,
    fileExists: p => p in files, isFileDownloaded: () => true, readString: p => files[p],
    writeString: (p, s) => { files[p] = s }, readImage: () => null, writeImage() { }, remove: p => delete files[p],
  }),
}

// Alert จำลอง: ตอบตามลำดับใน MENU_ANSWERS แล้วกดยกเลิก (-1) เมื่อหมด
const MENU_ANSWERS = (process.env.MENU || '').split(',').filter(Boolean).map(Number)
const menuLog = []
class MockAlert {
  constructor() { this.actions = [] }
  addAction(l) { this.actions.push(l) }
  addCancelAction() { }
  addTextField() { }
  textFieldValue() { return '#ff6699 light' }
  async presentSheet() { const i = MENU_ANSWERS.length ? MENU_ANSWERS.shift() : -1; menuLog.push([this.title, this.actions[i] ?? 'ยกเลิก']); return i }
  async present() { return this.presentSheet() }
}

// ---------- รันสคริปต์ในสถานการณ์ต่างๆ ----------
function run(family, param, nowIso) {
  const fixed = new Date(nowIso).getTime()
  const RealDate = Date
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [fixed])) }
    static now() { return fixed }
  }
  let result = null
  const env = {
    Color, Font, Size, Point, Rect, Path, LinearGradient, DrawContext, ListWidget, SFSymbol, FileManager,
    Date: FakeDate,
    Device: { screenSize: () => ({ width: 390, height: 844 }), isUsingDarkAppearance: () => false },
    Photos: {}, Alert: MockAlert, URLScheme: { forRunningScript: () => 'scriptable:///run/x' },
    config: { runsInWidget: family !== 'app', widgetFamily: family },
    args: { widgetParameter: param },
    Script: { setWidget: w => { result = w }, complete() { } },
  }
  const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor
  return new AsyncFunction(...Object.keys(env), source)(...Object.values(env)).then(() => {
    if (family === 'app') return { menuLog, files }
    if (!result) throw new Error('setWidget not called')
    return result
  })
}

// ---------- เรนเดอร์ HTML ----------
const SIZES = {
  small: [158, 158], medium: [338, 158], large: [338, 354],
  accessoryRectangular: [158, 72], accessoryCircular: [72, 72], accessoryInline: [240, 22],
}
const images = []
const canvas = (img, style = '') => {
  images.push(img)
  return `<canvas data-i="${images.length - 1}" style="flex:none;width:${img.size.width}px;height:${img.size.height}px;${style}"></canvas>`
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const c = v => v instanceof Color ? v.css() : 'inherit'
const fmtTimer = (d, now) => {
  const s = Math.max(0, Math.round((d - now) / 1000)); const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

function render(n, now, parentVertical) {
  if (n.kind === 'spacer') return n.length == null ? '<div style="flex:1"></div>'
    : `<div style="flex:none;${parentVertical ? 'height' : 'width'}:${n.length}px"></div>`
  const fontCss = f => f ? `font-size:${f.size}px;font-weight:${f.weight};${f.mono ? 'font-variant-numeric:tabular-nums;' : ''}` : 'font-size:14px;'
  if (n.kind === 'text' || n.kind === 'date') {
    const s = n.kind === 'date' ? fmtTimer(n.date, now) : n.text
    const stretch = n.textAlign === 'center' ? 'align-self:stretch;' : ''
    return `<div class="t" style="${stretch}${fontCss(n.font)}color:${c(n.textColor)};opacity:${n.textOpacity ?? 1};text-align:${n.textAlign || 'left'}">${esc(s)}</div>`
  }
  if (n.kind === 'image') {
    const img = n.image
    if (img.kind === 'symbol') return `<div style="flex:none;width:${n.imageSize?.width}px;height:${n.imageSize?.height}px;border-radius:50%;background:${c(n.tintColor)}"></div>`
    return canvas(img)
  }
  const st = []
  st.push(`display:flex;flex-direction:${n.vertical ? 'column' : 'row'}`)
  st.push(`align-items:${n.align || (n.vertical ? 'flex-start' : 'center')}`)
  if (n.padding) st.push(`padding:${n.padding.map(p => p + 'px').join(' ')}`)
  if (n.backgroundColor) st.push(`background:${c(n.backgroundColor)}`)
  if (n.cornerRadius) st.push(`border-radius:${n.cornerRadius}px`)
  if (n.borderWidth) st.push(`box-shadow:inset 0 0 0 ${n.borderWidth}px ${c(n.borderColor)}`)
  if (n.size) {
    if (n.size.width) st.push(`width:${n.size.width}px;flex:none;box-sizing:border-box`)
    if (n.size.height) st.push(`height:${n.size.height}px;box-sizing:border-box`)
  }
  if (n.align === 'center' && n.size?.width) st.push('justify-content:center')
  // stack ใน Scriptable กว้างเท่าเนื้อหา ยกเว้นมี spacer แบบยืดได้อยู่ข้างใน
  const flexible = n.children.some(ch => ch.kind === 'spacer' && ch.length == null)
  if (n.kind === 'stack' && parentVertical && !n.size?.width && (flexible || n.vertical)) st.push('align-self:stretch')
  if (n.kind === 'stack' && !parentVertical && !n.size?.width) st.push(flexible || n.vertical ? 'flex:1 1 auto;min-width:0' : 'flex:0 1 auto;min-width:0')
  return `<div style="${st.join(';')}">${n.children.map(ch => render(ch, now, n.vertical)).join('')}</div>`
}

function renderWidget(w, family, now) {
  const [W, H] = SIZES[family]
  let bg = 'transparent'
  if (w.backgroundGradient) bg = `linear-gradient(135deg, ${w.backgroundGradient.colors.map(x => x.css()).join(',')})`
  const acc = family.startsWith('accessory')
  const pad = w.padding ? w.padding.map(p => p + 'px').join(' ') : '16px'
  const bgImg = w.backgroundImage ? canvas(w.backgroundImage, 'position:absolute;inset:0;width:100%;height:100%') : ''
  return `<div class="w ${acc ? 'acc' : ''}" style="position:relative;width:${W}px;height:${H}px;background:${acc ? '#444a' : bg};border-radius:${family === 'accessoryCircular' ? '50%' : acc ? '10px' : '22px'};${acc ? 'color:#fff;' : ''}">${bgImg}
    <div class="inner" style="position:relative;box-sizing:border-box;padding:${acc ? '4px 6px' : pad};display:flex;flex-direction:column;height:100%;justify-content:${acc ? 'center' : 'flex-start'};${family === 'accessoryCircular' ? 'align-items:center;' : ''}">${w.children.map(ch => render(ch, now, true)).join('')}</div></div>`
}

// โค้ดฝั่งเบราว์เซอร์ วาดคำสั่งของ DrawContext ลง canvas
const PAINTER = `
function paint(cv, img){const s=2;cv.width=img.size.width*s;cv.height=img.size.height*s;const g=cv.getContext('2d');g.scale(s,s);draw(g,img)}
function trace(g,items){g.beginPath();for(const it of items){const[k,a,r]=it;
 if(k==='rrect'){g.roundRect(a.x,a.y,a.width,a.height,r||0)}else if(k==='ellipse'){g.moveTo(a.x+a.width,a.y+a.height/2);g.ellipse(a.x+a.width/2,a.y+a.height/2,a.width/2,a.height/2,0,0,Math.PI*2)}
 else if(k==='move'){g.moveTo(a.x,a.y)}else if(k==='line'){g.lineTo(a.x,a.y)}}}
function draw(g,img){for(const o of img.ops){
 if(o.op==='fillRect'){g.fillStyle=o.fill;g.fillRect(o.r.x,o.r.y,o.r.width,o.r.height)}
 else if(o.op==='fillEllipse'){g.fillStyle=o.fill;g.beginPath();g.ellipse(o.r.x+o.r.width/2,o.r.y+o.r.height/2,Math.abs(o.r.width/2),Math.abs(o.r.height/2),0,0,Math.PI*2);g.fill()}
 else if(o.op==='fillPath'){g.fillStyle=o.fill;trace(g,o.items);g.fill()}
 else if(o.op==='strokePath'){g.strokeStyle=o.stroke;g.lineWidth=o.lw;trace(g,o.items);g.stroke()}
 else if(o.op==='image'){g.save();g.translate(o.r.x,o.r.y);g.scale(o.r.width/o.img.size.width,o.r.height/o.img.size.height);draw(g,o.img);g.restore()}
 else if(o.op==='text'){g.fillStyle=o.color;g.font=(o.font?o.font.weight+' '+o.font.size+'px ':'12px ')+'"SF Pro Rounded","Noto Sans Thai",sans-serif';g.textBaseline='top';g.textAlign=o.align;
  g.fillText(o.text,o.align==='center'?o.r.x+o.r.width/2:o.r.x,o.r.y)}}}
document.querySelectorAll('canvas[data-i]').forEach(cv=>paint(cv,IMAGES[+cv.dataset.i]));`

const SCENARIOS = [
  ['อังคาร 11:30 (กำลังสอน)', '2026-11-03T11:30:00'],
  ['อังคาร 13:30 (คาบว่าง)', '2026-11-03T13:30:00'],
  ['ศุกร์ 16:40 (เลิกแล้ว)', '2026-11-06T16:40:00'],
]
const LAYOUTS = (process.env.LAYOUTS || [
  'small:ring glass', 'medium:ring glass', 'large:ring glasslight',
  'small:timeline glass', 'medium:timeline glass', 'large:timeline glasslight',
  'small:summary glass', 'medium:summary sakura', 'large:summary glass',
  'small:now glass', 'medium:today glasslight', 'medium:now mint', 'medium:week glass',
  ...['ocean', 'forest', 'aurora', 'galaxy', 'lava', 'coffee', 'lavender', 'peach', 'sky', 'lemon', 'rose', 'matcha',
    '#ff6699', '#ff6699 light', '#00aa88'].map(th => `small:now ${th}`),
  'large:week midnight', 'large:today sunset', 'small:now mono',
  'accessoryRectangular:', 'accessoryCircular:', 'accessoryInline:',
].join(',')).split(',').map(s => s.split(':'))

;(async () => {
  if (process.env.MENU) {
    const r = await run('app', '', '2026-11-03T11:30:00')
    r.menuLog.forEach(([t, a]) => console.log(`${t} -> ${a}`))
    console.log('settings:', r.files['/icloud/ตารางสอน-settings.json'])
    return
  }
  let html = `<!doctype html><meta charset="utf-8"><title>Widget Preview</title>
<style>body{font-family:"SF Pro Rounded","Noto Sans Thai",system-ui,sans-serif;background:#d9dde6;margin:16px}
h2{font-size:16px;margin:24px 0 8px}.row{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}
.cap{font:12px monospace;color:#444;margin-top:4px}.w{box-sizing:border-box;overflow:hidden;box-shadow:0 4px 14px #0002}
.t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.25;min-width:0}.over{outline:3px solid red}</style>`
  let count = 0
  for (const [label, iso] of SCENARIOS) {
    html += `<h2>${label}</h2><div class="row">`
    for (const [family, param] of LAYOUTS) {
      const w = await run(family, param, iso)
      html += `<div>${renderWidget(w, family, new Date(iso))}<div class="cap">${family} · "${param}"</div></div>`
      count++
    }
    html += '</div>'
  }
  html += `<script>const IMAGES=${JSON.stringify(images)};${PAINTER}
document.querySelectorAll('.w').forEach(w=>{const i=w.querySelector('.inner');if(i.scrollHeight>i.clientHeight+1||i.scrollWidth>i.clientWidth+1)w.classList.add('over')})</script>`
  fs.writeFileSync(outPath, html)
  console.log(`rendered ${count} widgets -> ${outPath}`)
})().catch(e => { console.error(e); process.exit(1) })
