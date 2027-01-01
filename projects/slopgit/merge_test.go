package main

import (
	"fmt"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func save(t *testing.T, message string) {
	t.Helper()
	slop(t, "add", ".")
	slop(t, "commit", "-m", message)
}

// healthy は、本物の git に見せて、壊れていないか確かめる。
func healthy(t *testing.T) {
	t.Helper()
	git(t, "fsck", "--strict")
	if got := git(t, "status", "--porcelain"); got != "" {
		t.Fatalf("きれいなはずが:\n%s", got)
	}
}

func TestMerge(t *testing.T) {
	start(t)
	write(t, "メモ.txt", "1\n2\n3\n4\n5\n")
	write(t, "消す.txt", "いらない\n")
	save(t, "はじめ")
	slop(t, "checkout", "-b", "枝")
	write(t, "メモ.txt", "1\n2\n3\n4\n五\n")
	write(t, "新しい/卵.txt", "卵\n")
	save(t, "枝の分")
	slop(t, "checkout", "main")
	if got := slop(t, "merge", "main"); !strings.Contains(got, "もう入っています") {
		t.Fatal(got)
	}
	write(t, "メモ.txt", "一\n2\n3\n4\n5\n")
	if err := os.Remove("消す.txt"); err != nil {
		t.Fatal(err)
	}
	refuse(t, "消えてしまう", "merge", "枝")
	save(t, "本家の分")
	slop(t, "merge", "枝")
	if got := read(t, "メモ.txt"); got != "一\n2\n3\n4\n五\n" {
		t.Fatalf("まざっていない: %q", got)
	}
	if read(t, "新しい/卵.txt") != "卵\n" {
		t.Fatal("枝のファイルが来ていない")
	}
	if _, err := os.Stat("消す.txt"); err == nil {
		t.Fatal("消したファイルが戻ってきた")
	}
	healthy(t)
	if got := strings.Fields(git(t, "log", "-1", "--format=%P")); len(got) != 2 {
		t.Fatalf("親が 2 つのはずが %v", got)
	}
	if got := slop(t, "log", "--oneline"); strings.Count(got, "\n") != 4 {
		t.Fatalf("枝の履歴も出るはずが:\n%s", got)
	}
	// 枝を進めるだけで済むなら、コミットは増えない
	slop(t, "checkout", "枝")
	if got := slop(t, "merge", "main"); !strings.Contains(got, "進めました") {
		t.Fatal(got)
	}
	if git(t, "rev-parse", "枝") != git(t, "rev-parse", "main") {
		t.Fatal("同じところにいない")
	}
	healthy(t)
}

func clashing(t *testing.T) {
	t.Helper()
	start(t)
	write(t, "a.txt", "1\n2\n3\n")
	write(t, "b.txt", "消すか、直すか\n")
	save(t, "はじめ")
	slop(t, "checkout", "-b", "side")
	write(t, "a.txt", "1\nたぶん\n3\n")
	write(t, "b.txt", "直した\n")
	save(t, "side")
	slop(t, "checkout", "main")
	write(t, "a.txt", "1\n念のため\n3\n")
	if err := os.Remove("b.txt"); err != nil {
		t.Fatal(err)
	}
	save(t, "main")
	refuse(t, "a.txt\n  b.txt", "merge", "side")
}

func TestClash(t *testing.T) {
	clashing(t)
	if got, want := read(t, "a.txt"), "1\n<<<<<<< HEAD\n念のため\n=======\nたぶん\n>>>>>>> side\n3\n"; got != want {
		t.Fatalf("しるしが違う: %q", got)
	}
	if got := git(t, "status", "--porcelain"); got != "UU a.txt\nDU b.txt\n" {
		t.Fatalf("本物の git から見ると: %q", got)
	}
	if got := slop(t, "status"); !strings.Contains(got, "ぶつかった  a.txt") || !strings.Contains(got, "途中") {
		t.Fatal(got)
	}
	refuse(t, "ぶつかったまま", "commit")
	refuse(t, "途中", "checkout", "side")
	refuse(t, "途中", "merge", "side")
	write(t, "a.txt", "1\n念のため、たぶん\n3\n")
	slop(t, "add", ".")
	slop(t, "commit")
	healthy(t)
	if got := git(t, "log", "-1", "--format=%s"); got != "side をまとめる\n" {
		t.Fatal(got)
	}
	if got := strings.Fields(git(t, "log", "-1", "--format=%P")); len(got) != 2 {
		t.Fatalf("親が 2 つのはずが %v", got)
	}
}

func TestAbort(t *testing.T) {
	clashing(t)
	slop(t, "merge", "--abort")
	if got := read(t, "a.txt"); got != "1\n念のため\n3\n" {
		t.Fatalf("戻っていない: %q", got)
	}
	healthy(t)
	refuse(t, "途中のものはありません", "merge", "--abort")
}

// 途中から本物の git に替えても、逆でも、終わらせられる。
func TestHandOver(t *testing.T) {
	clashing(t)
	write(t, "a.txt", "決めた\n")
	git(t, "add", "-A")
	git(t, "-c", "user.name=本物", "-c", "user.email=real@example.com", "commit", "-q", "--no-edit")
	healthy(t)

	clashing(t)
	slop(t, "merge", "--abort")
	_ = exec.Command("git", "-c", "user.name=本物", "-c", "user.email=real@example.com", "merge", "-q", "side").Run()
	write(t, "a.txt", "決めた\n")
	slop(t, "add", ".")
	slop(t, "commit", "-m", "slopgit で終わらせた")
	healthy(t)
	if got := strings.Fields(git(t, "log", "-1", "--format=%P")); len(got) != 2 {
		t.Fatalf("親が 2 つのはずが %v", got)
	}
}

func TestPickAndRevert(t *testing.T) {
	start(t)
	write(t, "a.txt", "1\n2\n3\n4\n5\n")
	save(t, "はじめ")
	slop(t, "checkout", "-b", "side")
	write(t, "いらない.txt", "x\n")
	save(t, "いらない")
	write(t, "a.txt", "1\n2\n3\n4\n五\n")
	t.Setenv("GIT_AUTHOR_NAME", "別の人")
	save(t, "これだけほしい")
	t.Setenv("GIT_AUTHOR_NAME", "試す人")
	slop(t, "checkout", "main")
	write(t, "a.txt", "一\n2\n3\n4\n5\n")
	save(t, "本家")
	slop(t, "cherry-pick", "side")
	if got := read(t, "a.txt"); got != "一\n2\n3\n4\n五\n" {
		t.Fatalf("%q", got)
	}
	if _, err := os.Stat("いらない.txt"); err == nil {
		t.Fatal("頼んでいないものまで来た")
	}
	if got := git(t, "log", "-1", "--format=%an/%cn/%s"); got != "別の人/試す人/これだけほしい\n" {
		t.Fatal(got)
	}
	refuse(t, "前と同じ", "cherry-pick", "side")
	slop(t, "revert", "HEAD~1")
	if got := read(t, "a.txt"); got != "1\n2\n3\n4\n五\n" {
		t.Fatalf("%q", got)
	}
	slop(t, "revert", "HEAD")
	if got := read(t, "a.txt"); got != "一\n2\n3\n4\n五\n" {
		t.Fatalf("%q", got)
	}
	healthy(t)
}

// でたらめな 2 つの枝を、本物の git と同じようにまとめられるか。
func TestMergeMatchesRealGit(t *testing.T) {
	dice := rand.New(rand.NewSource(2))
	clean := 0
	for round := range 40 {
		start(t)
		all := map[string][]string{}
		for f := range 5 {
			for i := range 30 {
				all[fmt.Sprintf("d%d/%d.txt", f%2, f)] = append(all[fmt.Sprintf("d%d/%d.txt", f%2, f)], fmt.Sprintf("%d の %d 行目\n", f, i))
			}
		}
		put := func(tag string, edits int) {
			for f, was := range all {
				text := append([]string(nil), was...)
				if tag != "" && dice.Intn(12) == 0 {
					_ = os.Remove(f)
					continue
				}
				for range dice.Intn(edits + 1) {
					i := dice.Intn(len(text))
					switch dice.Intn(3) {
					case 0:
						text[i] = ""
					case 1:
						text[i] += tag + " が足した\n"
					case 2:
						text[i] = tag + " が変えた\n"
					}
				}
				write(t, f, strings.Join(text, ""))
			}
			write(t, tag+".txt", tag+"\n")
			save(t, tag+"の分")
		}
		put("", 0)
		slop(t, "checkout", "-b", "side")
		put("枝", 1+round%3)
		slop(t, "checkout", "main")
		put("本家", 1+round%3)

		real := t.TempDir()
		git(t, "clone", "-q", ".", real)
		// 名前の変更までは追わないので、本物にもやめてもらう
		err := exec.Command("git", "-C", real, "-c", "user.name=a", "-c", "user.email=a@example.com", "merge", "-q", "-Xno-renames", "origin/side").Run()
		mine := run([]string{"merge", "side"}, &strings.Builder{})
		if (err == nil) != (mine == nil) {
			t.Fatalf("%d 回目: 本物は %v、こちらは %v", round, err, mine)
		}
		if mine != nil {
			continue
		}
		clean++
		if got, want := git(t, "rev-parse", "HEAD^{tree}"), git(t, "-C", real, "rev-parse", "HEAD^{tree}"); got != want {
			t.Fatalf("%d 回目: できたものが違う", round)
		}
		healthy(t)
	}
	if clean < 5 || clean > 35 {
		t.Fatalf("きれいにまとまったのが %d 回では、試したことにならない", clean)
	}
}

func TestReadsPacks(t *testing.T) {
	start(t)
	text := ""
	for i := range 30 {
		text += fmt.Sprintf("%d 行目の、だいたい同じ文章\n", i)
		write(t, "a.txt", text)
		save(t, fmt.Sprintf("%d 回目", i))
	}
	git(t, "-c", "user.name=a", "-c", "user.email=a@example.com", "tag", "-a", "説明つき", "-m", "説明", "HEAD~3")
	slop(t, "checkout", "-b", "side")
	before := slop(t, "log")
	first := git(t, "rev-parse", "HEAD")
	git(t, "gc", "-q", "--aggressive", "--prune=now")
	if loose, _ := filepath.Glob(".git/objects/??/*"); len(loose) > 0 {
		t.Fatalf("ばらのまま残っている: %v", loose)
	}
	if got := slop(t, "log"); got != before {
		t.Fatal("まとめたら、履歴が変わった")
	}
	if got := slop(t, "show", first[:9]); !strings.Contains(got, "+29 行目") {
		t.Fatal(got)
	}
	if got := slop(t, "log", "--oneline", "-n", "4"); !strings.Contains(got, "(説明つき) 26 回目") {
		t.Fatal(got)
	}
	slop(t, "checkout", "説明つき")
	slop(t, "checkout", "main")
	write(t, "b.txt", "続き\n")
	save(t, "続き")
	healthy(t)

	// どこを壊されても、違う中身を返したり、落ちたりしない
	pack, _ := filepath.Glob(".git/objects/pack/*.pack")
	good := []byte(read(t, pack[0]))
	if err := os.Chmod(pack[0], 0o644); err != nil {
		t.Fatal(err)
	}
	dice := rand.New(rand.NewSource(3))
	want := slop(t, "show", "HEAD~20")
	said := 0
	for range 300 {
		bad := append([]byte(nil), good...)
		bad[12+dice.Intn(len(bad)-32)] ^= byte(1 + dice.Intn(255))
		write(t, pack[0], string(bad))
		var out strings.Builder
		if err := run([]string{"show", "HEAD~20"}, &out); err != nil {
			said++
		} else if out.String() != want {
			t.Fatalf("壊れているのに、違う中身を返した:\n%s", out.String())
		}
	}
	if said == 0 {
		t.Fatal("一度も気づかなかった")
	}
}

func TestShallow(t *testing.T) {
	dir := start(t)
	for i := range 4 {
		write(t, "a.txt", strings.Repeat("x\n", i+1))
		save(t, fmt.Sprint(i))
	}
	near := t.TempDir()
	git(t, "clone", "-q", "--depth=2", "file://"+dir, near)
	t.Chdir(near)
	if got := slop(t, "log", "--oneline"); strings.Count(got, "\n") != 2 {
		t.Fatalf("持っている分だけのはずが:\n%s", got)
	}
}
