// ตารางสอน — วิดเจ็ต Scriptable สำหรับ iPhone
// ข้อมูลมาจาก TRWin ผ่าน trwin_to_widget.py (ฝังไว้ด้านล่าง)
// ถ้ามีไฟล์ timetable.json ในโฟลเดอร์ iCloud Drive/Scriptable จะใช้ไฟล์นั้นแทน
//
// Parameter ของวิดเจ็ต (กดค้างวิดเจ็ต > แก้ไขวิดเจ็ต > Parameter) ใส่คำคั่นด้วยเว้นวรรค:
//   เทมเพลต: auto | now | today | week | ring | timeline | summary
//   ธีม:     glass | glasslight | ocean | forest | aurora | galaxy | lava | coffee | lavender | peach
//            sky | lemon | rose | matcha | midnight | sakura | mint | sunset | paper | mono | auto
//            หรือรหัสสีเอง เช่น "#FF6699" / "#FF6699 light"
//   เสริม:   photo / nophoto (รูปพื้นหลัง)  noact (ซ่อนโฮมรูม/ประชุม)
//   เช่น "ring sakura"  หรือ  "timeline glasslight"
// เปิดสคริปต์ในแอป Scriptable เพื่อดูตัวอย่าง เปลี่ยนธีมเริ่มต้น และเลือกรูปพื้นหลัง

const EMBEDDED = /*__TIMETABLE_DATA__*/null
const VERSION = '4 (29 ต.ค. 69)'

const DAY_SHORT = ['', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
const DAY_FULL = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']
const VIEWS = ['auto', 'now', 'today', 'week', 'ring', 'timeline', 'summary']
const VIEW_NAMES = { now: 'คาบนี้', today: 'วันนี้', week: 'ทั้งสัปดาห์', ring: 'นาฬิกาวงแหวน', timeline: 'ไทม์ไลน์', summary: 'สรุปสัปดาห์' }

// blobs = ก้อนสีฟุ้งด้านหลังแบบกระจก [x, y, รัศมี] เป็นสัดส่วนของขนาดวิดเจ็ต
const THEMES = {
  glass: { bg: ['#161A33', '#0C0E1F'], blobs: ['#6D5BFF', '#FF5FA8', '#2EC5FF'], card: ['#FFFFFF', 0.13], border: ['#FFFFFF', 0.24],
    text: '#FFFFFF', sub: '#C3C7E6', accent: '#9FB2FF', grades: ['#FF6F91', '#FF9F5A', '#E8B931', '#3FC98A', '#45A8F5', '#9A7BFF'] },
  glasslight: { bg: ['#EEF1FF', '#F7EEFF'], blobs: ['#9DB1FF', '#FFA9D4', '#8FE3FF'], card: ['#FFFFFF', 0.5], border: ['#FFFFFF', 0.85],
    text: '#1C2040', sub: '#5C628C', accent: '#5352D6', grades: ['#E0507A', '#E9793A', '#C29412', '#1E9E66', '#2B7FD4', '#7651D6'] },
  midnight: { bg: ['#141E3C', '#0B0F1F'], blobs: ['#3A4FA8', '#24356E', '#5B3FA0'], card: ['#FFFFFF', 0.09], border: ['#FFFFFF', 0.14],
    text: '#F4F6FF', sub: '#9AA6CF', accent: '#7C9CFF', grades: ['#FF6F91', '#FF9F5A', '#E8C547', '#4CCB8A', '#4FAEF5', '#9D7BFF'] },
  sakura: { bg: ['#FFE4EC', '#FFD3E2'], blobs: ['#FFB1CB', '#FFD9A8', '#E7B8FF'], card: ['#FFFFFF', 0.5], border: ['#FFFFFF', 0.8],
    text: '#5A2340', sub: '#A0607E', accent: '#E8578A', grades: ['#E8578A', '#F0884A', '#C9A227', '#4FA36B', '#4A8FD8', '#9067D6'] },
  mint: { bg: ['#E3FBF1', '#D2F5E6'], blobs: ['#9FEBCB', '#BDE7FF', '#E6F7A8'], card: ['#FFFFFF', 0.5], border: ['#FFFFFF', 0.8],
    text: '#123D2E', sub: '#4E7F6B', accent: '#15A373', grades: ['#E0607E', '#E58A3A', '#B89A1E', '#15A373', '#2F86C9', '#7E5FC4'] },
  sunset: { bg: ['#FF8F5E', '#7A3FB8'], blobs: ['#FFC25E', '#FF5E8A', '#8E5BFF'], card: ['#FFFFFF', 0.18], border: ['#FFFFFF', 0.3],
    text: '#FFFFFF', sub: '#FFE3D1', accent: '#FFE27A', grades: ['#E0436B', '#E8743B', '#C99A12', '#2E9E68', '#2F7FD0', '#6C4BD1'] },
  paper: { bg: ['#FAF6EE', '#F1EADC'], card: ['#3B3025', 0.06], text: '#2B241C', sub: '#8A7D6B', accent: '#C2552D',
    grades: ['#C2552D', '#C98A1B', '#7D8C2A', '#3E8C6B', '#3B6FA8', '#7A55A6'] },
  mono: { bg: ['#000000', '#000000'], card: ['#FFFFFF', 0.1], text: '#FFFFFF', sub: '#8E8E93', accent: '#30D158',
    grades: ['#7C7C80', '#7C7C80', '#7C7C80', '#7C7C80', '#7C7C80', '#7C7C80'] },
}
const BLOB_SPOTS = [[0.12, 0.05, 0.75], [1.0, 0.45, 0.65], [0.35, 1.1, 0.8]]

// ธีมกระจกเพิ่มเติม สร้างจากสีพื้น + สีก้อนฟุ้ง 3 สี + สีเน้น
function glassTheme(dark, bg, blobs, accent) {
  const base = dark ? THEMES.glass : THEMES.glasslight
  return Object.assign({}, base, { bg, blobs, accent })
}
Object.assign(THEMES, {
  ocean: glassTheme(true, ['#0B1E33', '#061220'], ['#1E88E5', '#00C2B8', '#3D5AFE'], '#6FE3FF'),
  forest: glassTheme(true, ['#0F2418', '#08150E'], ['#2E9E5B', '#A3D14B', '#1B7A6B'], '#9BF2B6'),
  aurora: glassTheme(true, ['#0C1A2A', '#0A0F1E'], ['#21D19F', '#7B61FF', '#00B4D8'], '#7CFFCB'),
  galaxy: glassTheme(true, ['#1A0E2E', '#0D0718'], ['#B249F8', '#FF4FA3', '#3A2BD6'], '#E3A6FF'),
  lava: glassTheme(true, ['#1E0C0C', '#120606'], ['#FF4D2E', '#FF9F1C', '#C2185B'], '#FFB38A'),
  coffee: glassTheme(true, ['#22170F', '#140D08'], ['#A0673A', '#D9A066', '#6B4226'], '#F2C994'),
  lavender: glassTheme(false, ['#F3EEFF', '#ECE4FF'], ['#C4B0FF', '#E6B8FF', '#B3C7FF'], '#7B5CE0'),
  peach: glassTheme(false, ['#FFF1EA', '#FFE6DA'], ['#FFB899', '#FFD3A8', '#FFA8B8'], '#E86A3E'),
  sky: glassTheme(false, ['#EAF6FF', '#E1F0FF'], ['#9FD3FF', '#B8E7FF', '#C9C4FF'], '#2F7FD0'),
  lemon: glassTheme(false, ['#FFFBE6', '#FFF6CC'], ['#FFE680', '#C8F08F', '#FFD08A'], '#B8860B'),
  rose: glassTheme(false, ['#FFF0F3', '#FFE3EA'], ['#FF9DB5', '#FFC2D1', '#F5A3FF'], '#D63A6A'),
  matcha: glassTheme(false, ['#F1F8EC', '#E6F2DE'], ['#B5DE9A', '#D8EFA8', '#9FD8C3'], '#4C8A2E'),
})

const THEME_NAMES = {
  glass: '🔮 กระจกมืด', glasslight: '🫧 กระจกสว่าง', midnight: '🌙 เที่ยงคืน', sakura: '🌸 ซากุระ', mint: '🌿 มิ้นต์',
  sunset: '🌇 พระอาทิตย์ตก', paper: '📜 กระดาษ', mono: '⚫️ ขาวดำ', ocean: '🌊 มหาสมุทร', forest: '🌲 ป่าไม้',
  aurora: '🌌 ออโรรา', galaxy: '🪐 กาแล็กซี', lava: '🌋 ลาวา', coffee: '🤎 กาแฟ', lavender: '💜 ลาเวนเดอร์',
  peach: '🍑 พีช', sky: '☁️ ท้องฟ้า', lemon: '🍋 เลมอน', rose: '🌹 กุหลาบ', matcha: '🍵 มัทฉะ', auto: '🌗 อัตโนมัติ (ตามเครื่อง)',
}

// สีเองจากรหัส hex เช่น "#FF6699" หรือ "#FF6699 light" — สร้างธีมกระจกจากโทนสีนั้น
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360
  const k = n => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))))
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()
}

function customTheme(hex, light) {
  const [h, s] = hexToHsl(hex)
  const sat = Math.max(0.55, s)
  return light
    ? glassTheme(false, [hslToHex(h, 0.6, 0.96), hslToHex(h + 15, 0.55, 0.93)],
      [hslToHex(h, sat, 0.78), hslToHex(h + 40, sat, 0.82), hslToHex(h - 40, sat, 0.84)], hslToHex(h, 0.65, 0.42))
    : glassTheme(true, [hslToHex(h, 0.45, 0.12), hslToHex(h + 10, 0.5, 0.07)],
      [hslToHex(h, sat, 0.55), hslToHex(h + 40, sat, 0.58), hslToHex(h - 40, sat, 0.5)], hslToHex(h, 0.9, 0.78))
}

// ---------- ข้อมูลและการตั้งค่า ----------

const fm = FileManager.iCloud()
const dir = fm.documentsDirectory()
const DATA_PATH = fm.joinPath(dir, 'timetable.json')
const SETTINGS_PATH = fm.joinPath(dir, 'ตารางสอน-settings.json')
const PHOTO_PATH = fm.joinPath(dir, 'ตารางสอน-bg.jpg')

async function readFile(path) {
  if (!fm.fileExists(path)) return null
  if (!fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path)
  return fm.readString(path)
}

async function loadData() {
  const raw = await readFile(DATA_PATH)
  if (raw) return JSON.parse(raw)
  if (EMBEDDED) return EMBEDDED
  throw new Error('ไม่พบข้อมูลตารางสอน — รัน trwin_to_widget.py แล้วคัดลอกไฟล์ ตารางสอน.js มาใหม่')
}

async function loadSettings() {
  const raw = await readFile(SETTINGS_PATH)
  const s = Object.assign({ theme: 'glass', photo: false }, raw ? JSON.parse(raw) : {})
  // เทมเพลตที่เลือกจากเมนูในแอป แยกตามขนาดวิดเจ็ต (ไม่ต้องพิมพ์ Parameter)
  s.views = Object.assign({ small: 'now', medium: 'today', large: 'week' }, s.views)
  return s
}

function saveSettings(s) { fm.writeString(SETTINGS_PATH, JSON.stringify(s)) }

function parseOptions(param, settings) {
  const words = (param || '').toLowerCase().split(/[\s,;]+/).filter(Boolean)
  const hex = words.find(w => /^#?[0-9a-f]{6}$/.test(w) && !(w in THEMES))
  const light = words.includes('light')
  return {
    view: words.find(w => VIEWS.includes(w)) || 'auto',
    theme: hex ? `${hex.startsWith('#') ? hex : '#' + hex}${light ? '/light' : ''}`
      : words.find(w => w in THEMES || w === 'auto') || settings.theme,
    photo: words.includes('photo') || (settings.photo && !words.includes('nophoto')),
    hideActivities: words.includes('noact'),
    views: settings.views,
  }
}

// ขนาดวิดเจ็ต (pt) ตามขนาดจอ — ใช้วาดพื้นหลังและแบ่งช่องตารางให้พอดี
function widgetSize(family) {
  const sw = Device.screenSize().width
  const [s, wide, large] = sw >= 428 ? [170, 364, 382] : sw >= 414 ? [169, 360, 379] : sw >= 390 ? [158, 338, 354] : [155, 329, 345]
  return { small: new Size(s, s), medium: new Size(wide, s), large: new Size(wide, large), extraLarge: new Size(wide, large) }[family] || new Size(s, s)
}

// ---------- คำนวณคาบ ----------

function at(base, hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date(base)
  d.setHours(h, m, 0, 0)
  return d
}

function trwinDay(date) { return date.getDay() === 0 ? 7 : date.getDay() }

// รวมคาบติดกันที่เป็นวิชาและห้องเดียวกันเป็นบล็อกเดียว (คาบคู่)
function blocksFor(data, date, hideActivities) {
  const times = Object.fromEntries(data.periods.map(p => [p.no, p]))
  const slots = (data.days[String(trwinDay(date))] || []).filter(s => !(hideActivities && s.type === 'activity'))
  const label = n => times[n].label ?? n
  const blocks = []
  for (const s of slots) {
    const last = blocks[blocks.length - 1]
    const same = last && last.type === 'class' && s.type === 'class' && last.code === s.code &&
      last.class === s.class && last.room === s.room && last.to + 1 === s.period
    if (same) {
      last.to = s.period
      last.toLabel = label(s.period)
      last.end = at(date, times[s.period].end)
    } else {
      blocks.push(Object.assign({}, s, {
        from: s.period, to: s.period, fromLabel: label(s.period), toLabel: label(s.period),
        start: at(date, times[s.period].start), end: at(date, times[s.period].end),
      }))
    }
  }
  return blocks
}

function status(data, now, hideActivities) {
  const today = blocksFor(data, now, hideActivities)
  const current = today.find(b => b.start <= now && now < b.end) || null
  let next = today.find(b => b.start > now) || null
  let nextDay = null
  if (!next) {
    for (let i = 1; i <= 7; i++) {
      const d = new Date(now)
      d.setDate(d.getDate() + i)
      const b = blocksFor(data, d, hideActivities)
      if (b.length) { nextDay = { date: d, blocks: b }; next = b[0]; break }
    }
  }
  // ช่วงคาบว่างก่อนคาบถัดไป (ใช้วาดวงแหวน)
  const prevEnd = today.filter(b => b.end <= now).map(b => b.end).pop() || null
  return { today, current, next, nextDay, prevEnd }
}

// สถิติทั้งสัปดาห์ นับเป็นคาบ (คาบคู่ = 2)
function weekStats(data, now) {
  const today = trwinDay(now)
  const times = Object.fromEntries(data.periods.map(p => [p.no, p]))
  const s = { total: 0, done: 0, todayLeft: 0, todayTotal: 0, grades: {}, courses: {} }
  for (const [d, slots] of Object.entries(data.days)) {
    for (const c of slots) {
      if (c.type !== 'class') continue
      const day = Number(d)
      const done = today > 5 || day < today || (day === today && at(now, times[c.period].end) <= now)
      const grade = `ม.${parseInt(c.class, 10) || '?'}`
      s.total++
      if (done) s.done++
      if (day === today) { s.todayTotal++; if (!done) s.todayLeft++ }
      const g = s.grades[grade] || (s.grades[grade] = { total: 0, done: 0, rooms: new Set() })
      g.total++
      if (done) g.done++
      g.rooms.add(c.class)
      const k = c.code
      const course = s.courses[k] || (s.courses[k] = { code: k, name: c.name, count: 0, rooms: new Set() })
      course.count++
      course.rooms.add(c.class)
    }
  }
  return s
}

const fmt = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
// ชื่อคาบตามที่โรงเรียนตั้งใน TRWin (เช่น ช่องแรกคือ "คาบ 0" โฮมรูม)
const periodLabel = b => b.from === b.to ? `คาบ ${b.fromLabel}` : `คาบ ${b.fromLabel}–${b.toLabel}`
const title = b => b.type === 'class' ? `ม.${b.class}` : b.title
const detail = b => b.type === 'class' ? [b.code, b.name].filter(Boolean).join(' ') : 'กิจกรรม'
const minutesLeft = (to, now) => Math.max(0, Math.ceil((to - now) / 60000))

// ---------- ธีม ----------

function resolveTheme(name) {
  if (/^#[0-9a-f]{6}/i.test(name)) return customTheme(name.slice(0, 7), name.endsWith('/light'))
  if (name !== 'auto') return THEMES[name] || THEMES.glass
  const light = THEMES.paper, dark = THEMES.midnight
  const dyn = (a, b) => Color.dynamic(new Color(a), new Color(b))
  return {
    bg: [dyn(light.bg[0], dark.bg[0]), dyn(light.bg[1], dark.bg[1])],
    card: Color.dynamic(new Color(light.card[0], light.card[1]), new Color(dark.card[0], dark.card[1])),
    text: dyn(light.text, dark.text), sub: dyn(light.sub, dark.sub), accent: dyn(light.accent, dark.accent),
    grades: light.grades.map((c, i) => dyn(c, dark.grades[i])),
  }
}

const col = c => c instanceof Color ? c : Array.isArray(c) ? new Color(c[0], c[1]) : new Color(c)
// สีเดียวกันแต่โปร่งขึ้น (ใช้กับสีแบบ hex เท่านั้น สีแบบ dynamic คืนค่าเดิม)
const fade = (c, a) => typeof c === 'string' ? new Color(c, a) : col(c)

function gradeHex(t, b) {
  if (b.type !== 'class') return t.sub
  const g = parseInt(b.class, 10)
  return t.grades[(isNaN(g) ? 0 : g - 1) % t.grades.length]
}
const gradeColor = (t, b) => col(gradeHex(t, b))

// การ์ดกระจก: พื้นโปร่ง + ขอบบางสว่าง
function glass(stack, t, radius = 14) {
  stack.backgroundColor = col(t.card)
  stack.cornerRadius = radius
  if (t.border) { stack.borderColor = col(t.border); stack.borderWidth = 1 }
  return stack
}

// ---------- พื้นหลัง ----------

function drawCover(ctx, img, size) {
  const scale = Math.max(size.width / img.size.width, size.height / img.size.height)
  const w = img.size.width * scale, h = img.size.height * scale
  ctx.drawImageInRect(img, new Rect((size.width - w) / 2, (size.height - h) / 2, w, h))
}

// ก้อนสีฟุ้ง: วงรีซ้อนกันหลายชั้นค่อยๆ เข้มขึ้นตรงกลาง
function softBlob(ctx, hex, cx, cy, r) {
  const layers = 30
  for (let i = 0; i < layers; i++) {
    const rr = r * (1 - i / layers)
    ctx.setFillColor(new Color(hex, 0.035))
    ctx.fillEllipse(new Rect(cx - rr, cy - rr, rr * 2, rr * 2))
  }
}

// คืนภาพพื้นหลังขนาดเท่าวิดเจ็ต หรือ null ถ้าธีมนี้ใช้ไล่สีธรรมดา
function backgroundImage(t, opts, size) {
  const photo = opts.photo && fm.fileExists(PHOTO_PATH)
  if (!photo && !t.blobs) return null
  const ctx = new DrawContext()
  ctx.size = size
  ctx.respectScreenScale = true
  if (photo) {
    drawCover(ctx, fm.readImage(PHOTO_PATH), size)
    ctx.setFillColor(new Color('#000000', 0.32))
    ctx.fillRect(new Rect(0, 0, size.width, size.height))
  } else {
    ctx.setFillColor(new Color(t.bg[0]))
    ctx.fillRect(new Rect(0, 0, size.width, size.height))
    softBlob(ctx, t.bg[1], size.width, size.height, Math.max(size.width, size.height) * 0.9)
    const m = Math.max(size.width, size.height)
    t.blobs.forEach((hex, i) => {
      const [x, y, r] = BLOB_SPOTS[i % BLOB_SPOTS.length]
      softBlob(ctx, hex, x * size.width, y * size.height, r * m * 0.6)
    })
  }
  return ctx.getImage()
}

// ตั้งพื้นหลังและคืนธีมที่ใช้จริง (รูปพื้นหลังบังคับตัวอักษรสีขาว)
function applyBackground(w, t, opts, size, overlay) {
  const photo = opts.photo && fm.fileExists(PHOTO_PATH)
  const theme = photo ? Object.assign({}, t, { text: '#FFFFFF', sub: '#E6E6EA', card: ['#FFFFFF', 0.16], border: ['#FFFFFF', 0.3] }) : t
  let img = backgroundImage(theme, opts, size)
  if (overlay) {
    // เทมเพลตวงแหวนวาดวงแหวนทับพื้นหลังในภาพเดียวกัน เพื่อให้ข้อความอยู่กลางวงพอดี
    const ctx = new DrawContext()
    ctx.size = size
    ctx.respectScreenScale = true
    if (img) ctx.drawImageInRect(img, new Rect(0, 0, size.width, size.height))
    else {
      ctx.setFillColor(col(theme.bg[0]))
      ctx.fillRect(new Rect(0, 0, size.width, size.height))
    }
    overlay(ctx, theme)
    img = ctx.getImage()
  }
  if (img) w.backgroundImage = img
  else {
    const g = new LinearGradient()
    g.colors = theme.bg.map(col)
    g.locations = [0, 1]
    g.startPoint = new Point(0, 0)
    g.endPoint = new Point(1, 1)
    w.backgroundGradient = g
  }
  return theme
}

// ---------- ชิ้นส่วนกราฟิก ----------

function progressBar(width, height, fraction, fg, bg) {
  const ctx = new DrawContext()
  ctx.size = new Size(width, height)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const r = height / 2
  const track = new Path()
  track.addRoundedRect(new Rect(0, 0, width, height), r, r)
  ctx.addPath(track)
  ctx.setFillColor(bg)
  ctx.fillPath()
  if (fraction > 0) {
    const fill = new Path()
    fill.addRoundedRect(new Rect(0, 0, Math.max(height, width * Math.min(1, fraction)), height), r, r)
    ctx.addPath(fill)
    ctx.setFillColor(fg)
    ctx.fillPath()
  }
  return ctx.getImage()
}

// วงแหวนความคืบหน้า วาดลงบน ctx ที่มีอยู่ (ใช้ได้ทั้งพื้นหลังและภาพแยก)
function drawRing(ctx, cx, cy, radius, lineW, fraction, fg, track) {
  ctx.setStrokeColor(track)
  ctx.setLineWidth(lineW)
  const full = new Path()
  full.addEllipse(new Rect(cx - radius, cy - radius, radius * 2, radius * 2))
  ctx.addPath(full)
  ctx.strokePath()
  const f = Math.min(1, Math.max(0, fraction))
  if (f <= 0) return
  const steps = Math.max(2, Math.round(f * 120))
  const point = i => {
    const a = -Math.PI / 2 + (i / steps) * f * Math.PI * 2
    return new Point(cx + radius * Math.cos(a), cy + radius * Math.sin(a))
  }
  const arc = new Path()
  arc.move(point(0))
  for (let i = 1; i <= steps; i++) arc.addLine(point(i))
  ctx.setStrokeColor(fg)
  ctx.addPath(arc)
  ctx.strokePath()
  // หัวท้ายมน
  ctx.setFillColor(fg)
  for (const p of [point(0), point(steps)]) ctx.fillEllipse(new Rect(p.x - lineW / 2, p.y - lineW / 2, lineW, lineW))
}

// แถบไทม์ไลน์ของหนึ่งวัน: บล็อกสีตามระดับชั้น + เส้นบอกเวลาปัจจุบัน + เลขชั่วโมง
function timelineImage(t, data, date, now, width, height, opts, withHours) {
  const ctx = new DrawContext()
  ctx.size = new Size(width, height)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const first = at(date, data.periods[0].start)
  const last = at(date, data.periods[data.periods.length - 1].end)
  const pad = 2
  const barH = withHours ? height - 13 : height
  const x = d => pad + (d - first) / (last - first) * (width - pad * 2)

  const track = new Path()
  track.addRoundedRect(new Rect(0, 0, width, barH), 7, 7)
  ctx.addPath(track)
  ctx.setFillColor(col(t.card))
  ctx.fillPath()

  const sameDay = date.toDateString() === now.toDateString()
  ctx.setFont(Font.heavyRoundedSystemFont(barH > 24 ? 10 : 8))
  ctx.setTextAlignedCenter()
  for (const b of blocksFor(data, date, opts.hideActivities)) {
    const x0 = x(b.start) + 1, x1 = x(b.end) - 1
    const past = sameDay && b.end <= now
    const hex = gradeHex(t, b)
    const p = new Path()
    p.addRoundedRect(new Rect(x0, pad, x1 - x0, barH - pad * 2), 5, 5)
    ctx.addPath(p)
    ctx.setFillColor(b.type === 'class' ? fade(hex, past ? 0.4 : 1) : fade(t.sub, 0.28))
    ctx.fillPath()
    if (b.type === 'class' && x1 - x0 >= 20) {
      ctx.setTextColor(new Color('#FFFFFF', past ? 0.7 : 1))
      const fs = barH > 24 ? 10 : 8
      ctx.drawTextInRect(b.class, new Rect(x0, (barH - fs - 3) / 2, x1 - x0, fs + 4))
    }
  }

  if (withHours) {
    ctx.setFont(Font.semiboldRoundedSystemFont(8))
    ctx.setTextColor(col(t.sub))
    for (let h = first.getHours() + 1; h <= last.getHours(); h++) {
      const d = new Date(first)
      d.setHours(h, 0, 0, 0)
      ctx.drawTextInRect(String(h), new Rect(x(d) - 10, barH + 2, 20, 10))
    }
  }

  if (sameDay && now >= first && now <= last) {
    const nx = x(now)
    ctx.setFillColor(col(t.accent))
    ctx.fillRect(new Rect(nx - 1, 0, 2, barH))
    ctx.fillEllipse(new Rect(nx - 3.5, -1, 7, 7))
  }
  return ctx.getImage()
}

const FONTS = {
  heavy: s => Font.heavyRoundedSystemFont(s), bold: s => Font.boldRoundedSystemFont(s),
  semibold: s => Font.semiboldRoundedSystemFont(s), medium: s => Font.mediumRoundedSystemFont(s),
}

function txt(stack, s, size, color, weight = 'medium') {
  const t = stack.addText(s)
  t.font = FONTS[weight](size)
  t.textColor = col(color)
  t.lineLimit = 1
  t.minimumScaleFactor = 0.6
  return t
}

function pill(stack, s, t, solid, size = 10) {
  const p = stack.addStack()
  p.setPadding(2, 7, 2, 7)
  if (solid) {
    p.backgroundColor = solid
    p.cornerRadius = size
    txt(p, s, size, '#FFFFFF', 'bold')
  } else {
    glass(p, t, size)
    txt(p, s, size, t.text, 'bold')
  }
  return p
}

function symbol(stack, name, size, color) {
  const img = stack.addImage(SFSymbol.named(name).image)
  img.imageSize = new Size(size, size)
  img.tintColor = col(color)
  return img
}

function countdown(stack, target, size, color) {
  const d = stack.addDate(target)
  d.applyTimerStyle()
  d.font = Font.semiboldMonospacedSystemFont(size)
  d.textColor = col(color)
  d.lineLimit = 1
  return d
}

// สถานะสั้นๆ ที่ใช้ร่วมกันหลายเทมเพลต
function statusPill(stack, t, st, size = 10) {
  const b = st.current || st.next
  if (st.current) return pill(stack, b.type === 'class' ? '● กำลังสอน' : '● ตอนนี้', t, gradeColor(t, b), size)
  if (!b) return pill(stack, 'ไม่มีคาบสอน', t, null, size)
  return pill(stack, st.nextDay ? (st.today.length ? '✓ เลิกสอนแล้ว' : 'วันนี้ไม่มีสอน') : '○ คาบว่าง', t, null, size)
}

function nextWhen(st) {
  const b = st.next
  return st.nextDay ? `${DAY_FULL[trwinDay(st.nextDay.date)]} ${fmt(b.start)}` : fmt(b.start)
}

// ---------- เทมเพลต: คาบนี้ (now) ----------

function drawNowCard(stack, t, st, now, width, showNext = true) {
  const b = st.current || st.next
  if (!b) { txt(stack, 'ไม่มีคาบสอน', 13, t.sub, 'semibold'); return }
  const live = !!st.current
  const otherDay = !live && st.nextDay
  const head = stack.addStack()
  head.centerAlignContent()
  statusPill(head, t, st, 11)
  head.addSpacer()
  if (live) txt(head, periodLabel(b), 11, t.text, 'bold')
  else if (!otherDay) txt(head, `ถึง ${fmt(b.start)}`, 11, t.sub, 'semibold')

  stack.addSpacer(6)
  if (!live) txt(stack, `คาบถัดไป · ${nextWhen(st)}`, 10, t.sub, 'bold')
  txt(stack, title(b), live ? 32 : 28, live ? t.text : gradeColor(t, b), 'heavy')
  if (b.room) {
    const sub = stack.addStack()
    sub.centerAlignContent()
    symbol(sub, 'mappin.circle.fill', 12, t.accent)
    sub.addSpacer(4)
    txt(sub, `ห้อง ${b.room}`, 13, t.text, 'bold')
  }
  txt(stack, detail(b), 10, t.sub, 'medium')

  stack.addSpacer()
  if (live) {
    const row = stack.addStack()
    row.centerAlignContent()
    txt(row, 'เหลือ', 10, t.sub, 'semibold')
    row.addSpacer(4)
    countdown(row, b.end, 12, t.text)
    row.addSpacer()
    txt(row, `เลิก ${fmt(b.end)}`, 10, t.sub, 'semibold')
    stack.addSpacer(4)
    stack.addImage(progressBar(width, 5, (now - b.start) / (b.end - b.start), gradeColor(t, b), col(t.card)))
    if (showNext && st.next && !st.nextDay) {
      stack.addSpacer(5)
      txt(stack, `ต่อไป ${fmt(st.next.start)} · ${title(st.next)}${st.next.room ? ' · ' + st.next.room : ''}`, 10, t.sub, 'semibold')
    }
  } else if (!otherDay) {
    const row = stack.addStack()
    row.centerAlignContent()
    txt(row, 'เริ่มใน', 10, t.sub, 'semibold')
    row.addSpacer(4)
    countdown(row, b.start, 12, t.text)
  } else {
    const n = st.nextDay.blocks.filter(x => x.type === 'class').length
    txt(stack, `วัน${DAY_FULL[trwinDay(st.nextDay.date)]}มี ${n} คาบสอน`, 10, t.sub, 'semibold')
  }
}

function blockRow(stack, t, b, now, compact) {
  const past = b.end <= now
  const live = b.start <= now && now < b.end
  const row = stack.addStack()
  row.centerAlignContent()
  row.setPadding(compact ? 3 : 5, 6, compact ? 3 : 5, 8)
  row.cornerRadius = 10
  if (live) {
    glass(row, t, 10)
    row.borderWidth = 1.5
    row.borderColor = gradeColor(t, b)
  }

  const time = row.addStack()
  time.size = new Size(36, 0)
  txt(time, fmt(b.start), 11, live ? t.text : t.sub, live ? 'bold' : 'semibold')
  row.addSpacer(4)

  const bar = row.addStack()
  bar.size = new Size(4, compact ? 16 : 22)
  bar.cornerRadius = 2
  bar.backgroundColor = gradeColor(t, b)
  row.addSpacer(7)

  const name = row.addStack()
  name.layoutVertically()
  const line = name.addStack()
  line.centerAlignContent()
  const main = txt(line, title(b), compact ? 13 : 14, t.text, b.type === 'class' ? 'bold' : 'medium')
  if (live) {
    line.addSpacer(6)
    pill(line, b.type === 'class' ? 'กำลังสอน' : 'ตอนนี้', t, gradeColor(t, b), 8)
  }
  if (!compact) txt(name, `${periodLabel(b)} · ${detail(b)}`, 9, t.sub, 'medium')
  row.addSpacer()
  if (b.room) txt(row, b.room, 12, live ? t.text : t.sub, 'bold')
  if (past) main.textOpacity = 0.45
}

function drawNowWide(w, t, st, now, family) {
  const body = w.addStack()
  const left = glass(body.addStack(), t, 16)
  left.layoutVertically()
  left.setPadding(10, 10, 10, 10)
  left.size = new Size(150, 0)
  drawNowCard(left, t, st, now, 130, false)
  body.addSpacer(10)
  const right = body.addStack()
  right.layoutVertically()
  const shown = st.current || st.next
  const pool = shown ? (st.nextDay ? st.nextDay.blocks : st.today).filter(b => b.start > shown.start) : []
  const upcoming = pool.slice(0, family === 'medium' ? 4 : 9)
  const heading = !upcoming.length ? 'หลังจากนี้ไม่มีคาบ' : st.nextDay ? `วัน${DAY_FULL[trwinDay(st.nextDay.date)]}` : 'คาบถัดไป'
  txt(right, heading, 10, t.sub, 'bold')
  right.addSpacer(3)
  upcoming.forEach(b => blockRow(right, t, b, now, true))
  right.addSpacer()
}

// ---------- เทมเพลต: วันนี้ (today) ----------

function drawToday(w, t, st, now, maxRows) {
  // หลังเลิกคาบสุดท้ายแล้ว ให้แสดงวันเรียนถัดไปแทน
  const onToday = st.today.some(b => b.end > now)
  const day = onToday ? now : st.nextDay ? st.nextDay.date : now
  const blocks = onToday ? st.today : st.nextDay ? st.nextDay.blocks : []
  const head = w.addStack()
  head.centerAlignContent()
  txt(head, onToday ? `วัน${DAY_FULL[trwinDay(day)]}` : `${DAY_FULL[trwinDay(day)]} (ถัดไป)`, 15, t.text, 'heavy')
  head.addSpacer(6)
  pill(head, `${blocks.filter(b => b.type === 'class').length} คาบสอน`, t, null, 9)
  head.addSpacer()
  txt(head, `${day.getDate()}/${day.getMonth() + 1}`, 11, t.sub, 'semibold')
  w.addSpacer(6)

  if (!blocks.length) { txt(w, 'ไม่มีคาบในสัปดาห์นี้', 12, t.sub); return }
  // เลื่อนหน้าต่างให้เห็นคาบปัจจุบัน/คาบถัดไปเสมอ
  let first = 0
  if (onToday) {
    const focus = blocks.findIndex(b => b.end > now)
    first = Math.min(focus < 0 ? blocks.length : focus, Math.max(0, blocks.length - maxRows))
  }
  blocks.slice(first, first + maxRows).forEach(b => blockRow(w, t, b, now, maxRows <= 4))
  w.addSpacer()
}

// ---------- เทมเพลต: ทั้งสัปดาห์ (week) ----------

function drawWeek(w, t, data, now, opts, family) {
  const compact = family === 'medium'
  const days = [1, 2, 3, 4, 5, ...[6, 7].filter(d => data.days[d])]
  const periods = data.periods
  const head = w.addStack()
  head.centerAlignContent()
  txt(head, 'ตารางสอน', compact ? 13 : 15, t.text, 'heavy')
  head.addSpacer(6)
  txt(head, `ภาค ${data.term}`, 10, t.sub, 'semibold')
  head.addSpacer()
  txt(head, data.teacher.name, 10, t.sub, 'semibold')
  w.addSpacer(compact ? 4 : 8)

  const gap = compact ? 2 : 3
  const labelW = 22
  const cellW = Math.floor((widgetSize(family).width - 24 - labelW - gap * periods.length) / periods.length)
  const cellH = compact ? (days.length > 5 ? 13 : 16) : (days.length > 5 ? 30 : 36)
  const today = trwinDay(now)

  const hdr = w.addStack()
  hdr.addSpacer(labelW + gap)
  periods.forEach((p, i) => {
    const c = hdr.addStack()
    c.size = new Size(cellW, 11)
    c.centerAlignContent()
    const live = at(now, p.start) <= now && now < at(now, p.end)
    txt(c, String(p.label ?? p.no), 8, live ? t.accent : t.sub, 'heavy')
    if (i < periods.length - 1) hdr.addSpacer(gap)
  })
  w.addSpacer(gap)

  for (const d of days) {
    const slots = Object.fromEntries((data.days[d] || []).map(s => [s.period, s]))
    const row = w.addStack()
    row.centerAlignContent()
    const lab = row.addStack()
    lab.size = new Size(labelW, cellH)
    lab.centerAlignContent()
    txt(lab, DAY_SHORT[d], 10, d === today ? t.accent : t.sub, 'heavy')
    row.addSpacer(gap)
    periods.forEach((p, i) => {
      const s = slots[p.no]
      const cell = row.addStack()
      cell.size = new Size(cellW, cellH)
      cell.cornerRadius = compact ? 4 : 8
      cell.centerAlignContent()
      if (s && s.type === 'class') {
        cell.backgroundColor = gradeColor(t, s)
        txt(cell, s.class, compact ? 8 : 10, '#FFFFFF', 'heavy')
      } else {
        cell.backgroundColor = col(t.card)
        if (s && !opts.hideActivities) txt(cell, '•', compact ? 8 : 11, t.sub, 'heavy')
      }
      if (d === today && at(now, p.start) <= now && now < at(now, p.end)) {
        cell.borderWidth = 2
        cell.borderColor = col(t.accent)
      }
      if (i < periods.length - 1) row.addSpacer(gap)
    })
    w.addSpacer(gap)
  }
  w.addSpacer()
}

// ---------- เทมเพลต: นาฬิกาวงแหวน (ring) ----------

// สัดส่วนวงแหวน: กำลังสอน = เวลาที่ผ่านไปของคาบ, คาบว่าง = เวลาที่ผ่านไปของช่วงว่าง
function ringFraction(st, now) {
  if (st.current) return (now - st.current.start) / (st.current.end - st.current.start)
  if (st.next && !st.nextDay) {
    const from = st.prevEnd || new Date(st.next.start.getTime() - 50 * 60000)
    return (now - from) / (st.next.start - from)
  }
  return 1
}

function ringColor(t, st) {
  return st.current ? gradeColor(t, st.current) : st.next && !st.nextDay ? col(t.accent) : fade(t.sub, 0.5)
}

function drawRingSmall(w, t, st, now) {
  const b = st.current || st.next
  w.addSpacer()
  const center = (s, size, color, weight) => { const x = txt(w, s, size, color, weight); x.centerAlignText(); return x }
  if (!b) { center('ไม่มีคาบสอน', 13, t.sub, 'bold'); w.addSpacer(); return }
  if (st.current) center(`กำลังสอน · ${periodLabel(b)}`, 9, t.sub, 'bold')
  else center(st.nextDay ? `เลิกสอนแล้ว · ${DAY_SHORT[trwinDay(st.nextDay.date)]} ${fmt(b.start)}` : `คาบว่าง · ถัดไป ${fmt(b.start)}`, 9, t.sub, 'bold')
  center(title(b), 24, st.current ? t.text : gradeColor(t, b), 'heavy')
  if (b.room) center(`ห้อง ${b.room}`, 11, t.text, 'bold')
  if (!st.nextDay) {
    const row = w.addStack()
    row.addSpacer()
    txt(row, st.current ? 'เหลือ ' : 'อีก ', 10, t.sub, 'semibold')
    countdown(row, st.current ? b.end : b.start, 11, t.text)
    row.addSpacer()
  }
  w.addSpacer()
}

function ringOverlay(st, now, size) {
  return (ctx, t) => {
    const r = Math.min(size.width, size.height) / 2 - 11
    drawRing(ctx, size.width / 2, size.height / 2, r, 9, ringFraction(st, now), ringColor(t, st), col(t.card))
  }
}

// วงแหวนแบบภาพแยก พร้อมตัวเลขนาทีตรงกลาง (ใช้ในวิดเจ็ตกลาง/ใหญ่)
function ringImage(t, st, now, size) {
  const ctx = new DrawContext()
  ctx.size = new Size(size, size)
  ctx.opaque = false
  ctx.respectScreenScale = true
  drawRing(ctx, size / 2, size / 2, size / 2 - 7, 10, ringFraction(st, now), ringColor(t, st), col(t.card))
  const b = st.current || st.next
  ctx.setTextAlignedCenter()
  const mins = !b || st.nextDay ? '✓' : String(minutesLeft(st.current ? b.end : b.start, now))
  ctx.setFont(Font.heavyRoundedSystemFont(size * 0.3))
  ctx.setTextColor(col(t.text))
  ctx.drawTextInRect(mins, new Rect(0, size * 0.27, size, size * 0.36))
  ctx.setFont(Font.semiboldRoundedSystemFont(size * 0.1))
  ctx.setTextColor(col(t.sub))
  ctx.drawTextInRect(!b || st.nextDay ? 'เลิกสอน' : st.current ? 'นาทีที่เหลือ' : 'นาทีถึงคาบถัดไป', new Rect(0, size * 0.62, size, size * 0.14))
  return ctx.getImage()
}

function drawRingWide(w, t, st, now, family) {
  const b = st.current || st.next
  const body = w.addStack()
  body.centerAlignContent()
  body.addImage(ringImage(t, st, now, family === 'medium' ? 116 : 140))
  body.addSpacer(14)
  const info = body.addStack()
  info.layoutVertically()
  statusPill(info, t, st, 10)
  info.addSpacer(6)
  if (!b) { txt(info, 'ไม่มีคาบสอน', 14, t.sub, 'bold'); return }
  if (!st.current) txt(info, `คาบถัดไป · ${nextWhen(st)}`, 10, t.sub, 'bold')
  txt(info, title(b), 28, st.current ? t.text : gradeColor(t, b), 'heavy')
  if (b.room) txt(info, `📍 ห้อง ${b.room}`, 13, t.text, 'bold')
  txt(info, `${periodLabel(b)} · ${fmt(b.start)}–${fmt(b.end)}`, 10, t.sub, 'semibold')
  txt(info, detail(b), 10, t.sub, 'medium')
  if (st.current && st.next && !st.nextDay) {
    info.addSpacer(5)
    txt(info, `ต่อไป ${fmt(st.next.start)} · ${title(st.next)}${st.next.room ? ' · ' + st.next.room : ''}`, 10, t.sub, 'semibold')
  }
  if (family !== 'medium') {
    w.addSpacer(14)
    const rest = (st.nextDay ? st.nextDay.blocks : st.today).filter(x => x.start > b.start).slice(0, 5)
    txt(w, rest.length ? 'คาบถัดไป' : 'หลังจากนี้ไม่มีคาบ', 10, t.sub, 'bold')
    w.addSpacer(4)
    rest.forEach(x => blockRow(w, t, x, now, false))
  }
  w.addSpacer()
}

// ---------- เทมเพลต: ไทม์ไลน์ (timeline) ----------

function drawTimeline(w, t, data, st, now, opts, family) {
  const size = widgetSize(family)
  const inner = size.width - 24
  const b = st.current || st.next
  const showDay = st.today.some(x => x.end > now) || !st.nextDay ? now : st.nextDay.date

  const head = w.addStack()
  head.centerAlignContent()
  if (family !== 'small') {
    txt(head, `วัน${DAY_FULL[trwinDay(showDay)]}`, 15, t.text, 'heavy')
    head.addSpacer(6)
  }
  statusPill(head, t, st, family === 'small' ? 9 : 10)
  head.addSpacer()
  if (family !== 'small') txt(head, `${data.periods[0].start}–${data.periods[data.periods.length - 1].end}`, 10, t.sub, 'semibold')
  w.addSpacer(family === 'small' ? 6 : 8)

  if (b) {
    const row = w.addStack()
    row.centerAlignContent()
    txt(row, title(b), family === 'small' ? 22 : 26, st.current ? t.text : gradeColor(t, b), 'heavy')
    row.addSpacer(8)
    if (family !== 'small') {
      const col2 = row.addStack()
      col2.layoutVertically()
      if (b.room) txt(col2, `📍 ห้อง ${b.room}`, 12, t.text, 'bold')
      txt(col2, st.current ? `${periodLabel(b)} · ถึง ${fmt(b.end)}` : `คาบถัดไป · ${nextWhen(st)}`, 10, t.sub, 'semibold')
    }
    row.addSpacer()
    if (!st.nextDay) {
      const tm = row.addStack()
      tm.layoutVertically()
      txt(tm, st.current ? 'เหลือ' : 'เริ่มใน', 9, t.sub, 'semibold')
      countdown(tm, st.current ? b.end : b.start, family === 'small' ? 11 : 14, t.text)
    }
    if (family === 'small') {
      txt(w, b.room ? `ห้อง ${b.room} · ${st.current ? 'ถึง ' + fmt(b.end) : nextWhen(st)}` : detail(b), 10, t.sub, 'semibold')
    }
  }
  w.addSpacer()
  w.addImage(timelineImage(t, data, showDay, now, family === 'small' ? size.width - 28 : inner, family === 'small' ? 34 : 44, opts, true))

  if (family === 'large') {
    w.addSpacer(12)
    txt(w, 'ทั้งสัปดาห์', 11, t.sub, 'bold')
    w.addSpacer(4)
    const monday = new Date(now)
    monday.setDate(now.getDate() - (trwinDay(now) - 1))
    for (let d = 1; d <= 5; d++) {
      const date = new Date(monday)
      date.setDate(monday.getDate() + d - 1)
      const row = w.addStack()
      row.centerAlignContent()
      const lab = row.addStack()
      lab.size = new Size(26, 0)
      txt(lab, DAY_SHORT[d], 10, d === trwinDay(now) ? t.accent : t.sub, 'heavy')
      row.addImage(timelineImage(t, data, date, now, inner - 26, 22, opts, false))
      w.addSpacer(5)
    }
  }
}

// ---------- เทมเพลต: สรุปสัปดาห์ (summary) ----------

function bigStat(stack, t, s, width) {
  txt(stack, 'สอนแล้วสัปดาห์นี้', 10, t.sub, 'bold')
  const row = stack.addStack()
  row.bottomAlignContent()
  txt(row, String(s.done), 34, t.text, 'heavy')
  txt(row, ` / ${s.total} คาบ`, 13, t.sub, 'bold')
  stack.addSpacer(4)
  stack.addImage(progressBar(width, 7, s.total ? s.done / s.total : 0, col(t.accent), col(t.card)))
  stack.addSpacer(5)
  txt(stack, s.todayTotal ? `วันนี้เหลือ ${s.todayLeft} จาก ${s.todayTotal} คาบ` : 'วันนี้ไม่มีคาบสอน', 10, t.sub, 'semibold')
}

function gradeBars(stack, t, s, width, max) {
  const grades = Object.keys(s.grades).sort()
  grades.slice(0, max).forEach(g => {
    const v = s.grades[g]
    const row = stack.addStack()
    row.centerAlignContent()
    const lab = row.addStack()
    lab.size = new Size(30, 0)
    txt(lab, g, 11, t.text, 'heavy')
    const hex = t.grades[(parseInt(g.slice(2), 10) - 1 || 0) % t.grades.length]
    row.addImage(progressBar(width - 74, 8, v.total ? v.done / v.total : 0, col(hex), fade(hex, 0.22)))
    row.addSpacer()
    txt(row, `${v.done}/${v.total}`, 10, t.sub, 'bold')
    stack.addSpacer(5)
  })
}

function drawSummary(w, t, data, st, now, family) {
  const s = weekStats(data, now)
  const size = widgetSize(family)
  if (family === 'small') {
    bigStat(w, t, s, size.width - 28)
    w.addSpacer()
    if (st.next) txt(w, `ถัดไป ${nextWhen(st)} · ${title(st.next)}`, 10, t.text, 'bold')
    return
  }
  const top = w.addStack()
  const left = glass(top.addStack(), t, 16)
  left.layoutVertically()
  left.setPadding(10, 12, 10, 12)
  left.size = new Size(150, family === 'medium' ? 130 : 0)
  bigStat(left, t, s, 126)
  top.addSpacer(12)
  const right = top.addStack()
  right.layoutVertically()
  txt(right, 'แยกตามระดับชั้น', 10, t.sub, 'bold')
  right.addSpacer(6)
  gradeBars(right, t, s, size.width - 24 - 162, family === 'medium' ? 4 : 6)
  right.addSpacer()

  if (family !== 'medium') {
    w.addSpacer(12)
    txt(w, 'รายวิชาที่สอน', 10, t.sub, 'bold')
    w.addSpacer(4)
    Object.values(s.courses).sort((a, b) => b.count - a.count).slice(0, 5).forEach(c => {
      const row = glass(w.addStack(), t, 10)
      row.centerAlignContent()
      row.setPadding(5, 8, 5, 8)
      txt(row, c.code, 12, t.text, 'heavy')
      row.addSpacer(6)
      txt(row, c.name || [...c.rooms].map(r => 'ม.' + r).join(' '), 10, t.sub, 'medium')
      row.addSpacer()
      txt(row, `${c.count} คาบ/สัปดาห์`, 10, t.text, 'bold')
      w.addSpacer(4)
    })
    w.addSpacer()
    if (st.next) {
      const row = w.addStack()
      row.centerAlignContent()
      statusPill(row, t, st, 9)
      row.addSpacer(6)
      txt(row, st.current ? `${title(st.current)} · ห้อง ${st.current.room || '-'}` : `ถัดไป ${nextWhen(st)} · ${title(st.next)}`, 11, t.text, 'bold')
    }
  }
}

// ---------- หน้าจอล็อก ----------

function drawAccessory(w, family, st) {
  const b = st.current || st.next
  const nextLabel = () => `ถัดไป ${st.nextDay ? DAY_SHORT[trwinDay(st.nextDay.date)] + ' ' : ''}${fmt(b.start)}`
  if (family === 'accessoryInline') {
    w.addText(!b ? 'ไม่มีคาบสอน' : st.current
      ? `● สอน ${title(b)}${b.room ? ' · ' + b.room : ''} ถึง ${fmt(b.end)}`
      : `${st.nextDay ? '' : 'ว่าง · '}${nextLabel()} ${title(b)}`)
    return
  }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true
    const top = w.addText(b ? (st.current ? `คาบ ${b.fromLabel}` : fmt(b.start)) : '–')
    top.font = Font.semiboldRoundedSystemFont(10)
    top.centerAlignText()
    const mid = w.addText(b ? (b.type === 'class' ? b.class : '•') : '')
    mid.font = Font.heavyRoundedSystemFont(17)
    mid.minimumScaleFactor = 0.5
    mid.centerAlignText()
    return
  }
  // accessoryRectangular
  const line = (s, font) => { const x = w.addText(s); x.font = font; x.lineLimit = 1; x.minimumScaleFactor = 0.6 }
  if (!b) { line('ไม่มีคาบสอน', Font.boldRoundedSystemFont(14)); return }
  line(st.current ? `● กำลังสอน · ${periodLabel(b)} · ถึง ${fmt(b.end)}`
    : `${st.nextDay ? 'เลิกสอนแล้ว' : 'คาบว่าง'} · ${nextLabel()}`, Font.semiboldRoundedSystemFont(11))
  line(`${title(b)}${b.room ? '  📍' + b.room : ''}`, Font.heavyRoundedSystemFont(17))
  line(st.current && st.next && !st.nextDay ? `ต่อไป ${fmt(st.next.start)} ${title(st.next)}` : detail(b), Font.mediumRoundedSystemFont(11))
}

// ---------- ประกอบวิดเจ็ต ----------

function buildWidget(data, family, opts, now) {
  const w = new ListWidget()
  // แตะวิดเจ็ตแล้วเปิดเมนูของสคริปต์นี้เลย (ไม่ต้องตั้ง When Interacting)
  w.url = URLScheme.forRunningScript()
  const st = status(data, now, opts.hideActivities)
  const nextChange = st.today.flatMap(b => [b.start, b.end]).filter(d => d > now).sort((a, b) => a - b)[0]
  // วงแหวน/ไทม์ไลน์/สรุป เป็นภาพนิ่ง จึงขอรีเฟรชถี่ขึ้นระหว่างวัน
  const soon = new Date(now.getTime() + 5 * 60000)
  w.refreshAfterDate = ['ring', 'timeline', 'summary'].includes(opts.view) && nextChange ? new Date(Math.min(nextChange, soon))
    : nextChange || new Date(now.getTime() + 60 * 60000)

  if (family.startsWith('accessory')) { drawAccessory(w, family, st); return w }

  const size = widgetSize(family)
  const saved = Object.assign({ small: 'now', medium: 'today', large: 'week' }, opts.views)
  let view = opts.view !== 'auto' ? opts.view : saved[family === 'extraLarge' ? 'large' : family] || 'now'
  if (family === 'small' && (view === 'today' || view === 'week')) view = 'now'
  const theme = resolveTheme(opts.theme)
  const t = applyBackground(w, theme, opts, size, view === 'ring' && family === 'small' ? ringOverlay(st, now, size) : null)

  w.setPadding(14, 12, 12, 12)
  if (view === 'ring') {
    if (family === 'small') { w.setPadding(20, 22, 20, 22); drawRingSmall(w, t, st, now) } else drawRingWide(w, t, st, now, family)
  } else if (view === 'timeline') {
    drawTimeline(w, t, data, st, now, opts, family)
  } else if (view === 'summary') {
    drawSummary(w, t, data, st, now, family)
  } else if (view === 'week') {
    w.setPadding(12, 12, 10, 12)
    drawWeek(w, t, data, now, opts, family)
  } else if (view === 'today') {
    w.setPadding(12, 12, 10, 12)
    drawToday(w, t, st, now, family === 'medium' ? 4 : 9)
  } else if (family === 'small') {
    w.setPadding(14, 14, 12, 14)
    drawNowCard(w, t, st, now, size.width - 28)
  } else {
    drawNowWide(w, t, st, now, family)
  }
  return w
}

// ---------- เมนูในแอป ----------

async function choose(titleText, labels) {
  const a = new Alert()
  a.title = titleText
  labels.forEach(l => a.addAction(l))
  a.addCancelAction('ยกเลิก')
  return a.presentSheet()
}

const FAMILIES = [['small', 'เล็ก'], ['medium', 'กลาง'], ['large', 'ใหญ่']]
const SMALL_VIEWS = ['now', 'ring', 'timeline', 'summary']

async function preview(data, settings, family, view) {
  const w = buildWidget(data, family, parseOptions(view || '', settings), new Date())
  await { small: () => w.presentSmall(), medium: () => w.presentMedium(), large: () => w.presentLarge() }[family]()
}

async function menu(data, settings) {
  const themeName = THEME_NAMES[settings.theme] || settings.theme
  const a = new Alert()
  a.title = `ตารางสอน ${data.teacher.name}`
  a.message = `เวอร์ชัน ${VERSION} · ภาค ${data.term}\nสี: ${themeName}${settings.photo ? ' + รูปพื้นหลัง' : ''}\n` +
    FAMILIES.map(([f, label]) => `${label}: ${VIEW_NAMES[settings.views[f]]}`).join(' · ') +
    '\n\nเลือกแล้ววิดเจ็ตจะเปลี่ยนตามภายในไม่กี่นาที'
  const actions = [
    ['🎨 เปลี่ยนสี', async () => {
      const names = Object.keys(THEMES)
      const labels = names.map(n => `${n === settings.theme ? '✓ ' : ''}${THEME_NAMES[n] || n}`)
      const i = await choose('เลือกสี', [...labels, THEME_NAMES.auto, '✏️ ใส่รหัสสีเอง…'])
      if (i < 0) return
      if (i <= names.length) {
        settings.theme = i < names.length ? names[i] : 'auto'
        saveSettings(settings)
        await preview(data, settings, 'small')
        return
      }
      const p = new Alert()
      p.title = 'ใส่รหัสสี'
      p.message = 'เช่น #FF6699 (สีเข้ม) หรือ #FF6699 light (สีสว่าง)'
      p.addTextField('#FF6699', settings.theme.startsWith('#') ? settings.theme.replace('/light', ' light') : '')
      p.addAction('ใช้สีนี้')
      p.addCancelAction('ยกเลิก')
      if (await p.present() < 0) return
      const opts = parseOptions(p.textFieldValue(0), settings)
      if (opts.theme.startsWith('#')) {
        settings.theme = opts.theme
        saveSettings(settings)
        await preview(data, settings, 'small')
      }
    }],
    ['🧩 เปลี่ยนแบบวิดเจ็ต', async () => {
      const f = await choose('วิดเจ็ตขนาดไหน', FAMILIES.map(([fam, label]) => `${label}  (ตอนนี้: ${VIEW_NAMES[settings.views[fam]]})`))
      if (f < 0) return
      const family = FAMILIES[f][0]
      const views = family === 'small' ? SMALL_VIEWS : Object.keys(VIEW_NAMES)
      const v = await choose(`แบบของวิดเจ็ต${FAMILIES[f][1]}`, views.map(k => `${k === settings.views[family] ? '✓ ' : ''}${VIEW_NAMES[k]}`))
      if (v < 0) return
      settings.views[family] = views[v]
      saveSettings(settings)
      await preview(data, settings, family)
    }],
    settings.photo
      ? ['🖼 เอารูปพื้นหลังออก', async () => {
        settings.photo = false
        saveSettings(settings)
        if (fm.fileExists(PHOTO_PATH)) fm.remove(PHOTO_PATH)
      }]
      : ['🖼 ใส่รูปพื้นหลัง', async () => {
        try {
          // ย่อรูปก่อนเก็บ วิดเจ็ตมีหน่วยความจำจำกัด รูปกล้องเต็มขนาดอาจทำให้วิดเจ็ตโหลดไม่ขึ้น
          const img = await Photos.fromLibrary()
          const scale = Math.min(1, 900 / Math.max(img.size.width, img.size.height))
          const ctx = new DrawContext()
          ctx.size = new Size(Math.round(img.size.width * scale), Math.round(img.size.height * scale))
          ctx.respectScreenScale = false
          ctx.drawImageInRect(img, new Rect(0, 0, ctx.size.width, ctx.size.height))
          fm.writeImage(PHOTO_PATH, ctx.getImage())
          settings.photo = true
          saveSettings(settings)
          await preview(data, settings, 'medium')
        } catch (e) { /* ผู้ใช้กดยกเลิก */ }
      }],
    ['👀 ดูตัวอย่าง', async () => {
      const f = await choose('ดูขนาดไหน', FAMILIES.map(([, label]) => label))
      if (f >= 0) await preview(data, settings, FAMILIES[f][0])
    }],
  ]
  actions.forEach(([label]) => a.addAction(label))
  a.addCancelAction('ปิด')
  const i = await a.presentSheet()
  if (i < 0) return
  await actions[i][1]()
  await menu(data, settings)
}

// ---------- เริ่มทำงาน ----------

const data = await loadData()
const settings = await loadSettings()
if (config.runsInWidget) {
  Script.setWidget(buildWidget(data, config.widgetFamily || 'small', parseOptions(args.widgetParameter, settings), new Date()))
} else {
  await menu(data, settings)
}
Script.complete()
