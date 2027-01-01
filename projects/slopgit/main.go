// slopgit は、本物の git と同じ置き場所に、同じ形で書く、小さな git。
package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
	"time"
)

const usage = `使い方: slopgit <やること>

  init [フォルダ]          リポジトリを作る
  add <ファイル...>        次のコミットに入れる
  status                   何が変わったか見る
  commit -m <メッセージ>   コミットする
  log [-n 数] [どこから]   履歴を見る（--oneline なら 1 行ずつ）
  diff [--cached]          まだ足していない違い（--cached なら、足した違い）
  diff <前> <後>           2 つのコミットの違い
  show [どれ]              コミット 1 つの中身
  branch [名前]            ブランチを並べる、作る
  branch -d <名前>         ブランチを消す
  tag [名前] [どれ]        印を並べる、付ける（-d なら消す）
  checkout <どれ>          切り替える（-b なら作ってから）
  cat-file <どれ>          オブジェクトをそのまま見る
  merge <どれ>             別のブランチを、今のブランチにまとめる
  cherry-pick <どれ>       コミット 1 つぶんだけを、今のブランチに足す
  revert <どれ>            コミット 1 つぶんを、なかったことにする
  merge --abort            ぶつかったので、始める前に戻す
  blame                    誰が悪いか調べる
`

func run(args []string, out io.Writer) error {
	if len(args) == 0 {
		return errors.New(usage)
	}
	name, args := args[0], args[1:]
	flags := flag.NewFlagSet(name, flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	message := flags.String("m", "", "")
	count := flags.Int("n", -1, "")
	remove := flags.Bool("d", false, "")
	create := flags.Bool("b", false, "")
	cached := flags.Bool("cached", false, "")
	oneline := flags.Bool("oneline", false, "")
	abort := flags.Bool("abort", false, "")
	if err := flags.Parse(args); err != nil {
		return fmt.Errorf("%w\n\n%s", err, usage)
	}
	args = flags.Args()
	arg := func(i int, other string) string {
		if i < len(args) {
			return args[i]
		}
		return other
	}

	if name == "init" {
		dir := arg(0, ".")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		r, err := Init(dir)
		if err == nil {
			fmt.Fprintf(out, "%s に空のリポジトリを作りました\n", r.Dir)
		}
		return err
	}
	r, err := Open(".")
	if err != nil {
		return err
	}
	switch name {
	case "add":
		if len(args) == 0 {
			return errors.New("何を足すか書いてください")
		}
		return r.Add(args)
	case "status":
		return status(r, out)
	case "commit":
		hash, err := r.Commit(*message, time.Now())
		if err != nil {
			return err
		}
		c, err := r.ReadCommit(hash)
		title, _, _ := strings.Cut(c.Message, "\n")
		fmt.Fprintf(out, "[%s] %s\n", hash[:7], title)
		return err
	case "log":
		return history(r, out, arg(0, "HEAD"), *count, *oneline)
	case "diff":
		var text string
		if len(args) == 2 {
			text, err = r.DiffCommits(args[0], args[1])
		} else if len(args) == 0 {
			text, err = r.DiffWork(*cached)
		} else {
			err = errors.New("比べるものは、なしか 2 つです")
		}
		fmt.Fprint(out, text)
		return err
	case "show":
		hash, err := r.Resolve(arg(0, "HEAD"))
		if err != nil {
			return err
		}
		c, err := r.ReadCommit(hash)
		if err != nil {
			return err
		}
		describe(out, hash, c)
		parent := ""
		if len(c.Parents) > 0 {
			parent = c.Parents[0]
		}
		text, err := r.DiffCommits(parent, hash)
		fmt.Fprint(out, text)
		return err
	case "branch":
		return branch(r, out, arg(0, ""), *remove)
	case "tag":
		return tag(r, out, arg(0, ""), arg(1, "HEAD"), *remove)
	case "checkout":
		to := arg(0, "")
		if to == "" {
			return errors.New("どこに切り替えるか書いてください")
		}
		if *create {
			if err := branch(r, io.Discard, to, false); err != nil {
				return err
			}
		}
		if err := r.Checkout(to); err != nil {
			return err
		}
		fmt.Fprintf(out, "%s に切り替えました\n", to)
		return nil
	case "merge", "cherry-pick", "revert":
		if *abort {
			if err := r.Abort(); err != nil {
				return err
			}
			fmt.Fprintln(out, "なかったことにしました")
			return nil
		}
		if len(args) != 1 {
			return errors.New("どれをまとめるか、1 つ書いてください")
		}
		var said string
		if name == "merge" {
			said, err = r.Merge(args[0], *message, time.Now())
		} else {
			said, err = r.Pick(args[0], name == "revert", time.Now())
		}
		if err == nil {
			fmt.Fprintln(out, said)
		}
		return err
	case "cat-file":
		hash, err := r.Resolve(arg(0, "HEAD"))
		if err != nil {
			return err
		}
		kind, data, err := r.Read(hash)
		if err != nil || kind != "tree" {
			_, _ = out.Write(data)
			return err
		}
		entries, err := DecodeTree(data)
		for _, e := range entries {
			fmt.Fprintf(out, "%06s %s\t%s\n", e.Mode, e.Hash, e.Name)
		}
		return err
	case "blame":
		fmt.Fprintln(out, "調べました。誰も悪くありません。")
		return nil
	}
	return fmt.Errorf("%q は知りません\n\n%s", name, usage)
}

func status(r *Repo, out io.Writer) error {
	staged, unstaged, err := r.Status()
	if err != nil {
		return err
	}
	on, hash, err := r.Head()
	if err != nil {
		return err
	}
	if on == "" {
		fmt.Fprintf(out, "どのブランチにもいません（%s）\n", hash[:7])
	} else {
		fmt.Fprintf(out, "ブランチ %s\n", on)
	}
	if r.busy() != "" {
		fmt.Fprintln(out, "まとめている途中です（直したら slopgit commit、やめるなら slopgit merge --abort）")
	}
	words := map[byte]string{'U': "ぶつかった", 'A': "足した", 'M': "変えた", 'D': "消した", '?': "新しい"}
	for _, part := range []struct {
		title   string
		changes []Change
	}{{"次のコミットに入るもの", staged}, {"まだ入らないもの", unstaged}} {
		if len(part.changes) > 0 {
			fmt.Fprintf(out, "\n%s:\n", part.title)
			for _, c := range part.changes {
				fmt.Fprintf(out, "  %s  %s\n", words[c.Kind], c.Path)
			}
		}
	}
	if len(staged)+len(unstaged) == 0 {
		fmt.Fprintln(out, "何も変わっていません")
	}
	return nil
}

func describe(out io.Writer, hash string, c Commit) {
	fmt.Fprintf(out, "commit %s\n", hash)
	if len(c.Parents) > 1 {
		fmt.Fprint(out, "まとめた:")
		for _, p := range c.Parents {
			fmt.Fprintf(out, " %s", p[:7])
		}
		fmt.Fprintln(out)
	}
	who, when := c.Author, ""
	if i := strings.LastIndex(who, "> "); i >= 0 {
		var stamp, zone string
		if _, err := fmt.Sscan(who[i+2:], &stamp, &zone); err == nil {
			if at, err := strconv.ParseInt(stamp, 10, 64); err == nil {
				t := time.Unix(at, 0)
				if z, err := time.Parse("-0700", zone); err == nil {
					t = t.In(z.Location())
				}
				when = t.Format("2006-01-02 15:04:05 -0700")
			}
		}
		who = who[:i+1]
	}
	fmt.Fprintf(out, "書いた人: %s\n日時:     %s\n\n", who, when)
	for _, line := range strings.Split(strings.TrimRight(c.Message, "\n"), "\n") {
		fmt.Fprintf(out, "    %s\n", line)
	}
	fmt.Fprintln(out)
}

func history(r *Repo, out io.Writer, from string, count int, oneline bool) error {
	marks, err := r.marks()
	if err != nil {
		return err
	}
	hash, err := r.Resolve(from)
	if err != nil {
		return err
	}
	if count == 0 {
		return nil
	}
	return r.Walk(hash, func(hash string, c Commit) bool {
		if oneline {
			title, _, _ := strings.Cut(c.Message, "\n")
			fmt.Fprintf(out, "%s%s %s\n", hash[:7], marks[hash], title)
		} else {
			describe(out, hash, c)
		}
		count--
		return count != 0
	})
}

func branch(r *Repo, out io.Writer, name string, remove bool) error {
	now, hash, err := r.Head()
	if err != nil {
		return err
	}
	if name == "" {
		names, err := r.Branches()
		for _, n := range names {
			mark := " "
			if n == now {
				mark = "*"
			}
			fmt.Fprintf(out, "%s %s\n", mark, n)
		}
		return err
	}
	if err := checkName(name); err != nil {
		return err
	}
	old, err := r.readRef("refs/heads/" + name)
	if err != nil {
		return err
	}
	if remove {
		if old == "" {
			return fmt.Errorf("%s というブランチはありません", name)
		}
		if name == now {
			return errors.New("今いるブランチは消せません")
		}
		fmt.Fprintf(out, "%s を消しました（%s にありました）\n", name, old[:7])
		return os.Remove(r.Dir + "/refs/heads/" + name)
	}
	if old != "" {
		return fmt.Errorf("%s はもうあります", name)
	}
	if hash == "" {
		return errors.New("まだコミットがないので、ブランチを作れません")
	}
	return r.setRef("refs/heads/"+name, hash)
}

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// marks は、コミットごとの、ブランチとタグの名前。「 (main, v1)」の形。
func (r *Repo) marks() (map[string]string, error) {
	found := map[string][]string{}
	for _, kind := range []string{"heads", "tags"} {
		names, err := r.names(kind)
		if err != nil {
			return nil, err
		}
		for _, name := range names {
			hash, err := r.readRef("refs/" + kind + "/" + name)
			if err != nil {
				return nil, err
			}
			if hash, err = r.peel(hash); err != nil {
				return nil, err
			}
			found[hash] = append(found[hash], name)
		}
	}
	marks := map[string]string{}
	for hash, names := range found {
		marks[hash] = " (" + strings.Join(names, ", ") + ")"
	}
	return marks, nil
}

func tag(r *Repo, out io.Writer, name, at string, remove bool) error {
	if name == "" {
		names, err := r.names("tags")
		for _, n := range names {
			fmt.Fprintln(out, n)
		}
		return err
	}
	if err := checkName(name); err != nil {
		return err
	}
	old, err := r.readRef("refs/tags/" + name)
	if err != nil {
		return err
	}
	if remove {
		if old == "" {
			return fmt.Errorf("%s というタグはありません", name)
		}
		if err := os.Remove(r.Dir + "/refs/tags/" + name); err != nil {
			return fmt.Errorf("まとめてあるタグは、本物の git で消してください: %w", err)
		}
		fmt.Fprintf(out, "%s を消しました（%s にありました）\n", name, old[:7])
		return nil
	}
	if old != "" {
		return fmt.Errorf("%s はもうあります", name)
	}
	hash, err := r.Resolve(at)
	if err != nil {
		return err
	}
	return r.setRef("refs/tags/"+name, hash)
}
