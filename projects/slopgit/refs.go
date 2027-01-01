package main

import (
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Head は、今のブランチ（離れていれば空）と、今のコミット（まだなければ空）。
func (r *Repo) Head() (branch, hash string, err error) {
	data, err := os.ReadFile(filepath.Join(r.Dir, "HEAD"))
	if err != nil {
		return "", "", err
	}
	text := strings.TrimSpace(string(data))
	ref, ok := strings.CutPrefix(text, "ref: ")
	if !ok {
		return "", text, nil
	}
	hash, err = r.readRef(ref)
	return strings.TrimPrefix(ref, "refs/heads/"), hash, err
}

func (r *Repo) readRef(ref string) (string, error) {
	data, err := os.ReadFile(filepath.Join(r.Dir, filepath.FromSlash(ref)))
	if err == nil {
		return strings.TrimSpace(string(data)), nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	// git gc のあとは、1 つのファイルにまとまっている
	packed, _ := os.ReadFile(filepath.Join(r.Dir, "packed-refs"))
	for _, line := range strings.Split(string(packed), "\n") {
		if hash, name, ok := strings.Cut(line, " "); ok && name == ref && isHash(hash) {
			return hash, nil
		}
	}
	return "", nil
}

func (r *Repo) setRef(ref, hash string) error {
	path := filepath.Join(r.Dir, filepath.FromSlash(ref))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return writeAtomic(path, []byte(hash+"\n"), 0o644)
}

// Branches は名前の順。
func (r *Repo) Branches() ([]string, error) { return r.names("heads") }

// names は、refs/ の下の、ブランチ（heads）かタグ（tags）の名前を、名前の順に並べる。
func (r *Repo) names(kind string) ([]string, error) {
	seen := map[string]bool{}
	// git gc のあとは、1 つのファイルにまとまっている
	packed, _ := os.ReadFile(filepath.Join(r.Dir, "packed-refs"))
	for _, line := range strings.Split(string(packed), "\n") {
		if hash, ref, ok := strings.Cut(line, " "); ok && isHash(hash) {
			if name, ok := strings.CutPrefix(ref, "refs/"+kind+"/"); ok {
				seen[name] = true
			}
		}
	}
	root := filepath.Join(r.Dir, "refs", kind)
	err := filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		if err != nil || d.IsDir() {
			return err
		}
		name, err := filepath.Rel(root, path)
		seen[filepath.ToSlash(name)] = true
		return err
	})
	return slices.Sorted(maps.Keys(seen)), err
}

func checkName(name string) error {
	if name == "" || name == "HEAD" || strings.HasPrefix(name, "-") || strings.HasPrefix(name, "/") || strings.HasSuffix(name, "/") || strings.HasSuffix(name, ".") || strings.Contains(name, "..") || strings.Contains(name, "//") || strings.Contains(name, "@{") || strings.ContainsAny(name, " ~^:?*[\\\x7f") {
		return fmt.Errorf("%q という名前は付けられません", name)
	}
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(part, ".") || strings.HasSuffix(part, ".lock") {
			return fmt.Errorf("%q という名前は付けられません", name)
		}
	}
	return nil
}

// Resolve は HEAD、ブランチ、タグ、名前の頭の 4 文字以上、後ろに ~2 や ^ が付いたものを、コミットの名前にする。
func (r *Repo) Resolve(name string) (string, error) {
	base, back := name, 0
	for {
		if b, ok := strings.CutSuffix(base, "^"); ok {
			base, back = b, back+1
			continue
		}
		b, n, ok := cutLast(base, "~")
		if !ok {
			break
		}
		count := 1
		if n != "" {
			if _, err := fmt.Sscanf(n, "%d", &count); err != nil {
				break
			}
		}
		base, back = b, back+count
	}
	hash, err := r.lookup(base)
	if err == nil {
		hash, err = r.peel(hash)
	}
	for ; err == nil && back > 0; back-- {
		var c Commit
		if c, err = r.ReadCommit(hash); err != nil {
			break
		}
		if len(c.Parents) == 0 {
			return "", fmt.Errorf("%s より前はありません", hash[:7])
		}
		hash = c.Parents[0]
	}
	return hash, err
}

// peel は、説明つきのタグなら、それが指しているものの名前を返す。
func (r *Repo) peel(hash string) (string, error) {
	for {
		kind, data, err := r.Read(hash)
		if err != nil || kind != "tag" {
			return hash, err
		}
		line, _, _ := strings.Cut(string(data), "\n")
		to, ok := strings.CutPrefix(line, "object ")
		if !ok || !isHash(to) {
			return "", fmt.Errorf("タグ %s が壊れています", hash[:7])
		}
		hash = to
	}
}

// moveHead は、今のブランチ（離れていれば HEAD だけ）を hash に進める。
func (r *Repo) moveHead(hash string) error {
	branch, _, err := r.Head()
	if err != nil {
		return err
	}
	if branch == "" {
		return writeAtomic(filepath.Join(r.Dir, "HEAD"), []byte(hash+"\n"), 0o644)
	}
	return r.setRef("refs/heads/"+branch, hash)
}

func cutLast(s, sep string) (string, string, bool) {
	i := strings.LastIndex(s, sep)
	if i < 0 {
		return s, "", false
	}
	return s[:i], s[i+len(sep):], true
}

func (r *Repo) lookup(name string) (string, error) {
	if name == "HEAD" || name == "@" {
		_, hash, err := r.Head()
		if err == nil && hash == "" {
			err = errors.New("まだコミットがありません")
		}
		return hash, err
	}
	for _, place := range []string{"refs/heads/", "refs/tags/"} {
		if checkName(name) != nil {
			break
		}
		if hash, err := r.readRef(place + name); err != nil || hash != "" {
			return hash, err
		}
	}
	if len(name) >= 4 && len(name) <= 40 && strings.Trim(name, "0123456789abcdef") == "" {
		found, err := r.startingWith(name)
		if err != nil {
			return "", err
		}
		if len(found) == 1 {
			return found[0], nil
		}
		if len(found) > 1 {
			return "", fmt.Errorf("%s で始まるものが %d 個あります", name, len(found))
		}
	}
	return "", fmt.Errorf("%q が見つかりません", name)
}
