"""แปลงตารางเรียน/ตารางสอนจากไฟล์สำรอง TRWin เป็นไฟล์ปฏิทิน .ics (iPhone, Google Calendar, นาฬิกา)

ตัวอย่าง:
    python trwin_to_ics.py --zip BAK_TR_607_24102569.zip --class 6/2
    python trwin_to_ics.py --zip BAK_TR_607_24102569.zip --teacher 0505 --start 2026-11-02 --end 2027-03-31

ผลลัพธ์อยู่ใน out/ (ถูก .gitignore กันไว้)
"""
import argparse
import sys
import uuid
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from trwin_to_widget import HERE, load_catalog, read_dbf, text

sys.stdout.reconfigure(encoding='utf-8')


def periods_from(z, names):
    row = read_dbf(z.read(names['option.dbf' if 'option.dbf' in names else 'period.dbf']))[0]
    out = {}
    for i in range(1, 15):
        span = text(row.get(f'P{i}', b''))
        if '-' not in span or not span.replace('.', '').replace('-', '').strip():
            continue
        start, end = (s.strip() for s in span.split('-'))
        out[i] = {'label': text(row.get(f'PRIVP{i}', b'')) or str(i), 'start': start, 'end': end}
    return out


def parse(cell, for_class):
    """ช่อง 41 ไบต์ของ TRWin
    ตารางห้อง (stud.dbf): วิชา(9) รหัสครู(9) ห้อง(9) ชนิด(1) ชื่อครู
    ตารางครู (teach.dbf): วิชา(9) ห้องเรียน(9) ห้อง(9) ชนิด(1) ชื่อครู
    ชนิด 7 = คาบเรียนปกติ, อื่นๆ = กิจกรรม"""
    if not cell.strip(b' \x00'):
        return None
    if cell[27:28] != b'7':
        return {'activity': ' '.join(text(cell[0:27]).split()), 'room': ''}
    code, mid, room = text(cell[0:9]), text(cell[9:18]), text(cell[18:27])
    return {'code': code, 'room': room, 'teacher': text(cell[28:]) if for_class else '', 'class': '' if for_class else mid}


CRLF = bytes([13, 10])
CRLF_SPACE = CRLF + b' '


def fold(line):
    """ตัดบรรทัดยาวเกิน 75 ไบต์ตามมาตรฐาน iCalendar โดยไม่ตัดกลางตัวอักษรไทย"""
    out, cur = [], b''
    for ch in line:
        b = ch.encode('utf-8')
        if len(cur) + len(b) > (75 if not out else 74):
            out.append(cur)
            cur = b''
        cur += b
    out.append(cur)
    return CRLF_SPACE.join(out)


def ics_escape(s):
    return s.replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--zip', required=True)
    who = ap.add_mutually_exclusive_group(required=True)
    who.add_argument('--class', dest='klass', help='ห้องเรียน เช่น 6/2')
    who.add_argument('--teacher', help='รหัสครู เช่น 0505')
    ap.add_argument('--start', default=None, help='วันเริ่ม (YYYY-MM-DD) ค่าเริ่มต้น = วันจันทร์ของสัปดาห์นี้')
    ap.add_argument('--end', default='2027-03-31', help='วันสุดท้ายของภาคเรียน (YYYY-MM-DD)')
    ap.add_argument('--alarm', type=int, default=5, help='เตือนก่อนเริ่มกี่นาที (0 = ไม่เตือน)')
    ap.add_argument('--no-teacher', action='store_true', help='ไม่ใส่ชื่อครู (สำหรับปฏิทินสาธารณะที่แจกนักเรียน)')
    ap.add_argument('--out', default=str(HERE / 'out'))
    args = ap.parse_args()

    z = zipfile.ZipFile(args.zip)
    names = {Path(n).name.lower(): n for n in z.namelist()}
    periods = periods_from(z, names)
    if args.klass:
        rows = [r for r in read_dbf(z.read(names['stud.dbf'])) if text(r['NAME_STUD']) == args.klass]
        prefix, title = 'S', f'ตารางเรียน ม.{args.klass}'
    else:
        rows = [r for r in read_dbf(z.read(names['teach.dbf'])) if text(r['NO_TEACH']) == args.teacher]
        prefix, title = 'T', f'ตารางสอน {args.teacher}'
    if len(rows) != 1:
        sys.exit(f'หาไม่พบหรือพบมากกว่า 1 รายการ ({len(rows)})')
    row = rows[0]

    start = date.fromisoformat(args.start) if args.start else date.today() - timedelta(days=date.today().weekday())
    until = date.fromisoformat(args.end)
    courses = load_catalog()
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PTNK//TRWin timetable//TH', 'CALSCALE:GREGORIAN',
             f'X-WR-CALNAME:{ics_escape(title)}', 'X-WR-TIMEZONE:Asia/Bangkok',
             'BEGIN:VTIMEZONE', 'TZID:Asia/Bangkok', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
             'TZOFFSETFROM:+0700', 'TZOFFSETTO:+0700', 'TZNAME:ICT', 'END:STANDARD', 'END:VTIMEZONE']
    count = 0
    for day in range(1, 8):
        # รวมคาบติดกันที่เป็นวิชาและห้องเดียวกันเป็นนัดหมายเดียว (คาบคู่)
        blocks = []
        for no in sorted(periods):
            c = parse(row.get(f'{prefix}{day}{no:02d}', b''), bool(args.klass))
            if c and args.no_teacher:
                c['teacher'] = ''
            if not c:
                continue
            last = blocks[-1] if blocks else None
            if last and last['to'] + 1 == no and {k: v for k, v in last['c'].items()} == c:
                last['to'] = no
            else:
                blocks.append({'from': no, 'to': no, 'c': c})
        first = start + timedelta(days=(day - 1 - start.weekday()) % 7)
        for b in blocks:
            c, p0, p1 = b['c'], periods[b['from']], periods[b['to']]
            label = p0['label'] if b['from'] == b['to'] else f"{p0['label']}–{p1['label']}"
            if 'activity' in c:
                summary, desc = c['activity'], f'คาบ {label}'
            else:
                name = courses.get(c['code'], '')
                summary = f"{c['code']} {name}".strip() if args.klass else f"ม.{c['class']} {c['code']}"
                desc = f"คาบ {label}" + (f"\\nครู{c['teacher']}" if c['teacher'] else '') + (f"\\n{name}" if name and not args.klass else '')
            h0, m0 = map(int, p0['start'].split('.'))
            h1, m1 = map(int, p1['end'].split('.'))
            day_str = first.strftime('%Y%m%d')
            lines += ['BEGIN:VEVENT', f'UID:{uuid.uuid4()}@ptnk-trwin', f'DTSTAMP:{stamp}',
                      f'DTSTART;TZID=Asia/Bangkok:{day_str}T{h0:02d}{m0:02d}00',
                      f'DTEND;TZID=Asia/Bangkok:{day_str}T{h1:02d}{m1:02d}00',
                      f'RRULE:FREQ=WEEKLY;UNTIL={until.strftime("%Y%m%d")}T235959Z',
                      f'SUMMARY:{ics_escape(summary)}', f'DESCRIPTION:{desc}']
            if c.get('room'):
                lines.append(f"LOCATION:{ics_escape('ห้อง ' + c['room'])}")
            if args.alarm:
                lines += ['BEGIN:VALARM', 'ACTION:DISPLAY', f'DESCRIPTION:{ics_escape(summary)}',
                          f'TRIGGER:-PT{args.alarm}M', 'END:VALARM']
            lines.append('END:VEVENT')
            count += 1
            print(f"  {'จ อ พ พฤ ศ ส อา'.split()[day - 1]:>2} คาบ {label:<4} {p0['start']}-{p1['end']}  {summary}"
                  + (f"  ห้อง {c['room']}" if c.get('room') else ''))
    lines.append('END:VCALENDAR')

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    fname = out / (f"ตารางเรียน_{args.klass.replace('/', '-')}.ics" if args.klass else f'ตารางสอน_{args.teacher}.ics')
    fname.write_bytes(CRLF.join(fold(l) for l in lines) + CRLF)
    print(f'{title}: {count} นัดหมายซ้ำทุกสัปดาห์ {start} ถึง {until} → {fname}')


if __name__ == '__main__':
    main()
