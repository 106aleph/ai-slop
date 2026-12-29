import tempfile
from io import StringIO
from pathlib import Path

from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings

from .models import Line


class SyncTest(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        settings = override_settings(REPO_DIR=root)
        settings.enable()
        self.addCleanup(settings.disable)
        (root / "bulk").mkdir()
        (root / "api/v1").mkdir(parents=True)
        self.file = root / "bulk/a.md"
        self.file.write_text("一\n  二\n\n")
        (root / "api/v1/numbers").write_text("[]\n")
        self.run_command("import_lines")

    def run_command(self, *args):
        call_command(*args, stdout=StringIO())

    def edit(self):
        Line.objects.filter(body="一").update(body="壱")

    def test_edit_is_written_back(self):
        self.run_command("export_lines", "--check")
        self.edit()
        with self.assertRaises(CommandError):
            self.run_command("export_lines", "--check")
        self.run_command("export_lines")
        self.assertEqual(self.file.read_text(), "壱\n  二\n\n")
        # 続けて編集しても書き戻せる
        Line.objects.filter(body="壱").update(body="1")
        self.run_command("export_lines")
        self.assertEqual(self.file.read_text(), "1\n  二\n\n")

    def test_newer_file_is_not_overwritten(self):
        self.edit()
        self.file.write_text("新しい内容\n")
        with self.assertRaisesMessage(CommandError, "取り込んだあとに"):
            self.run_command("export_lines")
        self.assertEqual(self.file.read_text(), "新しい内容\n")
        self.run_command("export_lines", "--force")
        self.assertEqual(self.file.read_text(), "壱\n  二\n\n")

    def test_deleted_file_is_not_recreated(self):
        self.file.unlink()
        with self.assertRaises(CommandError):
            self.run_command("export_lines")
        self.assertFalse(self.file.exists())
