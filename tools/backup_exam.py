"""
สำรองข้อมูลระบบจัดสอบ (อ่านอย่างเดียว — ไม่เขียนอะไรลงฐานข้อมูล)

    python tools/backup_exam.py              # ภาค 692 จากระบบจริง
    python tools/backup_exam.py 701          # ภาคอื่น
    python tools/backup_exam.py 692 --emulator   # จาก Firebase Emulator ในเครื่อง (ทดสอบ)

ได้โฟลเดอร์ backup_exam/{ภาค}_{วันเวลา}/
    session.json  packets.json  bundles.json  events.json   ข้อมูลดิบทั้งหมด
    center_offline.json    เปิดจอกองกลางแบบออฟไลน์: center.html?data=<ไฟล์นี้>
    ซองทั้งหมด.csv          รายการซองสำหรับพิมพ์ชุดกระดาษสำรอง (เปิดด้วย Excel)

ข้อมูลนี้อ่านได้สาธารณะตามกฎ Firestore อยู่แล้ว จึงไม่ต้องใช้รหัส/คีย์ใด ๆ
ไฟล์ที่ได้มีชื่อครูและห้องเรียน → เก็บใน Drive โรงเรียน ห้ามขึ้น GitHub (backup_exam/ ถูก .gitignore กันไว้)
"""
import csv
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

sys.stdout.reconfigure(encoding='utf-8')

LIVE = 'https://firestore.googleapis.com/v1/projects/tradesimschool/databases/(default)/documents'
EMU = 'http://127.0.0.1:8080/v1/projects/demo-ptnk-exam/databases/(default)/documents'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def val(v):
    """แปลงค่ารูปแบบ Firestore REST → ค่า Python"""
    if 'stringValue' in v: return v['stringValue']
    if 'integerValue' in v: return int(v['integerValue'])
    if 'doubleValue' in v: return float(v['doubleValue'])
    if 'booleanValue' in v: return v['booleanValue']
    if 'timestampValue' in v: return v['timestampValue']
    if 'nullValue' in v: return None
    if 'arrayValue' in v: return [val(x) for x in v['arrayValue'].get('values', [])]
    if 'mapValue' in v: return {k: val(x) for k, x in v['mapValue'].get('fields', {}).items()}
    if 'referenceValue' in v: return v['referenceValue']
    if 'geoPointValue' in v: return v['geoPointValue']
    return v


def doc(d):
    out = {k: val(x) for k, x in d.get('fields', {}).items()}
    out['id'] = d['name'].rsplit('/', 1)[-1]
    out['_updated'] = d.get('updateTime')
    return out


def get(url, headers):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r:
                return json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            if attempt == 3 or e.code < 500: raise
        except urllib.error.URLError:
            if attempt == 3: raise
        time.sleep(2 * (attempt + 1))


def list_all(base, path, headers):
    rows, token = [], ''
    while True:
        q = {'pageSize': 300}
        if token: q['pageToken'] = token
        r = get(f'{base}/{path}?{urllib.parse.urlencode(q)}', headers) or {}
        rows += [doc(d) for d in r.get('documents', [])]
        token = r.get('nextPageToken')
        if not token: return rows


def teacher_names():
    """รหัสครู → ชื่อ จาก assessment-plan/data/teacher_directory.js (ถ้าอ่านไม่ได้ ใช้รหัสแทน)"""
    try:
        t = open(os.path.join(ROOT, 'assessment-plan', 'data', 'teacher_directory.js'), encoding='utf-8').read()
        m, _ = json.JSONDecoder().raw_decode(t, t.index('{', t.index('TEACHER_CODE_MAP')))
        return {k: v.get('name', k) for k, v in m.items()}
    except Exception:
        return {}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    term = args[0] if args else '692'
    emu = '--emulator' in sys.argv
    base = EMU if emu else LIVE
    headers = {'Authorization': 'Bearer owner'} if emu else {}   # emulator: อ่านข้ามกฎได้ (ข้อมูลทดสอบเท่านั้น)

    print(f'สำรองภาค {term} จาก {"emulator" if emu else "ระบบจริง tradesimschool"} …')
    s = get(f'{base}/exam_sessions/{term}', headers)
    session = doc(s) if s else {}
    data = {name: list_all(base, f'exam_sessions/{term}/{name}', headers) for name in ('packets', 'bundles', 'events')}
    if not session and not any(data.values()):
        print(f'❌ ไม่พบข้อมูลภาค {term} — ตรวจรหัสภาค'); sys.exit(1)

    out = os.path.join(ROOT, 'backup_exam', f'{term}_{datetime.now():%Y%m%d-%H%M}' + ('_emulator' if emu else ''))
    os.makedirs(out, exist_ok=True)
    dump = lambda name, obj: json.dump(obj, open(os.path.join(out, name), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    dump('session.json', session)
    for name, rows in data.items(): dump(f'{name}.json', rows)

    packets = sorted(data['packets'], key=lambda p: (p.get('date', ''), p.get('start', ''), str(p.get('room', ''))))
    dates = session.get('dates') or sorted({p.get('date') for p in packets if p.get('date')})
    dump('center_offline.json', {'term': term, 'backed_up_at': datetime.now().isoformat(timespec='seconds'),
                                 'dates': dates, 'exam_kind': session.get('exam_kind', 'mid'), 'packets': packets})

    # รายการซองสำหรับชุดกระดาษสำรอง (utf-8-sig ให้ Excel อ่านภาษาไทยถูก)
    with open(os.path.join(out, 'ซองทั้งหมด.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(['วันที่', 'เวลา', 'อาคาร', 'ห้องสอบ', 'รหัสวิชา', 'ชื่อวิชา', 'ชั้น/ห้อง', 'ครูผู้สอน', 'กรรมการคุมสอบ',
                    'สถานะ', 'รหัสซอง', '✓ จ่าย', '✓ รับคืน', 'ลายเซ็น'])
        dirmap = teacher_names()
        name = lambda c: str(c)[2:] if str(c).startswith('N:') else dirmap.get(str(c), str(c))
        for p in packets:
            w.writerow([p.get('date', ''), f"{p.get('start', '')}–{p.get('end', '')}", p.get('building', ''),
                        p.get('room_label') or p.get('room', ''), p.get('subj_code', ''), p.get('subj_name', ''),
                        p.get('class_name', ''), ', '.join(map(name, p.get('teacher_codes') or [])),
                        ', '.join(map(name, p.get('proctor_codes') or [])), p.get('state', ''), p['id'], '', '', ''])

    print(f'✅ ซอง {len(packets)} · วิชา {len(data["bundles"])} · ประวัติ {len(data["events"])} รายการ · วันสอบ {len(dates)} วัน')
    print(f'   → {out}')


if __name__ == '__main__':
    main()
