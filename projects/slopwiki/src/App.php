<?php

declare(strict_types=1);

namespace Slopwiki;

final class App
{
    private const MAX = 200_000;
    private Markup $markup;

    public function __construct(private Store $store, private string $token)
    {
        $this->markup = new Markup(fn (string $title): bool => $store->page($title) !== null, fn (string $title): ?string => $store->page($title)['body'] ?? null);
    }

    /**
     * @param array<string, mixed> $query
     * @param array<string, mixed> $form
     * @return array{int, array<string, string>, string} 番号、ヘッダー、本文
     */
    public function handle(string $method, string $path, array $query, array $form): array
    {
        $text = fn (array $from, string $key): string => is_string($from[$key] ?? null) ? mb_scrub($from[$key], 'UTF-8') : '';
        if (!in_array($method, ['GET', 'HEAD', 'POST'], true)) {
            return $this->error(405, 'その頼み方は、できません');
        }
        if ($method === 'POST' && !hash_equals($this->token, $text($form, 'token'))) {
            return $this->error(403, 'ほかのサイトからは、書けません。画面を開き直して、もう一度どうぞ');
        }
        if ($path === '/') {
            return $this->move(Markup::url('はじめに'));
        }
        if ($method !== 'POST') {
            $list = fn (string $title, array $titles): array => $this->screen($title, $titles === [] ? '<p>ありません。</p>' : '<ul>' . implode('', array_map(fn (string $t): string => '<li>' . $this->link($t) . '</li>', $titles)) . '</ul>');
            switch ($path) {
                case '/recent':
                    return $this->screen('最近の変更', $this->revisions($this->store->recent(), true));
                case '/all':
                    return $list('全部のページ', $this->store->titles());
                case '/lonely':
                    return $list('どこからもつながっていないページ', $this->store->lonely());
                case '/wanted':
                    $rows = array_map(fn (array $w): string => '<li>' . $this->link($w['title'], true) . "（{$w['count']} か所から）</li>", $this->store->wanted());

                    return $this->screen('まだないページ', $rows === [] ? '<p>ありません。</p>' : '<ul>' . implode('', $rows) . '</ul>');
                case '/map':
                    return $this->screen('地図', $this->map());
                case '/random':
                    $titles = $this->store->titles();

                    return $this->move($titles === [] ? '/' : Markup::url($titles[random_int(0, count($titles) - 1)]));
                case '/feed.xml':
                    return $this->feed($text($query, 'base'));
                case '/search':
                    return $this->search($text($query, 'q'));
            }
        }
        if (!preg_match('#^/page/([^/]+)(?:/(edit|history|diff|revert|rename))?$#', $path, $m)) {
            return $this->error(404, 'そのような画面はありません');
        }
        $raw = rawurldecode($m[1]);
        $title = Markup::title($raw);
        if ($title === null) {
            return $this->error(400, 'その名前は使えません');
        }
        $action = $m[2] ?? '';
        if ($title !== $raw) {
            return $this->move(Markup::url($title, $action === '' ? '' : "/$action"));
        }

        return match (true) {
            $method === 'POST' && $action === 'edit' => $this->save($title, $text($form, 'body'), $text($form, 'author'), $text($form, 'note'), (int) $text($form, 'base'), $text($form, 'see') !== ''),
            $method === 'POST' && $action === 'rename' => $this->rename($title, $text($form, 'to'), $text($form, 'author')),
            $method === 'POST' && $action === 'revert' => $this->revert($title, (int) $text($form, 'to'), $text($form, 'author')),
            $method === 'POST' || $action === 'revert' || $action === 'rename' => $this->error(405, 'その頼み方は、できません'),
            $action === 'edit' => $this->edit($title, $this->store->page($title)),
            $action === 'history' => $this->history($title),
            $action === 'diff' => $this->diff($title, (int) $text($query, 'id')),
            default => $this->show($title, $text($query, 'id'), $text($query, 'from')),
        };
    }

    private function link(string $title, bool $missing = false): string
    {
        return '<a href="' . Markup::escape(Markup::url($title)) . '"' . ($missing ? ' class="missing"' : '') . '>' . Markup::escape($title) . '</a>';
    }

    /** @return array{int, array<string, string>, string} */
    private function move(string $to): array
    {
        return [303, ['Location' => $to], ''];
    }

    private function show(string $title, string $id, string $from): array
    {
        $old = $id !== '';
        $page = $old ? $this->store->revision((int) $id) : $this->store->page($title);
        // 転送は 1 回だけ。?from= が付いていれば、もう動かない
        $to = $page === null || $old || $from !== '' ? null : Markup::redirect($page['body']);
        if ($to !== null && $to !== $title) {
            return $this->move(Markup::url($to, '?from=' . rawurlencode($title)));
        }
        $from = Markup::title($from);
        $came = $from === null || $from === $title ? '' : '<p class="came"><a href="' . Markup::escape(Markup::url($from, '?from=' . rawurlencode($from))) . '">' . Markup::escape($from) . '</a> から転送されました</p>';
        if ($page === null || $page['title'] !== $title) {
            return $this->screen($title, $old ? '<p>その版はありません。</p>' : $came . '<p>このページは、まだありません。</p><p><a class="button" href="' . Markup::escape(Markup::url($title, '/edit')) . '">書く</a></p>' . $this->from($title), $title, 404);
        }
        $notice = $old && $page['id'] !== $this->store->page($title)['id'] ? '<p class="notice">' . $this->date($page['created']) . 'の、古い版です。' . $this->link($title) . 'に、いまの版があります。</p>' : '';

        $war = $this->store->war($title);
        if (!$old && $war >= 2) {
            $notice .= "<p class=\"notice\">編集合戦が起きています（もう {$war} 回、2 つ前の版に戻りました）。どちらも、たぶん正しくありません。</p>";
        }

        return $this->screen($title, $came . $notice . $this->markup->html($page['body']) . $this->from($title), $title);
    }

    private function from(string $title): string
    {
        $links = array_map($this->link(...), $this->store->backlinks($title));

        return $links === [] ? '' : '<aside><b>ここにつながるページ</b> ' . implode('　', $links) . '</aside>';
    }

    /** @param array<string, mixed>|null $page */
    private function edit(string $title, ?array $page, string $notice = '', ?array $typed = null, int $status = 200): array
    {
        $e = Markup::escape(...);
        $html = $notice . "<form method=\"post\" action=\"{$e(Markup::url($title, '/edit'))}\">
            <input type=\"hidden\" name=\"token\" value=\"{$e($this->token)}\">
            <input type=\"hidden\" name=\"base\" value=\"" . ($typed['base'] ?? $page['id'] ?? 0) . "\">
            <label for=\"body\">本文</label>
            <textarea id=\"body\" name=\"body\" rows=\"18\" maxlength=\"" . self::MAX . "\">\n{$e($typed['body'] ?? $page['body'] ?? '')}</textarea>
            <label for=\"author\">名前（なくてもよい）</label><input id=\"author\" name=\"author\" maxlength=\"40\" value=\"{$e($typed['author'] ?? '')}\">
            <label for=\"note\">何を変えたか（なくてもよい）</label><input id=\"note\" name=\"note\" maxlength=\"100\" value=\"{$e($typed['note'] ?? '')}\">
            <button>書きこむ</button> <button class=\"second\" name=\"see\" value=\"1\">試しに見る</button></form>
            <details><summary>書き方</summary><pre tabindex=\"0\">== 見出し ==
[[ページの名前]]　[[ページの名前|見せる文字]]
'''太字'''　''ななめ''　~~消した字~~　`プログラム`
* 点のならび
** 1 段下
# 番号のならび
||!見出し||!見出し||
||中身||中身||
本文((注に書くこと))
{{要出典}}　{{ひな形のページ|値}}（ひな形の中の {1} が、値になる）
転送 [[行き先]]　（これだけを書く）
----</pre></details>";

        if ($page !== null) {
            $html .= "<details><summary>名前を変える</summary><form method=\"post\" action=\"{$e(Markup::url($title, '/rename'))}\"><input type=\"hidden\" name=\"token\" value=\"{$e($this->token)}\"><label for=\"to\">新しい名前</label><input id=\"to\" name=\"to\" maxlength=\"100\" required value=\"{$e($title)}\"><p>履歴も一緒に移り、いまの名前には転送が残ります。</p><button>変える</button></form></details>";
        }

        return $this->screen("「{$title}」を書く", $html, $title, $status);
    }

    private function save(string $title, string $body, string $author, string $note, int $base, bool $see = false): array
    {
        $body = rtrim(str_replace(["\r\n", "\r"], "\n", $body));
        $author = mb_substr(trim($author), 0, 40);
        $note = mb_substr(trim($note), 0, 100);
        if (mb_strlen($body) > self::MAX) {
            return $this->error(413, '長すぎます。ページを分けてください');
        }
        if ($see) {
            $seen = '<section class="seen" aria-label="試しに見たもの">' . $this->markup->html($body) . '</section>';

            return $this->edit($title, $this->store->page($title), '<p class="notice">まだ書きこんでいません。</p>' . $seen, compact('body', 'author', 'note', 'base'));
        }
        try {
            $this->store->save($title, $body, $author === '' ? '名無し' : $author, $note, $base);
        } catch (Conflict $conflict) {
            // 書いたものは捨てない。ちがいを見せて、いまの版を元に書き直してもらう
            $now = $this->store->page($title);
            $notice = '<p class="notice">' . Markup::escape($conflict->getMessage()) . '。下は、いまの版と、あなたが書いたもののちがいです。直して、もう一度書きこめます。</p>' . $this->differences($now['body'] ?? '', $body);

            return $this->edit($title, $now, $notice, compact('body', 'author', 'note'), 409);
        }

        return $this->move(Markup::url($title));
    }

    private function rename(string $title, string $to, string $author): array
    {
        $to = Markup::title($to);
        $author = mb_substr(trim($author), 0, 40);
        $why = $to === null ? 'その名前は使えません' : $this->store->rename($title, $to, $author === '' ? '名無し' : $author);

        return $why === null ? $this->move(Markup::url($to)) : $this->error($to === null ? 400 : 409, $why);
    }

    /** ページのつながりを絵にする。つながりの多いものから 40 個 */
    private function map(): string
    {
        $links = $this->store->links();
        $real = array_fill_keys($this->store->titles(), true);
        $count = array_count_values(array_map(strval(...), [...array_column($links, 'source'), ...array_column($links, 'target')]));
        arsort($count);
        $names = array_map(strval(...), array_keys(array_slice($count, 0, 40, true)));
        if ($names === []) {
            return '<p>まだ、どのページもつながっていません。</p>';
        }
        $number = array_flip($names);
        $lines = [];
        foreach ($links as $l) {
            if (isset($number[$l['source']], $number[$l['target']])) {
                $lines[] = [$number[$l['source']], $number[$l['target']]];
            }
        }
        // 点は押し合い、線は引き合う。名前は横に長いので、横を 1.5 倍に引きのばす。全体は、電話でも見えるように縦長にする
        $at = [];
        foreach ($names as $i => $_) {
            $at[] = [sqrt($i + .5) * cos($i * 2.4) * 40, sqrt($i + .5) * sin($i * 2.4) * 40];
        }
        for ($turn = 0; $turn < 150; $turn++) {
            $push = array_fill(0, count($at), [0.0, 0.0]);
            foreach ($at as $i => [$x, $y]) {
                for ($j = 0; $j < $i; $j++) {
                    [$dx, $dy] = [$x - $at[$j][0], $y - $at[$j][1]];
                    $f = 1600 / max(1, $dx * $dx + $dy * $dy);
                    $push[$i] = [$push[$i][0] + $dx * $f, $push[$i][1] + $dy * $f];
                    $push[$j] = [$push[$j][0] - $dx * $f, $push[$j][1] - $dy * $f];
                }
                $push[$i] = [$push[$i][0] - $x * .7, $push[$i][1] - $y * .2];
            }
            foreach ($lines as [$a, $b]) {
                [$dx, $dy] = [$at[$b][0] - $at[$a][0], $at[$b][1] - $at[$a][1]];
                $push[$a] = [$push[$a][0] + $dx * .5, $push[$a][1] + $dy * .5];
                $push[$b] = [$push[$b][0] - $dx * .5, $push[$b][1] - $dy * .5];
            }
            $step = 20 * (1 - $turn / 150);
            foreach ($push as $i => [$dx, $dy]) {
                $far = max(1, sqrt($dx * $dx + $dy * $dy));
                $at[$i] = [$at[$i][0] + $dx / $far * min($far, $step), $at[$i][1] + $dy / $far * min($far, $step)];
            }
        }
        $at = array_map(fn (array $p): array => [(int) ($p[0] * 1.5), (int) $p[1]], $at);
        $left = min(array_column($at, 0)) - 60;
        $top = min(array_column($at, 1)) - 30;
        $wide = max(array_column($at, 0)) + 60 - $left;
        $high = max(array_column($at, 1)) + 40 - $top;
        $svg = '';
        foreach ($lines as [$a, $b]) {
            $svg .= "<line x1=\"{$at[$a][0]}\" y1=\"{$at[$a][1]}\" x2=\"{$at[$b][0]}\" y2=\"{$at[$b][1]}\"/>";
        }
        foreach ($names as $i => $name) {
            [$x, $y] = $at[$i];
            $r = min(14, 4 + $count[$name]);
            $short = mb_strlen($name) > 12 ? mb_substr($name, 0, 11) . '…' : $name;
            $svg .= '<a href="' . Markup::escape(Markup::url($name)) . '"' . (isset($real[$name]) ? '' : ' class="missing"') . '><title>' . Markup::escape($name) . "</title><circle cx=\"$x\" cy=\"$y\" r=\"$r\"/><text x=\"$x\" y=\"" . ($y + $r + 15) . '">' . Markup::escape($short) . '</text></a>';
        }

        return "<div class=\"table\" tabindex=\"0\"><svg class=\"map" . ($wide > 560 ? ' wide' : '') . "\" width=\"$wide\" height=\"$high\" viewBox=\"$left $top $wide $high\" role=\"group\" aria-label=\"ページのつながり\">$svg</svg></div>";
    }

    private function revert(string $title, int $to, string $author): array
    {
        $old = $this->store->revision($to);
        if ($old === null || $old['title'] !== $title) {
            return $this->error(404, 'その版はありません');
        }

        return $this->save($title, $old['body'], $author, "{$to} 番の版に戻した", $this->store->page($title)['id']);
    }

    private function history(string $title): array
    {
        return $this->screen("「{$title}」の履歴", $this->revisions($this->store->history($title), false), $title);
    }

    private function diff(string $title, int $id): array
    {
        $new = $this->store->revision($id);
        if ($new === null || $new['title'] !== $title) {
            return $this->error(404, 'その版はありません');
        }
        $before = array_values(array_filter($this->store->history($title), fn (array $r): bool => $r['id'] < $id));
        $old = $before === [] ? '' : $this->store->revision($before[0]['id'])['body'];
        $e = Markup::escape(...);
        $revert = "<form method=\"post\" action=\"{$e(Markup::url($title, '/revert'))}\"><input type=\"hidden\" name=\"token\" value=\"{$e($this->token)}\"><input type=\"hidden\" name=\"to\" value=\"$id\"><button>この版に戻す</button></form>";

        return $this->screen("「{$title}」の変更", "<p>{$this->date($new['created'])}　{$e($new['author'])}　{$e($new['note'])}</p>" . $this->differences($old, $new['body']) . $revert, $title);
    }

    private function differences(string $old, string $new): string
    {
        $html = '';
        $same = [];
        // 変わっていない長いところは、前後 3 行だけ見せる
        $flush = function (bool $last) use (&$same, &$html): void {
            $head = $html === '' ? 0 : 3;
            $tail = $last ? 0 : 3;
            if (count($same) > $head + $tail + 1) {
                $hidden = count($same) - $head - $tail;
                $same = [...array_slice($same, 0, $head), "<span class=\"skip\">…（同じ行が {$hidden} 行）</span>", ...($tail ? array_slice($same, -$tail) : [])];
            }
            $html .= implode('', $same);
            $same = [];
        };
        $bold = fn (array $parts): string => implode('', array_map(fn (int $i, string $part): string => $i % 2 ? '<b>' . Markup::escape($part) . '</b>' : Markup::escape($part), array_keys($parts), $parts));
        $gone = $added = [];
        $changed = function () use (&$gone, &$added, &$html, $flush, $bold): void {
            if ($gone === [] && $added === []) {
                return;
            }
            $flush(false);
            $pairs = count($gone) === count($added) ? array_map(Diff::words(...), $gone, $added) : [];
            foreach ($gone as $i => $line) {
                $html .= '<del>- ' . $bold($pairs[$i][0] ?? [$line]) . '</del>';
            }
            foreach ($added as $i => $line) {
                $html .= '<ins>+ ' . $bold($pairs[$i][1] ?? [$line]) . '</ins>';
            }
            $gone = $added = [];
        };
        foreach (Diff::lines($old, $new) as [$mark, $line]) {
            if ($mark === ' ') {
                $changed();
                $same[] = '<span>  ' . Markup::escape($line) . '</span>';
            } elseif ($mark === '-') {
                $gone[] = $line;
            } else {
                $added[] = $line;
            }
        }
        $changed();
        $flush(true);

        return "<pre class=\"diff\" tabindex=\"0\">$html</pre>";
    }

    /** @param list<array<string, mixed>> $revisions */
    private function revisions(array $revisions, bool $titles): string
    {
        $e = Markup::escape(...);
        $rows = '';
        foreach ($revisions as $r) {
            $rows .= '<li>' . $this->date($r['created']) . '　' . ($titles ? $this->link($r['title']) . '　' : '')
                . "<a href=\"{$e(Markup::url($r['title'], "?id={$r['id']}"))}\">この版</a>　<a href=\"{$e(Markup::url($r['title'], "/diff?id={$r['id']}"))}\">ちがい</a>　{$e($r['author'])}　{$r['size']} 文字　<i>{$e($r['note'])}</i></li>";
        }

        return $rows === '' ? '<p>ありません。</p>' : "<ul class=\"history\">$rows</ul>";
    }

    /** 最近の変更を、更新情報（Atom）にする。$base は、このサイトの場所 */
    private function feed(string $base): array
    {
        $x = fn (string $s): string => htmlspecialchars(preg_replace('/[^\t\n\r\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', $s) ?? '', ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $recent = $this->store->recent();
        $entries = '';
        foreach ($recent as $r) {
            $url = $x($base . Markup::url($r['title'], "?id={$r['id']}"));
            $entries .= "<entry><title>{$x($r['title'])}</title><id>$url</id><link href=\"$url\"/><updated>" . gmdate(DATE_ATOM, $r['created']) . "</updated><author><name>{$x($r['author'])}</name></author><summary>{$x($r['note'] === '' ? "{$r['size']} 文字" : $r['note'])}</summary></entry>\n";
        }
        $home = $x("$base/");

        return [200, ['Content-Type' => 'application/atom+xml; charset=utf-8'], "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<feed xmlns=\"http://www.w3.org/2005/Atom\"><title>slopwiki の変更</title><id>$home</id><link href=\"$home\"/><link rel=\"self\" href=\"{$x("$base/feed.xml")}\"/><updated>" . gmdate(DATE_ATOM, $recent[0]['created'] ?? 0) . "</updated>\n$entries</feed>\n"];
    }

    private function search(string $q): array
    {
        $found = $this->store->search($q);
        $exact = Markup::title($q);
        $html = '';
        foreach ($found as $page) {
            $html .= '<li>' . $this->link($page['title']) . '<br><small>' . Markup::escape($page['part']) . '</small></li>';
        }
        $html = $html === '' ? '<p>見つかりませんでした。</p>' : "<ul>$html</ul>";
        if ($exact !== null && $this->store->page($exact) === null) {
            $html .= '<p>' . $this->link($exact, true) . 'というページは、まだありません。</p>';
        }

        return $this->screen("「{$q}」を探す", $html);
    }

    private function date(int $time): string
    {
        $date = (new \DateTimeImmutable("@$time"))->setTimezone(new \DateTimeZone('Asia/Tokyo'));

        // このリポジトリの習わしで、皇紀で出す
        return '<time datetime="' . $date->format(DATE_ATOM) . '">' . ((int) $date->format('Y') + 660) . $date->format('/m/d H:i') . '</time>';
    }

    private function error(int $status, string $why): array
    {
        return $this->screen('できませんでした', '<p>' . Markup::escape($why) . '。</p>', null, $status);
    }

    private function screen(string $heading, string $body, ?string $page = null, int $status = 200): array
    {
        $e = Markup::escape(...);
        $tabs = $page === null ? '' : "<nav class=\"tabs\" aria-label=\"このページ\"><a href=\"{$e(Markup::url($page))}\">読む</a><a href=\"{$e(Markup::url($page, '/edit'))}\">書く</a><a href=\"{$e(Markup::url($page, '/history'))}\">履歴</a></nav>";
        $html = <<<HTML
            <!doctype html>
            <html lang="ja">
            <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{$e($heading)} - slopwiki</title><link rel="stylesheet" href="/style.css"><link rel="alternate" type="application/atom+xml" href="/feed.xml" title="最近の変更"></head>
            <body>
            <header><a class="name" href="/">slopwiki</a>
            <form action="/search" role="search"><input name="q" type="search" aria-label="探す言葉" required><button>探す</button></form>
            <nav aria-label="全体"><a href="/recent">最近の変更</a><a href="/all">全部</a><a href="/wanted">まだないページ</a><a href="/lonely">ひとりぼっち</a><a href="/map">地図</a><a href="/random">どれか</a></nav></header>
            <main>$tabs<h1>{$e($heading)}</h1>
            $body
            </main></body></html>
            HTML;

        return [$status, ['Content-Type' => 'text/html; charset=utf-8'], $html];
    }
}
