from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from lines.models import Source


class Command(BaseCommand):
    help = "データベースの内容をファイルに書き戻す"

    def add_arguments(self, parser):
        parser.add_argument("--check", action="store_true", help="書き込まずに、ファイルと同じか確認する")

    def handle(self, *args, check, **options):
        changed = []
        for source in Source.objects.all():
            path = settings.REPO_DIR / source.path
            rows = source.lines.order_by("number").values_list("body", flat=True)
            text = "".join(f"{body}\n" for body in rows)
            if path.read_text() == text:
                continue
            changed.append(source.path)
            if not check:
                path.write_text(text)
        if not changed:
            self.stdout.write("ファイルとデータベースは同じです。どちらかは要りません。")
        elif check:
            raise CommandError(f"ファイルと違います: {', '.join(changed)}")
        else:
            self.stdout.write(f"書き戻しました: {', '.join(changed)}")
