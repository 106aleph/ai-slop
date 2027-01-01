<?php

declare(strict_types=1);

namespace Slopwiki;

foreach (['Store', 'Markup', 'Diff', 'App'] as $class) {
    require __DIR__ . "/../src/$class.php";
}
mb_internal_encoding('UTF-8');
set_error_handler(fn (int $n, string $why, string $file, int $line) => throw new \ErrorException($why, 0, $n, $file, $line));

$failed = 0;
function same(string $what, mixed $got, mixed $want): void
{
    global $failed;
    if ($got !== $want) {
        $failed++;
        echo "だめ  $what\n  ほしい: " . var_export($want, true) . "\n  出た: " . var_export($got, true) . "\n";
    }
}

$markup = new Markup(fn (string $t): bool => $t === 'ある');
foreach ([
    "一行\n二行\n\n次" => "<p>一行<br>二行</p>\n<p>次</p>",
    '[[ある]] と [[ない|こちら]]' => '<p><a href="/page/%E3%81%82%E3%82%8B">ある</a> と <a href="/page/%E3%81%AA%E3%81%84" class="missing" title="まだないページ">こちら</a></p>',
    "'''太''' ''斜'' ~~消~~ `''そのまま'' [[ある]]`" => '<p><strong>太</strong> <em>斜</em> <del>消</del> <code>&#039;&#039;そのまま&#039;&#039; [[ある]]</code></p>',
    "* a\n** b\n** c\n* d\n# e" => '<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul><ol><li>e</li></ol>',
    "** 深いところから\n* 浅いところへ" => '<ul><li><ul><li>深いところから</li></ul></li><li>浅いところへ</li></ul>',
    "||!名前||値||\n||a||<b>||" => '<div class="table" tabindex="0"><table><tr><th>名前</th><td>値</td></tr><tr><td>a</td><td>&lt;b&gt;</td></tr></table></div>',
    "```\n<script>\n== a ==\n```" => "<pre tabindex=\"0\"><code>&lt;script&gt;\n== a ==</code></pre>",
    '<script>alert(1)</script>' => '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    'https://example.com/?a=1&b=2。です' => '<p><a class="out" rel="nofollow noopener" href="https://example.com/?a=1&amp;b=2">https://example.com/?a=1&amp;b=2</a>。です</p>',
    "https://example.com/\x010\x02" => '<p><a class="out" rel="nofollow noopener" href="https://example.com/0">https://example.com/0</a></p>',
    '[[javascript:alert(1)]]' => '<p><a href="/page/javascript%3Aalert%281%29" class="missing" title="まだないページ">javascript:alert(1)</a></p>',
    '[[ある|`x`]]' => '<p><a href="/page/%E3%81%82%E3%82%8B"><code>x</code></a></p>',
    '[[a/../b]]' => '<p>[[a/../b]]</p>',
] as $from => $want) {
    same("書き方: $from", $markup->html((string) $from), $want);
}
same('目次', substr_count($markup->html("== a ==\n=== b ===\n== [[c]] =="), '<li class='), 3);
same('つながり', Markup::links("[[a]] [[ a ]] [[b|c]] `[[d]]`\n```\n[[e]]\n```\n[[f]]"), ['a', 'b', 'f']);
same('名前', array_map(Markup::title(...), ['　あ__い ', '', 'a#b', "a\n b", str_repeat('あ', 101)]), ['あ い', null, null, 'a b', null]);

// でたらめな文字を読ませても、知らないタグや属性は出てこない
mt_srand(2687);
$parts = ["'''", "''", '~~', '`', '[[', ']]', '|', '||', "\n", '* ', '## ', '== ', ' ==', '```', '<img src=x onerror=alert(1)>', '"', "'", 'https://', 'あ', '&', "\x01", "\x02", '0', '----', "\xff", '!', ' '];
$allowed = '/<\/?(?:p|br|strong|em|del|code|pre|ul|ol|li|h[234]|hr|table|tr|td|th|div|nav|b|a)(?: (?:href="(?:\/page\/[^"<>\/]*|#s\d+|https?:\/\/[^"<>]*)"|class="[a-z0-9]+"|id="s\d+"|title="まだないページ"|tabindex="0"|rel="nofollow noopener"|aria-label="目次"))*>/u';
for ($i = 0; $i < 20000; $i++) {
    $text = '';
    for ($j = mt_rand(1, 14); $j > 0; $j--) {
        $text .= $parts[array_rand($parts)];
    }
    $html = $markup->html($text);
    $rest = preg_replace($allowed, '', $html);
    if ($rest === null || preg_match('/[<>\x01\x02]/', $rest)) {
        same('でたらめ: ' . json_encode($text, JSON_INVALID_UTF8_SUBSTITUTE), $html, '');
        break;
    }
}

// ちがいから、前と後の両方を作り直せるか。数は、いちばん少ないか
for ($i = 0; $i < 3000; $i++) {
    $make = fn (): array => array_map(fn (): string => 'abc'[mt_rand(0, 2)], array_fill(0, mt_rand(1, 9), 0));
    [$a, $b] = [$make(), $make()];
    $diff = Diff::lines(implode("\n", $a), implode("\n", $b));
    $side = fn (string $mark): array => array_values(array_column(array_filter($diff, fn (array $l): bool => $l[0] === ' ' || $l[0] === $mark), 1));
    $common = array_fill(0, count($b) + 1, 0);
    foreach ($a as $x) {
        $last = $common;
        foreach ($b as $j => $y) {
            $common[$j + 1] = $x === $y ? $last[$j] + 1 : max($common[$j], $last[$j + 1]);
        }
    }
    if ($side('-') !== $a || $side('+') !== $b || count(array_filter($diff, fn (array $l): bool => $l[0] === ' ')) !== end($common)) {
        same('ちがい ' . implode($a) . ' → ' . implode($b), $diff, []);
        break;
    }
}

$store = new Store(':memory:');
$one = $store->save('猫', "猫は[[動物]]です。\nたぶん液体です。", 'a', '', 0);
$store->save('犬', '犬も[[動物]]です。100%', 'b', '', 0);
same('まだないページ', $store->wanted(), [['title' => '動物', 'count' => 2]]);
same('ここにつながる', $store->backlinks('動物'), ['犬', '猫']);
same('ひとりぼっち', $store->lonely(), ['犬', '猫']);
same('長い言葉で探す', array_column($store->search('液体です'), 'title'), ['猫']);
same('短い言葉で探す', array_column($store->search('犬'), 'title'), ['犬']);
same('記号で探す', [count($store->search('%')), count($store->search('_')), count($store->search('"OR" NEAR(')), count($store->search(' '))], [1, 0, 0, 0]);
same('同じ内容は、ふやさない', $store->save('猫', "猫は[[動物]]です。\nたぶん液体です。", 'a', '', $one), $one);
$two = $store->save('猫', '猫です。', 'c', '短くした', $one);
same('つながりも変わる', $store->backlinks('動物'), ['犬']);
try {
    $store->save('猫', '別の話', 'd', '', $one);
    same('ぶつかったら断る', false, true);
} catch (Conflict) {
}
same('断ったあとも、そのまま', $store->page('猫')['body'], '猫です。');

$app = new App($store, 'secret');
$get = fn (string $path, array $query = []): array => $app->handle('GET', $path, $query, []);
$post = fn (string $path, array $form): array => $app->handle('POST', $path, [], $form + ['token' => 'secret']);
$cat = Markup::url('猫');
same('番号', array_map(fn (string $p): int => $get($p)[0], ['/', $cat, "$cat/edit", "$cat/history", '/recent', '/all', '/wanted', '/lonely', '/page/%E9%B3%A5', '/page/a%5Bb', '/page/%FF', '/nothing', "$cat/revert"]), [303, 200, 200, 200, 200, 200, 200, 200, 404, 400, 400, 404, 405]);
same('名前をそろえる', $get('/page/a__b')[1]['Location'], '/page/a%20b');
same('合言葉がないと書けない', $app->handle('POST', "$cat/edit", [], ['body' => 'x'])[0], 403);
[$status, , $html] = $post("$cat/edit", ['body' => "ぶつかる\n</textarea><script>", 'base' => (string) $one]);
same('ぶつかっても、書いたものは残る', [$status, str_contains($html, "ぶつかる\n&lt;/textarea&gt;&lt;script&gt;</textarea>"), str_contains($html, "name=\"base\" value=\"$two\""), str_contains($html, '<del>- 猫です。</del>')], [409, true, true, true]);
same('元に戻す', [$post("$cat/revert", ['to' => (string) $one])[0], $store->page('猫')['body']], [303, "猫は[[動物]]です。\nたぶん液体です。"]);
same('ほかのページの版には戻せない', $post(Markup::url('犬', '/revert'), ['to' => (string) $one])[0], 404);
same('古い版と知らせる', str_contains($get($cat, ['id' => (string) $two])[2], '古い版です'), true);
$feed = $get('/feed.xml', ['base' => 'http://x.test']);
$xml = simplexml_load_string($feed[2]);
same('更新情報', [$feed[0], count($xml->entry), (string) $xml->entry[0]->title, str_starts_with((string) $xml->entry[0]->link['href'], 'http://x.test/page/%')], [200, count($store->recent()), '猫', true]);
same('どれかへ行く', in_array($get('/random')[1]['Location'], [$cat, Markup::url('犬')], true), true);
same('何もなければ、入口へ', (new App(new Store(':memory:'), 'x'))->handle('GET', '/random', [], [])[1]['Location'], '/');
same('変なもの', $get('/search', ['q' => ['a']])[0], 200);

echo $failed === 0 ? "全部通りました\n" : "{$failed} 個だめでした\n";
exit($failed === 0 ? 0 : 1);
