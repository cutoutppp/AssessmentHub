#!/usr/bin/env python3
"""ด่านกันข้อมูลละเอียดอ่อนก่อน commit (pre-commit hook)

ตรวจไฟล์ที่ stage ไว้ แล้วบล็อก commit ถ้าพบ:
  1. ไฟล์ชนิดต้องห้าม (.xlsx .csv .db .env* credentials ฯลฯ) — กัน `git add -f`
  2. รหัสลับ/token/private key
  3. เลขบัตรประชาชน 13 หลัก (ตรวจ checksum)
  4. รายชื่อคน (คำนำหน้า + ชื่อ + สกุล) ตั้งแต่ NAME_THRESHOLD ชื่อขึ้นไป
  5. หัวตารางข้อมูลนักเรียน ("เลขประจำตัว" คู่กับ "ชื่อ-นามสกุล")

ไฟล์ข้อความตรวจเฉพาะบรรทัดที่เพิ่มใหม่ ไฟล์ Word/Excel (zip) ตรวจทั้งไฟล์
ยกเว้นรายไฟล์ได้ใน .privacy-allow (ข้อ 4–5 เปลี่ยนเป็นคำเตือน ข้อ 1–3 ยกเว้นไม่ได้)

ใช้:  python tools/privacy_guard.py            # ตรวจไฟล์ที่ stage (ใช้ใน hook)
      python tools/privacy_guard.py --all      # ตรวจทุกไฟล์ใน HEAD (ตรวจย้อนหลัง)
ติดตั้ง: git config core.hooksPath .githooks
"""
import fnmatch
import html
import io
import re
import subprocess
import sys
import zipfile

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')

NAME_THRESHOLD = 3
MAX_BYTES = 20 * 1024 * 1024
ALLOW_FILE = '.privacy-allow'

BLOCKED_GLOBS = [
    '*.xlsx', '*.xls', '*.xlsm', '*.csv', '*.tsv', '*.ods',
    '*.db', '*.sqlite', '*.sqlite3', '*.har',
    '*.pem', '*.key', '*.p12', '*.pfx',
    '.env', '.env.*', '*.env',
    '*credentials*.json', '*service-account*.json', '*serviceaccount*.json',
    '*.token', '*_browser_profile/*',
]

SECRET_PATTERNS = [
    ('private key', re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----')),
    ('AWS key', re.compile(r'\bAKIA[0-9A-Z]{16}\b')),
    ('GitHub token', re.compile(r'\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b')),
    ('Anthropic key', re.compile(r'\bsk-ant-[A-Za-z0-9_\-]{20,}')),
    ('OpenAI key', re.compile(r'\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b')),
    ('Slack token', re.compile(r'\bxox[abposr]-[A-Za-z0-9-]{10,}')),
    ('Google OAuth secret', re.compile(r'\bGOCSPX-[A-Za-z0-9_\-]{20,}')),
    ('รหัสผ่านในโค้ด', re.compile(r'''(?i)\b(?:password|passwd|pwd|secret|api_?key|pin)\s*[:=]\s*['"](?!\s*['"])(?!AIza)(?![^'"]*(?:\$\{|\{\{|xxx|your|example|changeme|placeholder|demo|test|fake|dummy|\*\*\*))[^'"\s]{6,}['"]''')),
    ('PIN/password hash', re.compile(r'(?i)\bpin_hash\b[^\n]{0,20}[:=]\s*[\'"]?[0-9a-f$]{20,}')),
]
# หมายเหตุ: ไม่ตรวจ Google API key (AIza...) เพราะ Firebase web config เป็นค่าสาธารณะโดยออกแบบ

NAME_RE = re.compile(r'(?:เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นางสาว|น\.ส\.|นาย|นาง)\s*[ก-ฮเ-ไ][ก-๙]{1,}\s+[ก-ฮเ-ไ][ก-๙]{1,}')
ID13_RE = re.compile(r'(?<!\d)(\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d)(?!\d)')
STUDENT_ID_HDR = re.compile(r'เลขประจำตัว(?:นักเรียน)?')
NAME_HDR = re.compile(r'ชื่อ\s*-?\s*(?:นาม)?สกุล')
# โค้ด UI มักมีหัวตาราง "เลขประจำตัว/ชื่อ-สกุล" เป็นป้ายคอลัมน์ — กฎหัวตารางใช้กับไฟล์ข้อมูลเท่านั้น
CODE_EXT = ('.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.gs', '.py', '.html', '.htm', '.css')


def git(*args, check=True):
    r = subprocess.run(['git', *args], capture_output=True, check=check)
    return r.stdout


def valid_thai_id(digits):
    if len(digits) != 13 or len(set(digits)) == 1:
        return False
    s = sum(int(digits[i]) * (13 - i) for i in range(12))
    return (11 - s % 11) % 10 == int(digits[12])


def zip_text(data):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        return None
    parts = []
    for n in z.namelist():
        if n.endswith('.xml') and (n.startswith('word/') or n.startswith('xl/') or n.startswith('ppt/')):
            try:
                x = z.read(n).decode('utf-8', 'ignore')
            except Exception:
                continue
            x = re.sub(r'</w:p>|</row>|</a:p>', '\n', x)
            x = re.sub(r'</t>|</w:t>|</c>', ' ', x)
            parts.append(html.unescape(re.sub(r'<[^>]+>', '', x)))
    return '\n'.join(parts)


def load_allow(root_reader):
    raw = root_reader(ALLOW_FILE)
    if raw is None:
        return []
    out = []
    for line in raw.decode('utf-8', 'ignore').splitlines():
        line = line.split('#', 1)[0].strip()
        if line:
            out.append(line)
    return out


def is_allowed(path, allow):
    return any(fnmatch.fnmatch(path, g) for g in allow)


def blocked_name(path):
    base = path.rsplit('/', 1)[-1]
    return any(fnmatch.fnmatch(base, g) or fnmatch.fnmatch(path, g) for g in BLOCKED_GLOBS)


def scan_text(text, is_code=False):
    """คืน list ของ (rule, detail, hard) — hard=True ยกเว้นไม่ได้"""
    found = []
    for label, rx in SECRET_PATTERNS:
        if rx.search(text):
            found.append(('secret', label, True))
    ids = [m for m in ID13_RE.findall(text) if valid_thai_id(re.sub(r'\D', '', m))]
    if ids:
        found.append(('thai_id', f'พบเลขบัตรประชาชน {len(ids)} รายการ', True))
    names = NAME_RE.findall(text)
    if len(names) >= NAME_THRESHOLD:
        found.append(('names', f'พบรายชื่อคน {len(names)} ชื่อ', False))
    if not is_code and STUDENT_ID_HDR.search(text) and NAME_HDR.search(text):
        found.append(('student_table', 'พบหัวตาราง "เลขประจำตัว" + "ชื่อ-สกุล"', False))
    return found


def added_text(path):
    diff = git('diff', '--cached', '-U0', '--no-color', '--', path).decode('utf-8', 'ignore')
    return '\n'.join(l[1:] for l in diff.splitlines() if l.startswith('+') and not l.startswith('+++'))


def check_file(path, data, text_override, allow):
    """คืน (blocks, warns) เป็น list ข้อความ"""
    blocks, warns = [], []
    if blocked_name(path):
        blocks.append('ชนิดไฟล์ต้องห้าม (สเปรดชีต/ฐานข้อมูล/รหัสลับ) — ห้ามขึ้น git แม้ใช้ add -f')
        return blocks, warns
    if data is None or len(data) > MAX_BYTES:
        return blocks, warns
    text = zip_text(data) if data[:2] == b'PK' else None
    if text is None:
        if b'\x00' in data[:8000]:
            return blocks, warns  # ไบนารีอื่น (รูป ฯลฯ)
        text = text_override if text_override is not None else data.decode('utf-8', 'ignore')
    allowed = is_allowed(path, allow)
    for rule, detail, hard in scan_text(text, path.lower().endswith(CODE_EXT)):
        if hard or not allowed:
            blocks.append(detail if rule != 'secret' else f'พบรหัสลับ: {detail}')
        else:
            warns.append(f'{detail} (ยกเว้นไว้ใน {ALLOW_FILE})')
    return blocks, warns


def run_staged():
    names = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').decode('utf-8').split('\0')
    names = [n for n in names if n]

    def reader(p):
        r = subprocess.run(['git', 'show', f':{p}'], capture_output=True)
        return r.stdout if r.returncode == 0 else None

    allow = load_allow(reader)
    results = []
    for p in names:
        data = reader(p)
        is_zip = bool(data) and data[:2] == b'PK'
        override = None if (is_zip or data is None) else added_text(p)
        results.append((p, *check_file(p, data, override, allow)))
    return results


def run_all():
    names = git('ls-files', '-z').decode('utf-8').split('\0')

    def reader(p):
        try:
            with open(p, 'rb') as f:
                return f.read()
        except OSError:
            return None

    allow = load_allow(reader)
    return [(p, *check_file(p, reader(p), None, allow)) for p in names if p]


def main(argv):
    results = run_all() if '--all' in argv else run_staged()
    bad = [(p, b) for p, b, _ in results if b]
    for p, _, w in results:
        for msg in w:
            print(f'⚠  {p}: {msg}')
    if not bad:
        return 0
    print('\n⛔ หยุด commit — พบข้อมูลละเอียดอ่อน (PDPA / รหัสลับ)\n', file=sys.stderr)
    for p, msgs in bad:
        for m in msgs:
            print(f'   ✗ {p}: {m}', file=sys.stderr)
    print('\nวิธีแก้:\n'
          '   • เอาไฟล์ออกจาก stage:  git restore --staged <ไฟล์>\n'
          '   • ข้อมูลนักเรียน/ครูจริง เก็บใน Google Drive/Sheet ของโรงเรียน ไม่ใช่ git\n'
          f'   • ถ้าเป็นข้อมูลปลอมหรือสาธารณะจริง (เฉพาะรายชื่อ/หัวตาราง) เพิ่ม path ใน {ALLOW_FILE} พร้อมเหตุผล\n'
          '   • รหัสลับ ไฟล์ต้องห้าม และเลขบัตรประชาชน ยกเว้นไม่ได้\n', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
