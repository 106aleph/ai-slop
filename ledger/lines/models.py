from django.db import models


class Source(models.Model):
    path = models.CharField("ファイル", max_length=200, unique=True)
    checksum = models.CharField("取り込んだときの SHA-256", max_length=64, blank=True, editable=False)

    class Meta:
        verbose_name = verbose_name_plural = "出どころ"
        ordering = ["path"]

    def __str__(self):
        return self.path


class Line(models.Model):
    source = models.ForeignKey(Source, models.CASCADE, related_name="lines", verbose_name="出どころ")
    number = models.PositiveIntegerField("行番号")
    body = models.CharField("内容", max_length=500, blank=True)
    necessary = models.BooleanField("必要", default=False)

    class Meta:
        verbose_name = verbose_name_plural = "行"
        ordering = ["source", "number"]
        constraints = [
            models.UniqueConstraint(fields=["source", "number"], name="same_line_only_once"),
            models.CheckConstraint(
                condition=models.Q(necessary=False),
                name="no_line_is_necessary",
                violation_error_message="必要な行は登録できません。この台帳は、無駄な行のためのものです。",
            ),
        ]

    def __str__(self):
        return f"{self.source} の {self.number} 行目"
