<?php

declare(strict_types=1);

namespace Slopwiki;

use PDO;

/** ほかの人が先に書きかえていた */
final class Conflict extends \RuntimeException
{
}

/** ページと、その履歴を SQLite にしまう。履歴は消さない。 */
final class Store
{
    private PDO $db;

    public function __construct(string $file)
    {
        $this->db = new PDO("sqlite:$file", options: [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $this->db->exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON');
        $this->db->exec(<<<'SQL'
            CREATE TABLE IF NOT EXISTS revisions (
              id INTEGER PRIMARY KEY,
              title TEXT NOT NULL,
              body TEXT NOT NULL,
              author TEXT NOT NULL,
              note TEXT NOT NULL,
              created INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS revisions_title ON revisions (title, id);
            CREATE TABLE IF NOT EXISTS pages (
              title TEXT PRIMARY KEY,
              revision INTEGER NOT NULL REFERENCES revisions (id)
            );
            CREATE TABLE IF NOT EXISTS links (
              source TEXT NOT NULL,
              target TEXT NOT NULL,
              PRIMARY KEY (source, target)
            ) WITHOUT ROWID;
            CREATE INDEX IF NOT EXISTS links_target ON links (target);
            -- 日本語は単語で区切れないので、3 文字ずつで探す
            CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5 (title, body, tokenize = 'trigram');
            SQL);
    }

    /** @return list<array<string, mixed>> */
    private function all(string $sql, mixed ...$values): array
    {
        $query = $this->db->prepare($sql);
        $query->execute($values);

        return $query->fetchAll();
    }

    /** @return array<string, mixed>|null */
    public function page(string $title): ?array
    {
        return $this->all('SELECT r.* FROM pages p JOIN revisions r ON r.id = p.revision WHERE p.title = ?', $title)[0] ?? null;
    }

    /** @return array<string, mixed>|null */
    public function revision(int $id): ?array
    {
        return $this->all('SELECT * FROM revisions WHERE id = ?', $id)[0] ?? null;
    }

    /**
     * 書きこむ。$base は、書き始めたときに見ていた版（新しいページなら 0）。
     * そのあとで別の人が書いていたら、上書きせずに断る。
     */
    public function save(string $title, string $body, string $author, string $note, int $base): int
    {
        // 読んでから書くまでの間に割りこまれないように、先に書く権利を取る
        $this->db->exec('BEGIN IMMEDIATE');
        try {
            $now = $this->page($title);
            if (($now['id'] ?? 0) !== $base) {
                throw new Conflict('書いている間に、ほかの人が書きかえました');
            }
            if ($now !== null && $now['body'] === $body) {
                $this->db->exec('ROLLBACK');

                return $now['id'];
            }
            $this->all('INSERT INTO revisions (title, body, author, note, created) VALUES (?, ?, ?, ?, ?)', $title, $body, $author, $note, time());
            $id = (int) $this->db->lastInsertId();
            $this->all('INSERT INTO pages VALUES (?, ?) ON CONFLICT (title) DO UPDATE SET revision = excluded.revision', $title, $id);
            $this->all('DELETE FROM links WHERE source = ?', $title);
            foreach (Markup::links($body) as $target) {
                $this->all('INSERT OR IGNORE INTO links VALUES (?, ?)', $title, $target);
            }
            $this->all('DELETE FROM search WHERE title = ?', $title);
            $this->all('INSERT INTO search VALUES (?, ?)', $title, $body);
            $this->db->exec('COMMIT');

            return $id;
        } catch (\Throwable $e) {
            $this->db->exec('ROLLBACK');
            throw $e;
        }
    }

    /** @return list<array<string, mixed>> */
    public function history(string $title): array
    {
        return $this->all('SELECT id, title, author, note, created, length(body) AS size FROM revisions WHERE title = ? ORDER BY id DESC LIMIT 200', $title);
    }

    /** @return list<array<string, mixed>> */
    public function recent(int $count = 50): array
    {
        return $this->all('SELECT id, title, author, note, created, length(body) AS size FROM revisions ORDER BY id DESC LIMIT ?', $count);
    }

    /** @return list<string> */
    public function titles(): array
    {
        return array_column($this->all('SELECT title FROM pages ORDER BY title'), 'title');
    }

    /** このページへつながっているページ @return list<string> */
    public function backlinks(string $title): array
    {
        return array_column($this->all('SELECT source FROM links WHERE target = ? ORDER BY source', $title), 'source');
    }

    /** つながっているのに、まだないページと、その数 @return list<array<string, mixed>> */
    public function wanted(): array
    {
        return $this->all('SELECT target AS title, count(*) AS count FROM links WHERE target NOT IN (SELECT title FROM pages) GROUP BY target ORDER BY count DESC, target LIMIT 100');
    }

    /** どこからもつながっていないページ @return list<string> */
    public function lonely(): array
    {
        return array_column($this->all('SELECT title FROM pages WHERE title NOT IN (SELECT target FROM links WHERE source <> target) ORDER BY title'), 'title');
    }

    /** @return list<array<string, mixed>> 題と、前後を切り取った本文 */
    public function search(string $text): array
    {
        $words = preg_split('/\s+/u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        if ($words === []) {
            return [];
        }
        // 3 文字に足りない言葉があると索引が使えないので、そのときは全部見る
        if (min(array_map(mb_strlen(...), $words)) >= 3) {
            $query = implode(' ', array_map(fn (string $w): string => '"' . str_replace('"', '""', $w) . '"', $words));
            $found = $this->all('SELECT title, body FROM search WHERE search MATCH ? ORDER BY bm25(search, 10, 1) LIMIT 50', $query);
        } else {
            $one = "(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')";
            $values = [];
            foreach ($words as $w) {
                $like = '%' . addcslashes($w, '%_\\') . '%';
                array_push($values, $like, $like);
            }
            $found = $this->all('SELECT title, body FROM search WHERE ' . implode(' AND ', array_fill(0, count($words), $one)) . ' ORDER BY title LIMIT 50', ...$values);
        }

        return array_map(function (array $page) use ($words): array {
            $at = mb_stripos($page['body'], $words[0]);
            $from = max(0, ($at === false ? 0 : $at) - 30);

            return ['title' => $page['title'], 'part' => ($from > 0 ? '…' : '') . mb_substr($page['body'], $from, 120)];
        }, $found);
    }
}
