<?php

declare(strict_types=1);

namespace Slopwiki;

/** 2 つの文章のちがいを、行ごとに出す。Myers の方法。 */
final class Diff
{
    /** @return list<array{string, string}> ' '（同じ）、'-'（消えた）、'+'（ふえた）と、その行 */
    public static function lines(string $old, string $new): array
    {
        $a = explode("\n", $old);
        $b = explode("\n", $new);
        $head = [];
        while ($a !== [] && $b !== [] && $a[0] === $b[0]) {
            $head[] = [' ', array_shift($a)];
            array_shift($b);
        }
        $tail = [];
        while ($a !== [] && $b !== [] && end($a) === end($b)) {
            $tail[] = [' ', array_pop($a)];
            array_pop($b);
        }

        return [...$head, ...self::middle($a, $b), ...array_reverse($tail)];
    }

    /**
     * 書きかえた 1 行を、同じところと変わったところに切る。似ていなければ null。
     *
     * @return array{list<string>, list<string>}|null 前と後。偶数番目が同じところ、奇数番目が変わったところ
     */
    public static function words(string $old, string $new): ?array
    {
        if (max(mb_strlen($old), mb_strlen($new)) > 400) {
            return null;
        }
        $letters = self::lines(implode("\n", mb_str_split($old)), implode("\n", mb_str_split($new)));
        $same = count(array_filter($letters, fn (array $l): bool => $l[0] === ' '));
        if ($same * 2 < max(mb_strlen($old), mb_strlen($new))) {
            return null;
        }
        $side = function (string $mark) use ($letters): array {
            $parts = [''];
            foreach ($letters as [$m, $letter]) {
                if ($m === ' ' || $m === $mark) {
                    if ((count($parts) % 2 === 1) !== ($m === ' ')) {
                        $parts[] = '';
                    }
                    $parts[count($parts) - 1] .= $letter;
                }
            }

            return $parts;
        };

        return [$side('-'), $side('+')];
    }

    /**
     * @param list<string> $a
     * @param list<string> $b
     * @return list<array{string, string}>
     */
    private static function middle(array $a, array $b): array
    {
        [$n, $m] = [count($a), count($b)];
        $all = [...array_map(fn (string $x): array => ['-', $x], $a), ...array_map(fn (string $x): array => ['+', $x], $b)];
        if ($n === 0 || $m === 0) {
            return $all;
        }
        $far = [1 => 0];
        $steps = [];
        for ($d = 0; $d <= $n + $m; $d++) {
            // ちがいが多すぎるときは、全部入れかえたことにする
            if ($d > 1000) {
                return $all;
            }
            $steps[] = $far;
            for ($k = -$d; $k <= $d; $k += 2) {
                $down = $k === -$d || ($k !== $d && $far[$k - 1] < $far[$k + 1]);
                $x = $down ? $far[$k + 1] : $far[$k - 1] + 1;
                while ($x < $n && $x - $k < $m && $a[$x] === $b[$x - $k]) {
                    $x++;
                }
                $far[$k] = $x;
                if ($x >= $n && $x - $k >= $m) {
                    break 2;
                }
            }
        }
        // 来た道を、後ろからたどる
        $out = [];
        [$x, $y] = [$n, $m];
        for ($d = count($steps) - 1; $d >= 0; $d--) {
            $far = $steps[$d];
            $k = $x - $y;
            $from = $k === -$d || ($k !== $d && $far[$k - 1] < $far[$k + 1]) ? $k + 1 : $k - 1;
            [$px, $py] = [$far[$from] ?? 0, ($far[$from] ?? 0) - $from];
            while ($x > max($px, 0) && $y > max($py, 0)) {
                $out[] = [' ', $a[--$x]];
                $y--;
            }
            if ($d > 0) {
                $out[] = $from === $k + 1 ? ['+', $b[--$y]] : ['-', $a[--$x]];
            }
        }

        return array_reverse($out);
    }
}
