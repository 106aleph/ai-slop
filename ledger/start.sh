#!/bin/sh
set -e
python manage.py migrate --verbosity 0
python manage.py import_lines --if-empty
# 2 回目からは「もういます」と言われるが、いるので問題ない
python manage.py createsuperuser --noinput 2> /dev/null || true
exec python manage.py runserver --noreload 0.0.0.0:8000
