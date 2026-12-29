from django.core.management.base import BaseCommand
from django.db import transaction

from lines.files import checksum, name, paths
from lines.models import Line, Source


class Command(BaseCommand):
    help = "無駄に追加した行をデータベースに取り込む"

    def add_arguments(self, parser):
        parser.add_argument("--if-empty", action="store_true", help="空のときだけ取り込む（編集した内容を守る）")

    @transaction.atomic
    def handle(self, *args, if_empty, **options):
        if if_empty and Line.objects.exists():
            self.stdout.write("取り込み済みです。無駄は 1 回で十分です。")
            return
        Source.objects.all().delete()
        for path in paths():
            text = path.read_text()
            source = Source.objects.create(path=name(path), checksum=checksum(text))
            rows = text.removesuffix("\n").split("\n")
            Line.objects.bulk_create(
                [Line(source=source, number=number, body=body) for number, body in enumerate(rows, 1)],
                batch_size=5000,
            )
        self.stdout.write(f"{Line.objects.count():,} 行を取り込みました。必要な行は 0 行でした。")
