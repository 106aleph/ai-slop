<?php

declare(strict_types=1);

namespace Slopwiki;

final class App
{
    private const MAX = 200_000;
    private Markup $markup;

    public function __construct(private Store $store, private string $token)
    {
        $this->markup = new Markup(fn (string $title): bool => $store->page($title) !== null);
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
                case '/random':
                    $titles = $this->store->titles();

                    return $this->move($titles === [] ? '/' : Markup::url($titles[random_int(0, count($titles) - 1)]));
                case '/feed.xml':
                    return $this->feed($text($query, 'base'));
                case '/search':
                    return $this->search($text($query, 'q'));
            }
        }
        if (!preg_match('#^/page/([^/]+)(?:/(edit|history|diff|revert))?$#', $path, $m)) {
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
            $method === 'POST' && $action === 'edit' => $this->save($title, $text($form, 'body'), $text($form, 'author'), $text($form, 'note'), (int) $text($form, 'base')),
            $method === 'POST' && $action === 'revert' => $this->revert($title, (int) $text($form, 'to'), $text($form, 'author')),
            $method === 'POST' || $action === 'revert' => $this->error(405, 'その頼み方は、できません'),
            $action === 'edit' => $this->edit($title, $this->store->page($title)),
            $action === 'history' => $this->history($title),
            $action === 'diff' => $this->diff($title, (int) $text($query, 'id')),
            default => $this->show($title, $text($query, 'id')),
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

    private function show(string $title, string $id): array
    {
        $old = $id !== '';
        $page = $old ? $this->store->revision((int) $id) : $this->store->page($title);
        if ($page === null || $page['title'] !== $title) {
            return $this->screen($title, $old ? '<p>その版はありません。</p>' : '<p>このページは、まだありません。</p><p><a class="button" href="' . Markup::escape(Markup::url($title, '/edit')) . '">書く</a></p>' . $this->from($title), $title, 404);
        }
        $notice = $old && $page['id'] !== $this->store->page($title)['id'] ? '<p class="notice">' . $this->date($page['created']) . 'の、古い版です。' . $this->link($title) . 'に、いまの版があります。</p>' : '';

        return $this->screen($title, $notice . $this->markup->html($page['body']) . $this->from($title), $title);
    }

    private function from(string $title): string
    {
        $links = array_map($this->link(...), $this->store->backlinks($title));

        return $links === [] ? '' : '<aside><b>ここにつながるページ</b> ' . implode('　', $links) . '</aside>';
    }

    /** @param array<string, mixed>|null $page */
    private function edit(string $title, ?array $page, string $notice = '', ?array $typed = null): array
    {
        $e = Markup::escape(...);
        $html = $notice . "<form method=\"post\" action=\"{$e(Markup::url($title, '/edit'))}\">
            <input type=\"hidden\" name=\"token\" value=\"{$e($this->token)}\">
            <input type=\"hidden\" name=\"base\" value=\"" . ($page['id'] ?? 0) . "\">
            <label for=\"body\">本文</label>
            <textarea id=\"body\" name=\"body\" rows=\"18\" maxlength=\"" . self::MAX . "\">\n{$e($typed['body'] ?? $page['body'] ?? '')}</textarea>
            <label for=\"author\">名前（なくてもよい）</label><input id=\"author\" name=\"author\" maxlength=\"40\" value=\"{$e($typed['author'] ?? '')}\">
            <label for=\"note\">何を変えたか（なくてもよい）</label><input id=\"note\" name=\"note\" maxlength=\"100\" value=\"{$e($typed['note'] ?? '')}\">
            <button>書きこむ</button></form>
            <details><summary>書き方</summary><pre tabindex=\"0\">== 見出し ==
[[ページの名前]]　[[ページの名前|見せる文字]]
'''太字'''　''ななめ''　~~消した字~~　`プログラム`
* 点のならび
** 1 段下
# 番号のならび
||!見出し||!見出し||
||中身||中身||
----</pre></details>";

        return $this->screen("「{$title}」を書く", $html, $title, $notice === '' ? 200 : 409);
    }

    private function save(string $title, string $body, string $author, string $note, int $base): array
    {
        $body = rtrim(str_replace(["\r\n", "\r"], "\n", $body));
        $author = mb_substr(trim($author), 0, 40);
        $note = mb_substr(trim($note), 0, 100);
        if (mb_strlen($body) > self::MAX) {
            return $this->error(413, '長すぎます。ページを分けてください');
        }
        try {
            $this->store->save($title, $body, $author === '' ? '名無し' : $author, $note, $base);
        } catch (Conflict $conflict) {
            // 書いたものは捨てない。ちがいを見せて、いまの版を元に書き直してもらう
            $now = $this->store->page($title);
            $notice = '<p class="notice">' . Markup::escape($conflict->getMessage()) . '。下は、いまの版と、あなたが書いたもののちがいです。直して、もう一度書きこめます。</p>' . $this->differences($now['body'] ?? '', $body);

            return $this->edit($title, $now, $notice, compact('body', 'author', 'note'));
        }

        return $this->move(Markup::url($title));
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
        foreach (Diff::lines($old, $new) as [$mark, $line]) {
            $line = Markup::escape($line);
            if ($mark === ' ') {
                $same[] = "<span>  $line</span>";
            } else {
                $flush(false);
                $html .= $mark === '+' ? "<ins>+ $line</ins>" : "<del>- $line</del>";
            }
        }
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
            <nav aria-label="全体"><a href="/recent">最近の変更</a><a href="/all">全部</a><a href="/wanted">まだないページ</a><a href="/lonely">ひとりぼっち</a><a href="/random">どれか</a></nav></header>
            <main>$tabs<h1>{$e($heading)}</h1>
            $body
            </main></body></html>
            HTML;

        return [$status, ['Content-Type' => 'text/html; charset=utf-8'], $html];
    }
}
