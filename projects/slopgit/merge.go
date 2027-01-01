package main

import (
	"container/heap"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

// 途中のしるし。名前も置き場所も本物の git と同じなので、続きを本物の git でやってもよい。
var pending = []string{"MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"}

func (r *Repo) note(name string) string {
	data, _ := os.ReadFile(filepath.Join(r.Dir, name))
	return strings.TrimSpace(string(data))
}

// busy は、まとめている途中なら、そのしるしの名前を返す。
func (r *Repo) busy() string {
	for _, name := range pending {
		if r.note(name) != "" {
			return name
		}
	}
	return ""
}

func (r *Repo) settle() error {
	for _, name := range append([]string{"MERGE_MSG", "MERGE_MODE"}, pending...) {
		if err := os.Remove(filepath.Join(r.Dir, name)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

// walk は、新しいコミットから順に、親を全部たどる。
type walk struct {
	r    *Repo
	seen map[string]bool
	wait []step
}

type step struct {
	hash string
	at   int64
	Commit
}

func (w *walk) Len() int           { return len(w.wait) }
func (w *walk) Less(i, j int) bool { return w.wait[i].at > w.wait[j].at }
func (w *walk) Swap(i, j int)      { w.wait[i], w.wait[j] = w.wait[j], w.wait[i] }
func (w *walk) Push(x any)         { w.wait = append(w.wait, x.(step)) }
func (w *walk) Pop() any {
	last := w.wait[len(w.wait)-1]
	w.wait = w.wait[:len(w.wait)-1]
	return last
}

func (w *walk) add(hash string) error {
	if w.seen[hash] {
		return nil
	}
	w.seen[hash] = true
	c, err := w.r.ReadCommit(hash)
	if err != nil {
		return err
	}
	var at int64
	if f := strings.Fields(c.Committer); len(f) >= 2 {
		at, _ = strconv.ParseInt(f[len(f)-2], 10, 64)
	}
	heap.Push(w, step{hash, at, c})
	return nil
}

// Walk は、from から届くコミットを、visit が false を返すまで渡す。
func (r *Repo) Walk(from string, visit func(hash string, c Commit) bool) error {
	w := &walk{r: r, seen: map[string]bool{}}
	if err := w.add(from); err != nil {
		return err
	}
	for w.Len() > 0 {
		now := heap.Pop(w).(step)
		if !visit(now.hash, now.Commit) {
			return nil
		}
		for _, p := range now.Parents {
			if err := w.add(p); err != nil {
				return err
			}
		}
	}
	return nil
}

// Bases は、2 つの枝の分かれ目。行ったり来たりした枝では、2 つ以上になることもある。
func (r *Repo) Bases(a, b string) ([]string, error) {
	mine := map[string]bool{}
	if err := r.Walk(a, func(hash string, _ Commit) bool { mine[hash] = true; return true }); err != nil {
		return nil, err
	}
	// 両方から届くものの親は、やっぱり両方から届く。だから、だれの親でもないものが分かれ目
	var both []string
	parents := map[string]bool{}
	err := r.Walk(b, func(hash string, c Commit) bool {
		if mine[hash] {
			both = append(both, hash)
			for _, p := range c.Parents {
				parents[p] = true
			}
		}
		return true
	})
	return slices.DeleteFunc(both, func(hash string) bool { return parents[hash] }), err
}

func lines(s string) []string {
	all := strings.SplitAfter(s, "\n")
	if all[len(all)-1] == "" {
		all = all[:len(all)-1]
	}
	return all
}

// partners は、元の行が、直したあとの何行目に残っているか。消えていれば -1。
func partners(base, after []string) []int {
	at := make([]int, 0, len(base)+1)
	y := 0
	for _, e := range Diff(base, after) {
		switch e.Op {
		case ' ':
			at = append(at, y)
			y++
		case '-':
			at = append(at, -1)
		case '+':
			y++
		}
	}
	return append(at, len(after))
}

// Merge3 は、元と、2 人が直したものを、1 つにする。同じところを違うふうに直していたら、両方を残して false を返す。
func Merge3(base, ours, theirs, us, them string) (string, bool) {
	o, a, b := lines(base), lines(ours), lines(theirs)
	inA, inB := partners(o, a), partners(o, b)
	var out strings.Builder
	clean := true
	put := func(part []string) {
		for _, line := range part {
			out.WriteString(line)
		}
	}
	// しるしは、必ず行の頭から始める
	side := func(part []string) {
		put(part)
		if len(part) > 0 && !strings.HasSuffix(part[len(part)-1], "\n") {
			out.WriteByte('\n')
		}
	}
	for i, x, y := 0, 0, 0; ; {
		j := i
		for inA[j] < 0 || inB[j] < 0 {
			j++
		}
		was, mine, yours := o[i:j], a[x:inA[j]], b[y:inB[j]]
		switch {
		case slices.Equal(was, mine):
			put(yours)
		case slices.Equal(was, yours), slices.Equal(mine, yours):
			put(mine)
		default:
			clean = false
			head, tail := 0, 0
			short := min(len(mine), len(yours))
			for head < short && mine[head] == yours[head] {
				head++
			}
			for tail < short-head && mine[len(mine)-1-tail] == yours[len(yours)-1-tail] {
				tail++
			}
			put(mine[:head])
			out.WriteString("<<<<<<< " + us + "\n")
			side(mine[head : len(mine)-tail])
			out.WriteString("=======\n")
			side(yours[head : len(yours)-tail])
			out.WriteString(">>>>>>> " + them + "\n")
			put(mine[len(mine)-tail:])
		}
		if j == len(o) {
			return out.String(), clean
		}
		put(o[j : j+1])
		i, x, y = j+1, inA[j]+1, inB[j]+1
	}
}

// clash は、人が決めないといけないファイル。
type clash struct {
	sides [3]Entry // 元、こちら、あちら
	text  string   // しるしの付いた中身。なければ、置いてあるもののまま
}

// mergeTrees は、ファイルごとに 1 つにする。want は作業フォルダに置くもの。
func (r *Repo) mergeTrees(base, ours, theirs map[string]Entry, them string) (want map[string]Entry, clashes map[string]clash, err error) {
	want, clashes = map[string]Entry{}, map[string]clash{}
	paths := map[string]bool{}
	for _, side := range []map[string]Entry{base, ours, theirs} {
		for p := range side {
			paths[p] = true
		}
	}
	for p := range paths {
		o, a, b := base[p], ours[p], theirs[p]
		pick := a
		switch {
		case a == b || b == o:
		case a == o:
			pick = b
		default:
			hit := clash{sides: [3]Entry{o, a, b}}
			if a.Hash == "" {
				pick = b
			}
			solved := false
			if strings.HasPrefix(a.Mode, "100") && strings.HasPrefix(b.Mode, "100") {
				var text [3]string
				for i, e := range hit.sides {
					if e.Hash != "" && strings.HasPrefix(e.Mode, "100") {
						data, err := r.readAs("blob", e.Hash)
						if err != nil {
							return nil, nil, err
						}
						text[i] = string(data)
					}
				}
				if a.Mode == o.Mode {
					pick.Mode = b.Mode
				}
				// 印（実行できるか）だけが違うときは、中身を見くらべなくてよい
				switch {
				case a.Hash == b.Hash || b.Hash == o.Hash:
					solved = true
				case a.Hash == o.Hash:
					pick.Hash, solved = b.Hash, true
				case !strings.ContainsRune(text[0]+text[1]+text[2], 0):
					merged, clean := Merge3(text[0], text[1], text[2], "HEAD", them)
					if clean {
						if pick.Hash, err = r.Write("blob", []byte(merged)); err != nil {
							return nil, nil, err
						}
					}
					hit.text, solved = merged, clean
				}
			}
			if !solved {
				clashes[p] = hit
			}
		}
		if pick.Hash != "" {
			want[p] = pick
		}
	}
	return want, clashes, nil
}

// errClash は、途中で止まったことを知らせる。失敗ではないが、終わってもいない。
type errClash []string

func (e errClash) Error() string {
	return "同じところを直していたので、決められません:\n  " + strings.Join(e, "\n  ") +
		"\n直したら slopgit add と slopgit commit、やめるなら slopgit merge --abort"
}

func (r *Repo) filesOf(hash string) (map[string]Entry, error) {
	files := map[string]Entry{}
	if hash == "" {
		return files, nil
	}
	c, err := r.ReadCommit(hash)
	if err != nil {
		return nil, err
	}
	return files, r.Flatten(c.Tree, "", files)
}

// combine は、base から theirs への変化を、今のブランチに足して、コミットする。
func (r *Repo) combine(base, theirs, them, mark, markHash, message string, now time.Time) (string, error) {
	_, head, err := r.Head()
	if err != nil {
		return "", err
	}
	var sides [3]map[string]Entry
	for i, hash := range []string{base, head, theirs} {
		if sides[i], err = r.filesOf(hash); err != nil {
			return "", err
		}
	}
	want, clashes, err := r.mergeTrees(sides[0], sides[1], sides[2], them)
	if err != nil {
		return "", err
	}
	if err := r.guard(want); err != nil {
		return "", err
	}
	// 途中で止まっても、やめて戻れるように、しるしを先に置く
	for name, text := range map[string]string{"MERGE_MSG": message, mark: markHash} {
		if err := writeAtomic(filepath.Join(r.Dir, name), []byte(text+"\n"), 0o644); err != nil {
			return "", err
		}
	}
	if err := r.place(want, false); err != nil {
		return "", err
	}
	if len(clashes) == 0 {
		hash, err := r.Commit("", now)
		if errors.Is(err, errSame) {
			return "", errors.Join(err, r.settle())
		}
		return hash, err
	}
	x, err := r.ReadIndex()
	if err != nil {
		return "", err
	}
	var names errClash
	for p, c := range clashes {
		names = append(names, p)
		if c.text != "" {
			// 実行できる印を残すため、中身だけを替える
			if err := os.WriteFile(filepath.Join(r.Work, filepath.FromSlash(p)), []byte(c.text), 0o644); err != nil {
				return "", err
			}
		}
		x.remove(p)
		for i, e := range c.sides {
			if e.Hash != "" {
				mode, err := strconv.ParseUint(e.Mode, 8, 32)
				if err != nil {
					return "", err
				}
				s := Staged{Hash: e.Hash, Path: p, Side: i + 1}
				s.Stat[6] = uint32(mode)
				x = append(x, s)
			}
		}
	}
	sort.SliceStable(x, func(i, j int) bool { return x[i].Path < x[j].Path })
	sort.Strings(names)
	if err := r.WriteIndex(x); err != nil {
		return "", err
	}
	return "", names
}

func (r *Repo) ready() (head string, err error) {
	if r.busy() != "" {
		return "", errBusy
	}
	_, head, err = r.Head()
	if err == nil && head == "" {
		err = errors.New("まだコミットがありません")
	}
	return head, err
}

var errBusy = errors.New("まだ途中です（直したら slopgit commit、やめるなら slopgit merge --abort）")

// Merge は name を今のブランチにまとめる。進めるだけで済むなら、コミットは増やさない。
func (r *Repo) Merge(name, message string, now time.Time) (string, error) {
	head, err := r.ready()
	if err != nil {
		return "", err
	}
	theirs, err := r.Resolve(name)
	if err != nil {
		return "", err
	}
	bases, err := r.Bases(head, theirs)
	if err != nil {
		return "", err
	}
	switch {
	case len(bases) == 0:
		return "", fmt.Errorf("%s とは、何の関係もありません", name)
	case len(bases) > 1:
		return "", errors.New("分かれ目が 2 つ以上あるので、まとめられません（本物の git ならできます）")
	case bases[0] == theirs:
		return "もう入っています", nil
	case bases[0] == head:
		want, err := r.filesOf(theirs)
		if err != nil {
			return "", err
		}
		if err := r.guard(want); err != nil {
			return "", err
		}
		if err := r.place(want, false); err != nil {
			return "", err
		}
		return fmt.Sprintf("%s まで進めました", theirs[:7]), r.moveHead(theirs)
	}
	hash, err := r.combine(bases[0], theirs, name, "MERGE_HEAD", theirs, orElse(message, name+" をまとめる"), now)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("[%s] %s をまとめました", hash[:7], name), nil
}

// Pick は、コミット 1 つぶんの変化だけを、今のブランチに足す。back なら、逆にしてなかったことにする。
func (r *Repo) Pick(name string, back bool, now time.Time) (string, error) {
	if _, err := r.ready(); err != nil {
		return "", err
	}
	hash, err := r.Resolve(name)
	if err != nil {
		return "", err
	}
	c, err := r.ReadCommit(hash)
	if err != nil {
		return "", err
	}
	if len(c.Parents) > 1 {
		return "", fmt.Errorf("%s は 2 つをまとめたコミットなので、どちらから見た変化か決められません", hash[:7])
	}
	parent := ""
	if len(c.Parents) == 1 {
		parent = c.Parents[0]
	}
	title, _, _ := strings.Cut(c.Message, "\n")
	message, mark := strings.TrimRight(c.Message, "\n"), "CHERRY_PICK_HEAD"
	from, to, them := parent, hash, hash[:7]
	if back {
		message, mark = fmt.Sprintf("「%s」を、なかったことにする\n\n%s を戻しました。", title, hash), "REVERT_HEAD"
		from, to, them = hash, parent, hash[:7]+" の前"
	}
	made, err := r.combine(from, to, them, mark, hash, message, now)
	if err != nil {
		return "", err
	}
	title, _, _ = strings.Cut(message, "\n")
	return fmt.Sprintf("[%s] %s", made[:7], title), nil
}

// Abort は、始める前に戻す。
func (r *Repo) Abort() error {
	if r.busy() == "" {
		return errors.New("途中のものはありません")
	}
	want, err := r.headFiles()
	if err != nil {
		return err
	}
	if err := r.place(want, true); err != nil {
		return err
	}
	return r.settle()
}
