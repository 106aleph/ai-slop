package main

import (
	"bytes"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func start(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Chdir(dir)
	t.Setenv("GIT_AUTHOR_NAME", "試す人")
	t.Setenv("GIT_AUTHOR_EMAIL", "test@example.com")
	t.Setenv("GIT_CONFIG_GLOBAL", "/dev/null")
	slop(t, "init")
	return dir
}

func slop(t *testing.T, args ...string) string {
	t.Helper()
	var out bytes.Buffer
	if err := run(args, &out); err != nil {
		t.Fatalf("slopgit %v: %v", args, err)
	}
	return out.String()
}

func refuse(t *testing.T, want string, args ...string) {
	t.Helper()
	if err := run(args, &bytes.Buffer{}); err == nil || !strings.Contains(err.Error(), want) {
		t.Fatalf("slopgit %v: %q と断るはずが %v", args, want, err)
	}
}

// git は本物のほう。答え合わせに使う。
func git(t *testing.T, args ...string) string {
	t.Helper()
	out, err := exec.Command("git", args...).CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return string(out)
}

func write(t *testing.T, name, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(name, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, name string) string {
	t.Helper()
	data, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestHash(t *testing.T) {
	// git hash-object が空のファイルに付ける、有名な名前
	if hash, _ := HashObject("blob", nil); hash != "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391" {
		t.Fatal(hash)
	}
}

func TestRealGitCanReadIt(t *testing.T) {
	start(t)
	write(t, "a.txt", "卵\n")
	write(t, "a/b/深い.txt", "牛乳\n")
	write(t, "a-b", "並び順のひっかけ\n")
	write(t, "run.sh", "#!/bin/sh\n")
	if err := os.Chmod("run.sh", 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("a.txt", "link"); err != nil {
		t.Fatal(err)
	}
	slop(t, "add", ".")
	slop(t, "commit", "-m", "最初\n\n詳しい話")
	if out := git(t, "fsck", "--strict"); strings.Contains(out, "error") {
		t.Fatal(out)
	}
	if out := git(t, "status", "--porcelain"); out != "" {
		t.Fatalf("本物の git から見ると変わっている: %s", out)
	}
	if out := git(t, "log", "--format=%an <%ae>|%s|%b"); out != "試す人 <test@example.com>|最初|詳しい話\n\n" {
		t.Fatalf("%q", out)
	}
	// 同じ中身なら、tree の名前も本物と同じになる
	tree := git(t, "write-tree")
	if got := git(t, "rev-parse", "HEAD^{tree}"); got != tree {
		t.Fatalf("%s と %s", got, tree)
	}
}

func TestCanReadRealGit(t *testing.T) {
	dir := start(t)
	write(t, "a/b.txt", "1\n")
	git(t, "add", ".")
	git(t, "-c", "user.name=本物", "-c", "user.email=x@example.com", "commit", "-qm", "本物が書いた")
	if out := slop(t, "log"); !strings.Contains(out, "本物が書いた") || !strings.Contains(out, "試す人 <test@example.com>") {
		t.Fatal(out)
	}
	if out := slop(t, "status"); !strings.Contains(out, "何も変わっていません") {
		t.Fatal(out)
	}
	write(t, "a/b.txt", "2\n")
	slop(t, "add", dir)
	slop(t, "commit", "-m", "続き")
	if out := git(t, "log", "--format=%s"); out != "続き\n本物が書いた\n" {
		t.Fatalf("%q", out)
	}
}

func TestStatus(t *testing.T) {
	start(t)
	write(t, ".gitignore", "*.log\n/build/\n!keep.log\n")
	for _, name := range []string{"変える", "消す", "そのまま"} {
		write(t, name, "1\n")
	}
	slop(t, "add", ".")
	slop(t, "commit", "-m", "1")
	write(t, "変える", "2\n")
	_ = os.Remove("消す")
	write(t, "新しい", "")
	write(t, "x.log", "")
	write(t, "sub/keep.log", "")
	write(t, "build/out", "")
	out := slop(t, "status")
	for _, want := range []string{"変えた  変える", "消した  消す", "新しい  新しい", "新しい  sub/keep.log"} {
		if !strings.Contains(out, want) {
			t.Errorf("%q がない:\n%s", want, out)
		}
	}
	if strings.Contains(out, "x.log") || strings.Contains(out, "build") || strings.Contains(out, "そのまま") {
		t.Error(out)
	}
	slop(t, "add", ".")
	if out := git(t, "-c", "core.quotepath=off", "status", "--porcelain"); !strings.Contains(out, "M  変える") || !strings.Contains(out, "D  消す") || strings.Contains(out, "??") {
		t.Error(out)
	}
}

func TestBranchAndCheckout(t *testing.T) {
	start(t)
	refuse(t, "まだコミットがない", "branch", "x")
	write(t, "a", "main\n")
	slop(t, "add", "a")
	slop(t, "commit", "-m", "1")
	slop(t, "checkout", "-b", "feat/枝")
	write(t, "dir/b", "枝\n")
	_ = os.Remove("a")
	slop(t, "add", ".")
	slop(t, "commit", "-m", "2")
	slop(t, "checkout", "main")
	if read(t, "a") != "main\n" {
		t.Error("戻っていない")
	}
	if _, err := os.Stat("dir"); err == nil {
		t.Error("空のフォルダが残っている")
	}
	write(t, "dir/b", "大事なメモ\n")
	refuse(t, "上書きしてしまう", "checkout", "feat/枝")
	if read(t, "dir/b") != "大事なメモ\n" {
		t.Error("断ったのに消えた")
	}
	_ = os.RemoveAll("dir")
	write(t, "a", "書きかけ\n")
	refuse(t, "変更が消えてしまう", "checkout", "feat/枝")
	write(t, "a", "main\n")
	slop(t, "checkout", "feat/枝")
	if out := git(t, "status", "--porcelain"); out != "" {
		t.Error(out)
	}
	if out := slop(t, "branch"); out != "* feat/枝\n  main\n" {
		t.Errorf("%q", out)
	}
	refuse(t, "今いるブランチ", "branch", "-d", "feat/枝")
	refuse(t, "付けられません", "branch", "../../外")
	slop(t, "checkout", "HEAD~1")
	if out := slop(t, "status"); !strings.Contains(out, "どのブランチにもいません") {
		t.Error(out)
	}
	refuse(t, "より前はありません", "checkout", "HEAD~1")
}

func TestNothingToCommit(t *testing.T) {
	start(t)
	refuse(t, "コミットするものがありません", "commit", "-m", "空")
	write(t, "a", "")
	slop(t, "add", "a")
	refuse(t, "メッセージがありません", "commit", "-m", " ")
	slop(t, "commit", "-m", "1")
	refuse(t, "前と同じ", "commit", "-m", "2")
	refuse(t, "外です", "add", "../")
	refuse(t, "見つからない", "add", "ない")
	refuse(t, "見つかりません", "show", "ない")
}

func TestBroken(t *testing.T) {
	start(t)
	write(t, "a", "大事\n")
	slop(t, "add", "a")
	slop(t, "commit", "-m", "1")
	hash, _ := HashObject("blob", []byte("大事\n"))
	other, _ := HashObject("blob", []byte("偽物\n"))
	r, _ := Open(".")
	if _, err := r.Write("blob", []byte("偽物\n")); err != nil {
		t.Fatal(err)
	}
	at := func(h string) string { return filepath.Join(r.Dir, "objects", h[:2], h[2:]) }
	if err := os.Rename(at(other), at(hash)); err != nil {
		t.Fatal(err)
	}
	refuse(t, "名前と合いません", "cat-file", hash)
	// 外に書き出そうとする tree は、読む前に断る
	for _, name := range []string{"..", ".git", ".GIT", "a/b"} {
		data, _ := EncodeTree([]Entry{{"100644", name, hash}})
		if _, err := DecodeTree(data); err == nil {
			t.Errorf("%q を受け取った", name)
		}
	}
}

// 出した差分を patch コマンドに渡して、本当に同じファイルになるか確かめる。
func TestDiffWorksWithPatch(t *testing.T) {
	if _, err := exec.LookPath("patch"); err != nil {
		t.Skip("patch がない")
	}
	t.Chdir(t.TempDir())
	dice := rand.New(rand.NewSource(1))
	words := []string{"卵\n", "牛乳\n", "パン\n", "\n", "念のため\n"}
	text := func() string {
		var s strings.Builder
		for range dice.Intn(40) {
			s.WriteString(words[dice.Intn(len(words))])
		}
		if dice.Intn(3) == 0 {
			s.WriteString("改行なし")
		}
		return s.String()
	}
	for i := range 200 {
		before := text()
		after := before
		if i%4 == 0 {
			after = text()
		} else if lines := strings.SplitAfter(before, "\n"); len(lines) > 2 {
			lines[dice.Intn(len(lines)-1)] = "変えた\n"
			lines[dice.Intn(len(lines)-1)] = ""
			after = strings.Join(lines, "")
		}
		if before == after || before == "" || after == "" {
			continue
		}
		write(t, "f", before)
		cmd := exec.Command("patch", "-s", "-p1", "--no-backup-if-mismatch", "--fuzz=0")
		patch := Unified("f", before, after, false, false)
		cmd.Stdin = strings.NewReader(patch)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v\n%s\n%s", err, out, patch)
		}
		if got := read(t, "f"); got != after {
			t.Fatalf("違う: %q と %q\n%s", got, after, patch)
		}
	}
}

func TestTagsMatchRealGit(t *testing.T) {
	start(t)
	write(t, "a.txt", "1\n")
	slop(t, "add", ".")
	slop(t, "commit", "-m", "1 つ目\n\nくわしい話")
	slop(t, "tag", "v1")
	write(t, "a.txt", "2\n")
	slop(t, "add", ".")
	slop(t, "commit", "-m", "2 つ目")
	slop(t, "tag", "版/古い", "HEAD~1")
	if got, want := slop(t, "tag"), git(t, "-c", "core.quotepath=off", "tag"); got != want {
		t.Fatalf("タグの一覧が git と違う:\n%s\n%s", got, want)
	}
	if got := slop(t, "log", "--oneline"); !strings.Contains(got, " (v1, 版/古い) 1 つ目\n") || strings.Count(got, "\n") != 2 {
		t.Fatalf("1 行ずつになっていない:\n%s", got)
	}
	refuse(t, "もうあります", "tag", "v1")
	refuse(t, "付けられません", "tag", "だめ~")
	git(t, "pack-refs", "--all")
	if got := slop(t, "tag"); got != "v1\n版/古い\n" {
		t.Fatalf("まとめたあとの一覧: %q", got)
	}
	slop(t, "tag", "v2")
	slop(t, "tag", "-d", "v2")
	refuse(t, "ありません", "tag", "-d", "v2")
}
