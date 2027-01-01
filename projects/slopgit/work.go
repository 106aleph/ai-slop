package main

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// ignored は .gitignore の簡単なもの（名前、*、末尾の /、先頭の /、! での打ち消し）がわかる。
type ignored []string

func (r *Repo) ignores() ignored {
	data, _ := os.ReadFile(filepath.Join(r.Work, ".gitignore"))
	var rules ignored
	for _, line := range strings.Split(string(data), "\n") {
		if line = strings.TrimRight(line, " \r"); line != "" && !strings.HasPrefix(line, "#") {
			rules = append(rules, line)
		}
	}
	return rules
}

func (g ignored) match(name string, dir bool) bool {
	hit := false
	for _, rule := range g {
		rule, not := strings.CutPrefix(rule, "!")
		rule, onlyDir := strings.CutSuffix(rule, "/")
		if onlyDir && !dir {
			continue
		}
		target := name
		if strings.Contains(rule, "/") {
			rule = strings.TrimPrefix(rule, "/")
		} else {
			target = path.Base(name)
		}
		if ok, _ := path.Match(rule, target); ok {
			hit = !not
		}
	}
	return hit
}

// files は作業フォルダのファイルを全部集める。tracked のものは、無視の決まりより強い。
func (r *Repo) files(tracked Index) (map[string]os.FileInfo, error) {
	rules := r.ignores()
	found := map[string]os.FileInfo{}
	err := filepath.WalkDir(r.Work, func(full string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(r.Work, full)
		if err != nil || rel == "." {
			return err
		}
		name := filepath.ToSlash(rel)
		if d.IsDir() {
			inside := sort.Search(len(tracked), func(i int) bool { return tracked[i].Path >= name+"/" })
			has := inside < len(tracked) && strings.HasPrefix(tracked[inside].Path, name+"/")
			if d.Name() == ".git" || (rules.match(name, true) && !has) {
				return filepath.SkipDir
			}
			// 中に別のリポジトリがあれば、入らない
			if _, err := os.Stat(filepath.Join(full, ".git")); err == nil {
				return filepath.SkipDir
			}
			return nil
		}
		if tracked.find(name) < 0 && r.hidden(rules, name) {
			return nil
		}
		info, err := d.Info()
		if err == nil && (info.Mode().IsRegular() || info.Mode()&os.ModeSymlink != 0) {
			found[name] = info
		}
		return err
	})
	return found, err
}

func (r *Repo) hidden(rules ignored, name string) bool {
	for dir := path.Dir(name); dir != "."; dir = path.Dir(dir) {
		if rules.match(dir, true) {
			return true
		}
	}
	return rules.match(name, false)
}

// Add は、ファイルかフォルダを次のコミットに入れる。消えたファイルは、消えたことを入れる。
func (r *Repo) Add(names []string) error {
	x, err := r.ReadIndex()
	if err != nil {
		return err
	}
	files, err := r.files(x)
	if err != nil {
		return err
	}
	for _, name := range names {
		full, err := filepath.Abs(name)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(r.Work, full)
		if err != nil || rel == ".." || strings.HasPrefix(rel, "../") {
			return fmt.Errorf("%s はこのリポジトリの外です", name)
		}
		rel = filepath.ToSlash(rel)
		under := func(p string) bool { return rel == "." || p == rel || strings.HasPrefix(p, rel+"/") }
		hit := false
		for p, info := range files {
			if !under(p) {
				continue
			}
			hit = true
			data, err := contents(filepath.Join(r.Work, filepath.FromSlash(p)), info)
			if err != nil {
				return err
			}
			hash, err := r.Write("blob", data)
			if err != nil {
				return err
			}
			x.put(stage(p, info, hash))
		}
		for _, s := range append(Index(nil), x...) {
			if _, here := files[s.Path]; under(s.Path) && !here {
				hit = true
				x.remove(s.Path)
			}
		}
		if !hit && rel != "." {
			return fmt.Errorf("%s は見つからないか、.gitignore で外しています", name)
		}
	}
	return r.WriteIndex(x)
}

func (r *Repo) headFiles() (map[string]Entry, error) {
	_, hash, err := r.Head()
	if err != nil {
		return nil, err
	}
	return r.filesOf(hash)
}

// Change は 1 つのファイルの変化。Kind は A（足した）、M（変えた）、D（消した）、?（まだ足していない）、U（ぶつかっている）。
type Change struct {
	Kind byte
	Path string
}

// Status は、次のコミットに入るものと、まだ入らないものを分けて返す。
func (r *Repo) Status() (staged, unstaged []Change, err error) {
	x, err := r.ReadIndex()
	if err != nil {
		return nil, nil, err
	}
	head, err := r.headFiles()
	if err != nil {
		return nil, nil, err
	}
	files, err := r.files(x)
	if err != nil {
		return nil, nil, err
	}
	for i, s := range x {
		if s.Side > 0 {
			if i == x.find(s.Path) {
				unstaged = append(unstaged, Change{'U', s.Path})
			}
			continue
		}
		old, was := head[s.Path]
		switch {
		case !was:
			staged = append(staged, Change{'A', s.Path})
		case old.Hash != s.Hash || old.Mode != s.mode():
			staged = append(staged, Change{'M', s.Path})
		}
		info, here := files[s.Path]
		if !here {
			unstaged = append(unstaged, Change{'D', s.Path})
			continue
		}
		data, err := contents(filepath.Join(r.Work, s.Path), info)
		if err != nil {
			return nil, nil, err
		}
		if hash, _ := HashObject("blob", data); hash != s.Hash || modeOf(info) != s.Stat[6] {
			unstaged = append(unstaged, Change{'M', s.Path})
		}
	}
	for p := range head {
		if x.find(p) < 0 {
			staged = append(staged, Change{'D', p})
		}
	}
	for p := range files {
		if x.find(p) < 0 {
			unstaged = append(unstaged, Change{'?', p})
		}
	}
	byPath := func(c []Change) { sort.Slice(c, func(i, j int) bool { return c[i].Path < c[j].Path }) }
	byPath(staged)
	byPath(unstaged)
	return staged, unstaged, nil
}

func env(names ...string) string {
	for _, name := range names {
		if v := os.Getenv(name); v != "" {
			return strings.NewReplacer("\n", "", "<", "", ">", "").Replace(v)
		}
	}
	return ""
}

var errSame = errors.New("前と同じなので、コミットするものがありません")

// Commit は index を tree にして、今のブランチを進める。まとめている途中なら、それを終わらせる。
func (r *Repo) Commit(message string, now time.Time) (string, error) {
	busy := r.busy()
	if strings.TrimSpace(message) == "" && busy != "" {
		message = r.note("MERGE_MSG")
	}
	if strings.TrimSpace(message) == "" {
		return "", errors.New("メッセージがありません（-m で書いてください）")
	}
	x, err := r.ReadIndex()
	if err != nil {
		return "", err
	}
	for _, s := range x {
		if s.Side > 0 {
			return "", fmt.Errorf("%s がぶつかったままです（直したら slopgit add）", s.Path)
		}
	}
	tree, err := r.TreeOf(x)
	if err != nil {
		return "", err
	}
	_, parent, err := r.Head()
	if err != nil {
		return "", err
	}
	who := fmt.Sprintf("%s <%s> %d %s", orElse(env("GIT_AUTHOR_NAME", "USER"), "slop"), orElse(env("GIT_AUTHOR_EMAIL"), "slop@localhost"), now.Unix(), now.Format("-0700"))
	c := Commit{Tree: tree, Author: who, Committer: who, Message: strings.TrimRight(message, "\n") + "\n"}
	if parent != "" {
		old, err := r.ReadCommit(parent)
		if err != nil {
			return "", err
		}
		if old.Tree == tree && busy != "MERGE_HEAD" {
			return "", errSame
		}
		c.Parents = []string{parent}
	} else if len(x) == 0 {
		return "", errors.New("コミットするものがありません（slopgit add で足してください）")
	}
	switch busy {
	case "MERGE_HEAD":
		c.Parents = append(c.Parents, strings.Fields(r.note(busy))...)
	case "CHERRY_PICK_HEAD":
		// 書いた人は、元のまま残す
		from, err := r.ReadCommit(r.note(busy))
		if err != nil {
			return "", err
		}
		c.Author = from.Author
	}
	hash, err := r.Write("commit", c.encode())
	if err != nil {
		return "", err
	}
	if err := r.moveHead(hash); err != nil {
		return "", err
	}
	return hash, r.settle()
}

func orElse(a, b string) string {
	if a == "" {
		return b
	}
	return a
}

// Checkout は、作業フォルダを name の中身に替える。まだコミットしていない変更があれば、何も触らずに断る。
func (r *Repo) Checkout(name string) error {
	if r.busy() != "" {
		return errBusy
	}
	hash, err := r.Resolve(name)
	if err != nil {
		return err
	}
	want, err := r.filesOf(hash)
	if err != nil {
		return err
	}
	if err := r.guard(want); err != nil {
		return err
	}
	if err := r.place(want, false); err != nil {
		return err
	}
	head := hash + "\n"
	if checkName(name) == nil {
		if ref, _ := r.readRef("refs/heads/" + name); ref != "" {
			head = "ref: refs/heads/" + name + "\n"
		}
	}
	return writeAtomic(filepath.Join(r.Dir, "HEAD"), []byte(head), 0o644)
}

// guard は、want を置くと消えてしまう変更があれば断る。
func (r *Repo) guard(want map[string]Entry) error {
	for p := range want {
		for dir := path.Dir(p); dir != "."; dir = path.Dir(dir) {
			if _, file := want[dir]; file {
				return fmt.Errorf("%s が、ファイルでもフォルダでもあるので、やめました", dir)
			}
		}
	}
	staged, unstaged, err := r.Status()
	if err != nil {
		return err
	}
	for _, ch := range append(staged, unstaged...) {
		if ch.Kind != '?' {
			return fmt.Errorf("%s の変更が消えてしまうので、やめました（先にコミットしてください）", ch.Path)
		}
		for p := range want {
			if p == ch.Path || strings.HasPrefix(p, ch.Path+"/") || strings.HasPrefix(ch.Path, p+"/") {
				return fmt.Errorf("%s を上書きしてしまうので、やめました", ch.Path)
			}
		}
	}
	return nil
}

// place は、作業フォルダと index を want にする。all なら、同じはずのファイルも書き直す。
func (r *Repo) place(want map[string]Entry, all bool) error {
	x, err := r.ReadIndex()
	if err != nil {
		return err
	}
	same := func(p string) int {
		if i := x.find(p); !all && i >= 0 && x[i].Side == 0 && x[i].Hash == want[p].Hash && x[i].mode() == want[p].Mode {
			return i
		}
		return -1
	}
	// 読めないものがあれば、何も触らないうちに気づく
	texts := map[string][]byte{}
	for p, e := range want {
		if same(p) < 0 {
			if texts[p], err = r.readAs("blob", e.Hash); err != nil {
				return err
			}
		}
	}
	for _, s := range x {
		if _, keep := want[s.Path]; keep {
			continue
		}
		full := filepath.Join(r.Work, s.Path)
		if err := os.Remove(full); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		// 空になったフォルダも片付ける
		for dir := filepath.Dir(full); dir != r.Work && os.Remove(dir) == nil; dir = filepath.Dir(dir) {
		}
	}
	var next Index
	for p, e := range want {
		if i := same(p); i >= 0 {
			next = append(next, x[i])
			continue
		}
		data := texts[p]
		full := filepath.Join(r.Work, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			return err
		}
		if err := os.Remove(full); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		switch e.Mode {
		case "120000":
			err = os.Symlink(string(data), full)
		case "100755":
			err = os.WriteFile(full, data, 0o755)
		default:
			err = os.WriteFile(full, data, 0o644)
		}
		if err != nil {
			return err
		}
		info, err := os.Lstat(full)
		if err != nil {
			return err
		}
		next = append(next, stage(p, info, e.Hash))
	}
	sort.Slice(next, func(i, j int) bool { return next[i].Path < next[j].Path })
	return r.WriteIndex(next)
}

// DiffWork は、index と作業フォルダ（cached なら HEAD と index）の違い。
func (r *Repo) DiffWork(cached bool) (string, error) {
	x, err := r.ReadIndex()
	if err != nil {
		return "", err
	}
	var out bytes.Buffer
	if cached {
		head, err := r.headFiles()
		if err != nil {
			return "", err
		}
		now := map[string]Entry{}
		for _, s := range x {
			if s.Side == 1 || s.Side == 3 {
				continue
			}
			now[s.Path] = Entry{s.mode(), s.Path, s.Hash}
		}
		return r.diffTrees(head, now)
	}
	for _, s := range x {
		if s.Side == 1 || s.Side == 3 {
			continue // ぶつかっている間は、こちらの分と比べる
		}
		before, err := r.readAs("blob", s.Hash)
		if err != nil {
			return "", err
		}
		full := filepath.Join(r.Work, s.Path)
		info, err := os.Lstat(full)
		if errors.Is(err, os.ErrNotExist) {
			out.WriteString(Unified(s.Path, string(before), "", false, true))
			continue
		}
		if err != nil {
			return "", err
		}
		after, err := contents(full, info)
		if err != nil {
			return "", err
		}
		out.WriteString(Unified(s.Path, string(before), string(after), false, false))
	}
	return out.String(), nil
}

func (r *Repo) diffTrees(a, b map[string]Entry) (string, error) {
	paths := map[string]bool{}
	for p := range a {
		paths[p] = true
	}
	for p := range b {
		paths[p] = true
	}
	var order []string
	for p := range paths {
		if a[p].Hash != b[p].Hash {
			order = append(order, p)
		}
	}
	sort.Strings(order)
	var out strings.Builder
	for _, p := range order {
		var text [2]string
		for i, e := range []Entry{a[p], b[p]} {
			if e.Hash == "" {
				continue
			}
			data, err := r.readAs("blob", e.Hash)
			if err != nil {
				return "", err
			}
			text[i] = string(data)
		}
		out.WriteString(Unified(p, text[0], text[1], a[p].Hash == "", b[p].Hash == ""))
	}
	return out.String(), nil
}

// DiffCommits は 2 つのコミットの違い。
func (r *Repo) DiffCommits(from, to string) (string, error) {
	var sides [2]map[string]Entry
	for i, name := range []string{from, to} {
		sides[i] = map[string]Entry{}
		if name == "" {
			continue
		}
		hash, err := r.Resolve(name)
		if err != nil {
			return "", err
		}
		c, err := r.ReadCommit(hash)
		if err != nil {
			return "", err
		}
		if err := r.Flatten(c.Tree, "", sides[i]); err != nil {
			return "", err
		}
	}
	return r.diffTrees(sides[0], sides[1])
}
