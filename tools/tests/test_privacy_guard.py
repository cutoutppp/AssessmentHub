"""เทสต์ privacy_guard ด้วยข้อมูลปลอมทั้งหมด — รัน: python -m unittest discover -s tools/tests"""
import io
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
GUARD = os.path.join(HERE, '..', 'privacy_guard.py')

FAKE_NAMES = 'เด็กชายทดสอบ ตัวอย่างหนึ่ง\nเด็กหญิงสมมุติ ไม่มีจริง\nนายปลอม นามสกุลปลอม\n'


def fake_id():
    d = '110170000001'
    s = sum(int(d[i]) * (13 - i) for i in range(12))
    return d + str((11 - s % 11) % 10)


def make_docx(text):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        body = ''.join(f'<w:p><w:r><w:t>{line}</w:t></w:r></w:p>' for line in text.splitlines())
        z.writestr('word/document.xml', f'<w:document><w:body>{body}</w:body></w:document>')
    return b.getvalue()


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.git('init', '-q')
        self.git('config', 'user.email', 't@example.com')
        self.git('config', 'user.name', 't')
        self.git('config', 'core.autocrlf', 'false')
        self.write('README.md', 'hello\n')
        self.git('add', '.')
        self.git('commit', '-q', '-m', 'init')

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def git(self, *a):
        return subprocess.run(['git', *a], cwd=self.dir, capture_output=True, check=True)

    def write(self, path, content):
        full = os.path.join(self.dir, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        mode = 'wb' if isinstance(content, bytes) else 'w'
        with open(full, mode, **({} if mode == 'wb' else {'encoding': 'utf-8', 'newline': '\n'})) as f:
            f.write(content)

    def stage(self, path, content):
        self.write(path, content)
        self.git('add', '-f', path)

    def guard(self, *args):
        r = subprocess.run([sys.executable, GUARD, *args], cwd=self.dir, capture_output=True)
        return r.returncode, (r.stdout + r.stderr).decode('utf-8', 'ignore')

    # --- ผ่าน
    def test_clean_code_passes(self):
        self.stage('app.js', 'const x = 1;\nconsole.log("นายกรัฐมนตรี");\n')
        self.assertEqual(self.guard()[0], 0)

    def test_two_names_below_threshold_pass(self):
        self.stage('note.md', 'นายปลอม นามสกุลปลอม และ นางสาวสมมุติ ไม่มีจริง\n')
        self.assertEqual(self.guard()[0], 0)

    def test_firebase_web_key_not_flagged(self):
        self.stage('cfg.js', 'apiKey: "AIzaSyFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE12"\n')
        self.assertEqual(self.guard()[0], 0)

    # --- บล็อก
    def test_blocks_xlsx_even_with_force_add(self):
        self.stage('data/list.xlsx', b'PK\x03\x04fake')
        code, out = self.guard()
        self.assertEqual(code, 1)
        self.assertIn('ชนิดไฟล์ต้องห้าม', out)

    def test_blocks_env_and_db(self):
        self.stage('.env.local', 'X=1\n')
        self.stage('backend/auth.db', b'SQLite format 3\x00')
        code, out = self.guard()
        self.assertEqual(code, 1)
        self.assertIn('.env.local', out)
        self.assertIn('auth.db', out)

    def test_blocks_name_list_in_text(self):
        self.stage('dump.txt.md', FAKE_NAMES)
        code, out = self.guard()
        self.assertEqual(code, 1)
        self.assertIn('รายชื่อคน 3 ชื่อ', out)

    def test_blocks_name_list_in_docx(self):
        self.stage('report.docm', make_docx(FAKE_NAMES))
        self.assertEqual(self.guard()[0], 1)

    def test_blocks_student_table_header(self):
        self.stage('t.json', '{"cols":["เลขประจำตัว","ชื่อ-นามสกุล","เกรด"]}\n')
        code, out = self.guard()
        self.assertEqual(code, 1)
        self.assertIn('หัวตาราง', out)

    def test_ui_column_labels_in_code_pass(self):
        self.stage('Table.tsx', 'const cols = ["เลขประจำตัว", "ชื่อ-นามสกุล"];\n')
        self.assertEqual(self.guard()[0], 0)

    def test_demo_key_not_flagged(self):
        self.stage('db.js', "apiKey: 'demo-key-123'\n")
        self.assertEqual(self.guard()[0], 0)

    def test_blocks_teacher_login_dump(self):
        self.stage('structure.json', f'{{"UserID": {fake_id()}, "PIN": 123456.0}}\n')
        self.assertEqual(self.guard()[0], 1)

    def test_blocks_valid_thai_id_only(self):
        self.stage('a.md', 'id: 1234567890123\n')  # checksum ไม่ผ่าน
        self.assertEqual(self.guard()[0], 0)
        self.stage('b.md', f'id: {fake_id()}\n')
        code, out = self.guard()
        self.assertEqual(code, 1)
        self.assertIn('เลขบัตรประชาชน', out)

    def test_blocks_secrets(self):
        self.stage('k.py', 'GITHUB = "ghp_' + 'A' * 36 + '"\n')
        self.assertEqual(self.guard()[0], 1)
        self.git('restore', '--staged', 'k.py')
        self.stage('p.py', 'pass' + 'word = "' + 'hunter2' * 2 + '"\n')  # ประกอบตอนรัน ไม่ให้ด่านจับไฟล์เทสต์เอง
        self.assertEqual(self.guard()[0], 1)
        self.git('restore', '--staged', 'p.py')
        self.stage('ok.py', 'password = os.environ["PW"]\npassword = "${PW}"\n')
        self.assertEqual(self.guard()[0], 0)

    # --- เฉพาะบรรทัดใหม่ + ยกเว้น
    def test_only_added_lines_checked(self):
        self.write('teachers.md', FAKE_NAMES)
        self.git('add', '-f', 'teachers.md')
        self.git('commit', '-q', '--no-verify', '-m', 'old data')
        self.stage('teachers.md', FAKE_NAMES + 'บรรทัดใหม่ไม่มีชื่อ\n')
        self.assertEqual(self.guard()[0], 0)

    def test_allow_file_turns_names_into_warning(self):
        self.stage('.privacy-allow', 'exam-tracker/*.js  # ผู้ใช้ยอมรับชื่อกรรมการคุมสอบ\n')
        self.stage('exam-tracker/data.js', FAKE_NAMES)
        code, out = self.guard()
        self.assertEqual(code, 0)
        self.assertIn('ยกเว้นไว้ใน', out)

    def test_allow_file_cannot_exempt_hard_rules(self):
        self.stage('.privacy-allow', '*.md\n')
        self.stage('x.md', f'{fake_id()}\n')
        self.assertEqual(self.guard()[0], 1)

    def test_real_hook_blocks_commit(self):
        hooks = os.path.join(self.dir, '.githooks')
        os.makedirs(hooks)
        tools = os.path.join(self.dir, 'tools')
        os.makedirs(tools)
        shutil.copy(GUARD, tools)
        shutil.copy(os.path.join(HERE, '..', '..', '.githooks', 'pre-commit'), hooks)
        self.git('config', 'core.hooksPath', '.githooks')
        self.stage('leak.md', FAKE_NAMES)
        r = subprocess.run(['git', 'commit', '-m', 'leak'], cwd=self.dir, capture_output=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('หยุด commit', r.stderr.decode('utf-8', 'ignore'))


if __name__ == '__main__':
    unittest.main()
