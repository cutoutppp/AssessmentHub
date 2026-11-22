"""แปลงตารางสอนจากไฟล์สำรอง TRWin (.zip ที่มี teach.dbf / period.dbf) เป็นวิดเจ็ต Scriptable

ตัวอย่าง:
    python trwin_to_widget.py --zip BAK_TR_607_24102569.zip --list
    python trwin_to_widget.py --zip BAK_TR_607_24102569.zip --teacher 0101

ผลลัพธ์อยู่ในโฟลเดอร์ out/ (ถูก .gitignore กันไว้ เพราะมีชื่อครูและตารางสอนจริง)
    out/timetable.json      ข้อมูลตารางสอนอย่างเดียว
    out/ตารางสอน.scriptable  ส่งเข้า iPhone แล้วแตะเปิดด้วย Scriptable (ติดตั้งในแตะเดียว)
    out/ตารางสอน.js         สคริปต์แบบไฟล์ธรรมดา (วางใน iCloud Drive/Scriptable)
    --all                   สร้าง out/ครูทุกคน/<รหัส>_<ชื่อ>.scriptable ให้ครูทุกคน
"""
import argparse
import json
import re
import struct
import sys
import zipfile
from datetime import date
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')

HERE = Path(__file__).resolve().parent
CATALOG = HERE.parent.parent / 'CurriculumMD' / 'semester_catalog.json'
TEMPLATE = HERE / 'widget.js'
DATA_MARKER = '/*__TIMETABLE_DATA__*/null'
DAY_NAMES = {1: 'จันทร์', 2: 'อังคาร', 3: 'พุธ', 4: 'พฤหัสบดี', 5: 'ศุกร์', 6: 'เสาร์', 7: 'อาทิตย์'}


def read_dbf(raw):
    """อ่าน dBASE/FoxPro แบบง่าย คืนค่า list ของ dict (ค่าเป็น bytes ดิบ)"""
    count, header_len, rec_len = struct.unpack('<IHH', raw[4:12])
    fields, off = [], 32
    while raw[off] != 0x0D:
        name = raw[off:off + 11].split(b'\0')[0].decode('ascii')
        fields.append((name, raw[off + 16]))
        off += 32
    rows, pos = [], header_len
    for _ in range(count):
        rec = raw[pos:pos + rec_len]
        pos += rec_len
        if rec[:1] == b'*':  # ระเบียนที่ถูกลบ
            continue
        row, q = {}, 1
        for name, length in fields:
            row[name] = rec[q:q + length]
            q += length
        rows.append(row)
    return rows


def text(b):
    return b.decode('cp874', 'replace').replace('\x00', '').strip()


def parse_cell(b):
    """ช่องตาราง 41 ไบต์: วิชา(9) ห้องเรียน(9) ห้อง(9) ชนิด(1) ชื่อครู(…)
    ชนิด 7 = คาบสอน, 1 = กิจกรรม (โฮมรูม ประชุม ชุมนุม ฯลฯ)"""
    if not b.strip(b' \x00'):
        return None
    code, cls, room, kind = text(b[0:9]), text(b[9:18]), text(b[18:27]), b[27:28]
    if kind == b'7':
        return {'type': 'class', 'code': code, 'class': cls, 'room': room}
    # กิจกรรมเขียนข้อความยาวข้ามช่อง เช่น "ค.คุณธรรม/ประชุม   ตามกำหนด" จึงอ่านรวม 27 ไบต์
    return {'type': 'activity', 'title': ' '.join(text(b[0:27]).split())}


def load_catalog():
    if not CATALOG.exists():
        return {}
    data = json.loads(CATALOG.read_text(encoding='utf-8'))
    return {k: v.get('name', '') for k, v in data.get('by_course_code', {}).items()}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--zip', required=True, help='ไฟล์สำรอง TRWin (.zip)')
    ap.add_argument('--teacher', help='รหัสครู (NO_TEACH เช่น 0101) หรือชื่อจริง')
    ap.add_argument('--all', action='store_true', help='สร้างไฟล์ .scriptable ให้ครูทุกคน')
    ap.add_argument('--list', action='store_true', help='แสดงรายชื่อครูและรหัส')
    ap.add_argument('--term', default='2/2569', help='ภาคเรียนที่แสดงบนวิดเจ็ต')
    ap.add_argument('--out', default=str(HERE / 'out'))
    args = ap.parse_args()

    z = zipfile.ZipFile(args.zip)
    names = {Path(n).name.lower(): n for n in z.namelist()}
    teachers = read_dbf(z.read(names['teach.dbf']))
    # option.dbf คือค่าที่ TRWin ใช้พิมพ์ตารางสอนจริง (เวลาคาบ + ชื่อคาบ เช่น 0–8)
    # period.dbf เป็นค่าตั้งต้นเก่า ใช้เมื่อไม่มี option.dbf เท่านั้น
    period_row = read_dbf(z.read(names['option.dbf' if 'option.dbf' in names else 'period.dbf']))[0]

    if args.list or not (args.teacher or args.all):
        for t in teachers:
            print(text(t['NO_TEACH']), text(t['NAME']), text(t['SURNAME']))
        return

    periods = []
    for i in range(1, 15):
        span = text(period_row.get(f'P{i}', b''))
        if '-' not in span or not span.replace('.', '').replace('-', '').strip():
            continue
        start, end = (s.strip().replace('.', ':') for s in span.split('-'))
        label = text(period_row.get(f'PRIVP{i}', b'')) or str(i)
        periods.append({'no': i, 'label': label, 'start': start, 'end': end})

    course_names = load_catalog()
    template = TEMPLATE.read_text(encoding='utf-8')
    out = Path(args.out)

    if args.all:
        # ไฟล์ .scriptable รายคน สำหรับส่งให้ครูทาง LINE (แตะไฟล์ > เปิดด้วย Scriptable)
        folder = out / 'ครูทุกคน'
        folder.mkdir(parents=True, exist_ok=True)
        made = 0
        for t in teachers:
            data = build_data(t, periods, course_names, args.term)
            # ข้ามระเบียนตารางเปล่าที่ TRWin สร้างไว้ (ชื่อ "ตาราง… ว่าง")
            if not data['days'] or text(t['NAME']).startswith('ตาราง'):
                continue
            safe = re.sub(r'[\\/:*?"<>|\s]+', '_', f"{data['teacher']['code']}_{text(t['NAME'])}_{text(t['SURNAME'])}")
            (folder / f'{safe}.scriptable').write_text(scriptable_file(template, data), encoding='utf-8')
            made += 1
        print(f'สร้าง {made} ไฟล์ใน {folder}')
        return

    key = args.teacher.strip()
    match = [t for t in teachers if key in (text(t['NO_TEACH']), text(t['NAME']))]
    if len(match) != 1:
        sys.exit(f'หาครู "{key}" ไม่พบหรือพบมากกว่า 1 คน ({len(match)}) — ใช้ --list ดูรหัส')
    data = build_data(match[0], periods, course_names, args.term)

    out.mkdir(parents=True, exist_ok=True)
    (out / 'timetable.json').write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'ตารางสอน.js').write_text(embed(template, data), encoding='utf-8')
    (out / 'ตารางสอน.scriptable').write_text(scriptable_file(template, data), encoding='utf-8')

    days = data['days']
    taught = sum(1 for s in days.values() for c in s if c['type'] == 'class')
    print(f"{data['teacher']['name']}: {taught} คาบสอน/สัปดาห์, {len(periods)} คาบต่อวัน")
    labels = {p['no']: p['label'] for p in periods}
    for d, slots in days.items():
        print(f"  {DAY_NAMES[int(d)]}:", ', '.join(
            f"คาบ{labels[c['period']]}:{c.get('code') or c['title']}{' ' + c['class'] if c.get('class') else ''}" for c in slots))
    print(f'เขียนแล้ว: {out / "ตารางสอน.scriptable"} และ {out / "ตารางสอน.js"}')


def build_data(t, periods, course_names, term):
    days = {}
    for d in range(1, 8):
        slots = []
        for p in periods:
            cell = parse_cell(t.get(f'T{d}{p["no"]:02d}', b''))
            if not cell:
                continue
            cell['period'] = p['no']
            if cell['type'] == 'class':
                cell['name'] = course_names.get(cell['code'], '')
            slots.append(cell)
        if slots:
            days[str(d)] = slots
    return {
        'teacher': {'code': text(t['NO_TEACH']), 'name': f"{text(t['PRESEX'])}{text(t['NAME'])} {text(t['SURNAME'])}".strip()},
        'term': term,
        'periods': periods,
        'days': days,
        'generated': date.today().isoformat(),
    }


def embed(template, data):
    return template.replace(DATA_MARKER, json.dumps(data, ensure_ascii=False, indent=1))


def scriptable_file(template, data):
    """รูปแบบไฟล์ส่งออกของ Scriptable — เปิดไฟล์บน iPhone แล้วแอปจะเพิ่มสคริปต์ให้เอง"""
    return json.dumps({
        'always_run_in_app': False,
        'icon': {'color': 'deep-purple', 'glyph': 'calendar-alt'},
        'name': 'ตารางสอน',
        'script': embed(template, data),
        'share_sheet_inputs': [],
    }, ensure_ascii=False)


if __name__ == '__main__':
    main()
