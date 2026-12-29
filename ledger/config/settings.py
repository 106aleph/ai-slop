"""無駄行台帳の設定。手元で眺めるためのもので、公開するようには作っていません。"""

import os
from pathlib import Path

from django.core.management.utils import get_random_secret_key

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = Path(os.environ.get("REPO_DIR", BASE_DIR.parent))

# 起動のたびに作り直す。ログイン状態も忘れるが、困る人はいない
SECRET_KEY = get_random_secret_key()
DEBUG = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1"]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "lines",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": os.environ.get("PGHOST", "127.0.0.1"),
        "PORT": os.environ.get("PGPORT", "15432"),
        "NAME": os.environ.get("PGDATABASE", "slop"),
        "USER": os.environ.get("PGUSER", "slop"),
        "PASSWORD": os.environ.get("PGPASSWORD", "slop"),
    }
}
ROOT_URLCONF = "config.urls"
LANGUAGE_CODE = "ja"
TIME_ZONE = "Asia/Tokyo"
STATIC_URL = "static/"
