import hashlib

from django.conf import settings


def paths():
    """無駄に追加したファイルの一覧。"""
    root = settings.REPO_DIR
    return [*sorted((root / "bulk").iterdir()), root / "api/v1/numbers"]


def name(path):
    return path.relative_to(settings.REPO_DIR).as_posix()


def checksum(text):
    return hashlib.sha256(text.encode()).hexdigest()
