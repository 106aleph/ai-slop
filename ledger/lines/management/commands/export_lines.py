from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from lines.files import checksum
from lines.models import Source


class Command(BaseCommand):
    help = "データベースの内容をファイルに書き戻す"

    def add_arguments(self, parser):
        parser.add_argument("--check", action="store_true", help="書き込まずに、ファイルと同じか確認する")
        parser.add_argument("--force", action="store_true", help="取り込み後にファイルが変わっていても上書きする")

    def handle(self, *args, check, force, **options):
        changed = []
        outdated = []
        for source in Source.objects.all():
            path = settings.REPO_DIR / source.path
            current = path.read_text() if path.exists() else None
            rows = source.lines.order_by("number").values_list("body", flat=True)
            text = "".join(f"{body}\n" for body in rows)
            if current == text:
                continue
            changed.append((source, path, text))
            if current is None or checksum(current) != source.checksum:
                outdated.append(source.path)

        if not changed:
            self.stdout.write("ファイルとデータベースは同じです。どちらかは要りません。")
            return
        # 1 つでも食い違っていたら、どれも書かない
        if outdated and not force:
            raise CommandError(
                f"取り込んだあとにファイルが変わっています: {', '.join(outdated)}\n"
                "import_lines で取り込み直すか、上書きしてよければ --force を付けてください。"
            )
        names = ", ".join(source.path for source, _, _ in changed)
        if check:
            raise CommandError(f"ファイルと違います: {names}")
        for source, path, text in changed:
            path.write_text(text)
            source.checksum = checksum(text)
            source.save(update_fields=["checksum"])
        self.stdout.write(f"書き戻しました: {names}")
