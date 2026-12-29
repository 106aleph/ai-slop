from django.contrib import admin
from django.urls import path
from django.views.generic import RedirectView

admin.site.site_header = "無駄行台帳"
admin.site.site_title = "無駄行台帳"
admin.site.index_title = "管理するほどのものではありません"

urlpatterns = [
    path("", RedirectView.as_view(pattern_name="admin:index")),
    path("admin/", admin.site.urls),
]
