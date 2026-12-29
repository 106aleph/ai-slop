from django.contrib import admin, messages
from django.db.models import Count, Q

from .models import Line, Source


class NoDeletion(admin.ModelAdmin):
    """スロップは減らせない。増やす場合はファイルのほうに足して、取り込み直す。"""

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Source)
class SourceAdmin(NoDeletion):
    list_display = ["path", "total", "necessary"]
    readonly_fields = ["path"]

    def get_queryset(self, request):
        necessary = Count("lines", Q(lines__necessary=True))
        return super().get_queryset(request).annotate(total=Count("lines"), necessary=necessary)

    @admin.display(description="行数", ordering="total")
    def total(self, source):
        return f"{source.total:,}"

    @admin.display(description="必要な行")
    def necessary(self, source):
        return source.necessary


@admin.register(Line)
class LineAdmin(NoDeletion):
    list_display = ["body_or_blank", "source", "number", "necessary"]
    list_filter = ["source", "necessary"]
    list_select_related = ["source"]
    search_fields = ["body"]
    readonly_fields = ["source", "number"]
    actions = ["make_necessary"]

    def formfield_for_dbfield(self, db_field, request, **kwargs):
        field = super().formfield_for_dbfield(db_field, request, **kwargs)
        if db_field.name == "body":
            field.strip = False  # 字下げも無駄の一部なので、勝手に削らない
            field.widget.attrs["style"] = "width: 40em"
        return field

    @admin.display(description="内容", ordering="body")
    def body_or_blank(self, line):
        return line.body or "（空行）"

    @admin.action(description="選択した行を必要にする")
    def make_necessary(self, request, queryset):
        text = f"{queryset.count():,} 行を検討しましたが、どれも必要ではありませんでした。"
        self.message_user(request, text, messages.ERROR)
