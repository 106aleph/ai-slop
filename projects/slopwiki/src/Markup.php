<?php

declare(strict_types=1);

namespace Slopwiki;

/**
 * 書き方を HTML にする。
 *
 * 文字は、必ず先にエスケープする。HTML をそのまま書く方法はない。
 */
final class Markup
{
    private const LINK = '/\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]+))?\]\]/u';

    /** コードの中と、{{ページの名前|値}} */
    private const INCLUDE = '/^```.*?(?:^```\s*$|\z)|`[^`\n]+`|\{\{([^{}\n]+)\}\}/msu';

    /** @var list<string> 注 */
    private array $notes = [];
    /** ひな形を入れて、ふえてよい文字の数 */
    private int $room = 0;

    /**
     * @param \Closure(string): bool $exists そのページがあるか
     * @param (\Closure(string): ?string)|null $body ひな形にするページの本文
     */
    public function __construct(private \Closure $exists, private ?\Closure $body = null)
    {
    }

    /** 転送だけのページなら、その行き先 */
    public static function redirect(string $body): ?string
    {
        return preg_match('/\A転送[:：]?\s*\[\[([^\[\]|\n]+)\]\]\s*\z/u', $body, $m) ? self::title($m[1]) : null;
    }

    /**
     * {{名前|値}} を、そのページの中身に入れかえる。中身の {1} が値になる。
     *
     * @param list<string> $inside いま入れているページ。自分の中に自分は入れない
     */
    private function expand(string $text, array $inside = []): string
    {
        return preg_replace_callback(self::INCLUDE, function (array $m) use ($inside): string {
            if (!isset($m[1])) {
                return $m[0];
            }
            $values = array_map(trim(...), explode('|', $m[1]));
            $title = self::title($values[0]);
            $body = $title === null ? null : ($this->body)($title);
            if ($body === null) {
                return $title === null ? $m[0] : "[[$title]]";
            }
            if (in_array($title, $inside, true) || count($inside) >= 5) {
                return "（[[$title]] の中に [[$title]] があります）";
            }
            // ---- より下は、ひな形の説明
            $body = rtrim(preg_split('/^-{4,}\s*$/m', $body, 2)[0]);
            $body = preg_replace_callback('/\{([1-9])\}/', fn (array $n): string => $values[(int) $n[1]] ?? '', $body) ?? '';
            $this->room -= strlen($body);

            return $this->room < 0 ? '（長すぎるので、ここまで）' : $this->expand($body, [...$inside, $title]);
        }, $text) ?? $text;
    }

    public static function escape(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /** ページの名前を、決まった形にそろえる。使えない名前なら null */
    public static function title(string $text): ?string
    {
        $text = preg_replace('/[\s　_]+/u', ' ', $text);
        if ($text === null || !mb_check_encoding($text, 'UTF-8')) {
            return null;
        }
        $text = trim($text);

        return $text === '' || mb_strlen($text) > 100 || preg_match('/[\x00-\x1f\x7f\[\]|#<>\/?\\\\]/', $text) ? null : $text;
    }

    public static function url(string $title, string $more = ''): string
    {
        return '/page/' . rawurlencode($title) . $more;
    }

    /** @return list<string> 中でつながっているページの名前 */
    public static function links(string $body): array
    {
        // ``` の中と ` ` の中は、つながりではない
        $plain = preg_replace(['/^```.*?(^```\s*$|\z)/msu', '/`[^`\n]+`/u'], '', $body) ?? '';
        preg_match_all(self::LINK, $plain, $found);
        preg_match_all('/\{\{([^{}|\n]+)(?:\|[^{}\n]*)?\}\}/u', $plain, $included);

        return array_values(array_unique(array_filter(array_map(self::title(...), [...$found[1], ...$included[1]]))));
    }

    public function html(string $body): string
    {
        // \x01 と \x02 は、inline の中で印に使う
        $body = str_replace(["\r\n", "\r", "\x01", "\x02"], ["\n", "\n", '', ''], mb_scrub($body, 'UTF-8'));
        $this->notes = [];
        $this->room = 300_000;
        $lines = explode("\n", $this->body === null ? $body : str_replace(["\x01", "\x02"], '', $this->expand($body)));
        $out = [];
        $contents = [];
        $paragraph = [];
        $flush = function () use (&$out, &$paragraph): void {
            if ($paragraph !== []) {
                $out[] = '<p>' . implode('<br>', array_map($this->inline(...), $paragraph)) . '</p>';
                $paragraph = [];
            }
        };
        for ($i = 0, $count = count($lines); $i < $count; $i++) {
            $line = $lines[$i];
            if (str_starts_with($line, '```')) {
                $flush();
                $code = [];
                while (++$i < $count && !str_starts_with($lines[$i], '```')) {
                    $code[] = $lines[$i];
                }
                $out[] = '<pre tabindex="0"><code>' . self::escape(implode("\n", $code)) . '</code></pre>';
            } elseif (preg_match('/^(={2,4})\s*(.+?)\s*\1\s*$/u', $line, $m)) {
                $flush();
                $level = strlen($m[1]);
                $contents[] = [$level, $m[2]];
                $out[] = "<h$level id=\"s" . count($contents) . '">' . $this->inline($m[2]) . "</h$level>";
            } elseif (preg_match('/^[*#]+\s*\S/u', $line)) {
                $flush();
                $items = [];
                while ($i < $count && preg_match('/^([*#]{1,6})[*#]*\s*(.+)$/u', $lines[$i], $m)) {
                    $items[] = [$m[1], $m[2]];
                    $i++;
                }
                $i--;
                $out[] = $this->lists($items);
            } elseif (str_starts_with($line, '||')) {
                $flush();
                $rows = [];
                while ($i < $count && str_starts_with($lines[$i], '||')) {
                    $cells = explode('||', trim($lines[$i], "| \t"));
                    $rows[] = '<tr>' . implode('', array_map(function (string $cell): string {
                        $cell = trim($cell);
                        $head = str_starts_with($cell, '!');

                        return $head ? '<th>' . $this->inline(ltrim(substr($cell, 1))) . '</th>' : '<td>' . $this->inline($cell) . '</td>';
                    }, $cells)) . '</tr>';
                    $i++;
                }
                $i--;
                $out[] = '<div class="table" tabindex="0"><table>' . implode('', $rows) . '</table></div>';
            } elseif (preg_match('/^-{4,}\s*$/', $line)) {
                $flush();
                $out[] = '<hr>';
            } elseif (trim($line) === '') {
                $flush();
            } else {
                $paragraph[] = $line;
            }
        }
        $flush();

        $notes = '';
        foreach ($this->notes as $i => $note) {
            $n = $i + 1;
            $notes .= "<li id=\"n$n\">$note <a href=\"#r$n\" aria-label=\"本文に戻る\">↑</a></li>";
        }

        return $this->contents($contents) . implode("\n", $out) . ($notes === '' ? '' : "\n<ol class=\"notes\">$notes</ol>");
    }

    /** @param list<array{int, string}> $headings */
    private function contents(array $headings): string
    {
        if (count($headings) < 3) {
            return '';
        }
        $items = '';
        foreach ($headings as $i => [$level, $text]) {
            // 目次の中にリンクは入れない
            $plain = preg_replace([self::LINK, '/\(\(.+?\)\)/u'], ['$1', ''], $text) ?? $text;
            $items .= sprintf('<li class="l%d"><a href="#s%d">%s</a></li>', $level, $i + 1, self::escape(str_replace(["'''", "''", '`'], '', $plain)));
        }

        return "<nav class=\"contents\" aria-label=\"目次\"><b>目次</b><ol>$items</ol></nav>\n";
    }

    /** @param list<array{string, string}> $items 印（* や #）と、中身 */
    private function lists(array $items): string
    {
        $html = '';
        $open = '';
        foreach ($items as [$mark, $text]) {
            // いま開いているものと、前から何文字同じか
            $same = strspn($mark ^ $open, "\0");
            for ($d = strlen($open); $d > $same; $d--) {
                $html .= '</li>' . ($open[$d - 1] === '#' ? '</ol>' : '</ul>');
            }
            if (strlen($mark) === $same) {
                $html .= '</li><li>';
            }
            for ($d = $same; $d < strlen($mark); $d++) {
                $html .= ($mark[$d] === '#' ? '<ol>' : '<ul>') . '<li>';
            }
            $html .= $this->inline($text);
            $open = $mark;
        }
        for ($d = strlen($open); $d > 0; $d--) {
            $html .= '</li>' . ($open[$d - 1] === '#' ? '</ol>' : '</ul>');
        }

        return $html;
    }

    private function inline(string $text): string
    {
        // できた HTML をしまっておき、あとで戻す。中身がもう一度変わってしまわないように
        $kept = [];
        $keep = function (string $html) use (&$kept): string {
            $kept[] = $html;

            return "\x01" . (count($kept) - 1) . "\x02";
        };
        $text = preg_replace_callback('/`([^`]+)`/u', fn (array $m): string => $keep('<code>' . self::escape($m[1]) . '</code>'), $text) ?? '';
        $text = preg_replace_callback(self::LINK, function (array $m) use ($keep): string {
            $title = self::title($m[1]);
            if ($title === null) {
                return $keep(self::escape($m[0]));
            }
            $missing = ($this->exists)($title) ? '' : ' class="missing" title="まだないページ"';

            return $keep('<a href="' . self::escape(self::url($title)) . "\"$missing>" . self::escape($m[2] ?? $title) . '</a>');
        }, $text) ?? '';
        $finish = function (string $text) use (&$kept, $keep): string {
            // 外へのリンクは http と https だけ
            $text = preg_replace_callback('/https?:\/\/[^\s<>"\'、。）」\x01]+/u', fn (array $m): string => $keep('<a class="out" rel="nofollow noopener" href="' . self::escape($m[0]) . '">' . self::escape($m[0]) . '</a>'), $text) ?? '';
            $text = self::escape($text);
            $text = preg_replace(['/&#039;&#039;&#039;(.+?)&#039;&#039;&#039;/u', '/&#039;&#039;(.+?)&#039;&#039;/u', '/~~(.+?)~~/u'], ['<strong>$1</strong>', '<em>$1</em>', '<del>$1</del>'], $text) ?? '';
            // しまったものの中に、先にしまったものが入っていることがある（[[名前|`プログラム`]] など）
            for ($i = count($kept); $i > 0 && str_contains($text, "\x01"); $i--) {
                $text = preg_replace_callback('/\x01(\d+)\x02/', fn (array $m): string => $kept[(int) $m[1]], $text) ?? '';
            }

            return $text;
        };
        // ((注)) は、番号にして、中身を下にまとめる
        $text = preg_replace_callback('/\(\((.+?)\)\)/u', function (array $m) use ($keep, $finish): string {
            $this->notes[] = $finish($m[1]);
            $n = count($this->notes);

            return $keep("<sup id=\"r$n\"><a href=\"#n$n\">$n</a></sup>");
        }, $text) ?? '';

        return $finish($text);
    }
}
