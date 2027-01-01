package main

import (
	"bytes"
	"compress/zlib"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// Repo は .git と、その隣の作業フォルダ。
type Repo struct {
	Dir   string // .git
	Work  string
	packs []*pack
}

// Entry は tree の 1 行。
type Entry struct {
	Mode string
	Name string
	Hash string
}

// Commit は commit オブジェクトの中身。
type Commit struct {
	Tree, Author, Committer, Message string
	Parents                          []string
}

// Open は、今の場所から上へたどって .git を探す。
func Open(from string) (*Repo, error) {
	dir, err := filepath.Abs(from)
	if err != nil {
		return nil, err
	}
	for {
		if info, err := os.Stat(filepath.Join(dir, ".git")); err == nil && info.IsDir() {
			return &Repo{Dir: filepath.Join(dir, ".git"), Work: dir}, nil
		}
		up := filepath.Dir(dir)
		if up == dir {
			return nil, errors.New("ここはリポジトリではありません（slopgit init で作れます）")
		}
		dir = up
	}
}

// Init は、本物の git でも開ける最小の .git を作る。
func Init(dir string) (*Repo, error) {
	git := filepath.Join(dir, ".git")
	if _, err := os.Stat(git); err == nil {
		return nil, errors.New("もうリポジトリです")
	}
	for _, name := range []string{"objects/info", "objects/pack", "refs/heads", "refs/tags"} {
		if err := os.MkdirAll(filepath.Join(git, name), 0o755); err != nil {
			return nil, err
		}
	}
	files := map[string]string{
		"HEAD":   "ref: refs/heads/main\n",
		"config": "[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n",
	}
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(git, name), []byte(text), 0o644); err != nil {
			return nil, err
		}
	}
	return Open(dir)
}

// HashObject は、種類と長さを頭に付けて SHA-1 を取る。
func HashObject(kind string, data []byte) (string, []byte) {
	full := append([]byte(fmt.Sprintf("%s %d\x00", kind, len(data))), data...)
	sum := sha1.Sum(full)
	return hex.EncodeToString(sum[:]), full
}

// Write はオブジェクトを置く。同じ中身は 1 つしか置かれない。
func (r *Repo) Write(kind string, data []byte) (string, error) {
	hash, full := HashObject(kind, data)
	path := filepath.Join(r.Dir, "objects", hash[:2], hash[2:])
	if _, err := os.Stat(path); err == nil {
		return hash, nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", err
	}
	var packed bytes.Buffer
	w := zlib.NewWriter(&packed)
	if _, err := w.Write(full); err != nil {
		return "", err
	}
	if err := w.Close(); err != nil {
		return "", err
	}
	return hash, writeAtomic(path, packed.Bytes(), 0o444)
}

// writeAtomic は、途中で落ちても半端なファイルを残さない。
func writeAtomic(path string, data []byte, mode os.FileMode) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), mode); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// Read はオブジェクトを読む。中身が名前と合わなければ、壊れていると言う。
func (r *Repo) Read(hash string) (string, []byte, error) {
	if !isHash(hash) {
		return "", nil, fmt.Errorf("%q はオブジェクトの名前ではありません", hash)
	}
	file, err := os.Open(filepath.Join(r.Dir, "objects", hash[:2], hash[2:]))
	if errors.Is(err, os.ErrNotExist) {
		kind, data, err := r.readPacked(hash)
		if err != nil {
			return "", nil, fmt.Errorf("%s が読めません: %w", hash[:7], err)
		}
		if kind == "" {
			return "", nil, fmt.Errorf("%s がありません", hash[:7])
		}
		if got, _ := HashObject(kind, data); got != hash {
			return "", nil, fmt.Errorf("%s の中身が名前と合いません", hash[:7])
		}
		return kind, data, nil
	}
	if err != nil {
		return "", nil, err
	}
	defer file.Close()
	z, err := zlib.NewReader(file)
	if err != nil {
		return "", nil, fmt.Errorf("%s が壊れています: %w", hash[:7], err)
	}
	full, err := io.ReadAll(z)
	if err != nil {
		return "", nil, fmt.Errorf("%s が壊れています: %w", hash[:7], err)
	}
	head, data, ok := bytes.Cut(full, []byte{0})
	kind, size, _ := strings.Cut(string(head), " ")
	if n, err := strconv.Atoi(size); !ok || err != nil || n != len(data) {
		return "", nil, fmt.Errorf("%s の長さが合いません", hash[:7])
	}
	if sum := sha1.Sum(full); hex.EncodeToString(sum[:]) != hash {
		return "", nil, fmt.Errorf("%s の中身が名前と合いません", hash[:7])
	}
	return kind, data, nil
}

func (r *Repo) readAs(kind, hash string) ([]byte, error) {
	got, data, err := r.Read(hash)
	if err != nil {
		return nil, err
	}
	if got != kind {
		return nil, fmt.Errorf("%s は %s ではなく %s です", hash[:7], kind, got)
	}
	return data, nil
}

// EncodeTree の並び順は git と同じ。フォルダは、名前の後ろに / があるものとして比べる。
func EncodeTree(entries []Entry) ([]byte, error) {
	key := func(e Entry) string {
		if e.Mode == "40000" {
			return e.Name + "/"
		}
		return e.Name
	}
	sort.Slice(entries, func(i, j int) bool { return key(entries[i]) < key(entries[j]) })
	var out bytes.Buffer
	for _, e := range entries {
		raw, err := hex.DecodeString(e.Hash)
		if err != nil {
			return nil, err
		}
		fmt.Fprintf(&out, "%s %s\x00", e.Mode, e.Name)
		out.Write(raw)
	}
	return out.Bytes(), nil
}

// DecodeTree は EncodeTree の逆。
func DecodeTree(data []byte) ([]Entry, error) {
	var entries []Entry
	for len(data) > 0 {
		head, rest, ok := bytes.Cut(data, []byte{0})
		mode, name, ok2 := strings.Cut(string(head), " ")
		if !ok || !ok2 || len(rest) < 20 {
			return nil, errors.New("tree が壊れています")
		}
		if name == "" || name == "." || name == ".." || strings.EqualFold(name, ".git") || strings.ContainsAny(name, "/\\") {
			return nil, fmt.Errorf("tree に危ない名前があります: %q", name)
		}
		entries = append(entries, Entry{mode, name, hex.EncodeToString(rest[:20])})
		data = rest[20:]
	}
	return entries, nil
}

func (c Commit) encode() []byte {
	var out strings.Builder
	fmt.Fprintf(&out, "tree %s\n", c.Tree)
	for _, p := range c.Parents {
		fmt.Fprintf(&out, "parent %s\n", p)
	}
	fmt.Fprintf(&out, "author %s\ncommitter %s\n\n%s", c.Author, c.Committer, c.Message)
	return []byte(out.String())
}

// ReadCommit は、知らない見出し（署名など）を読み飛ばす。
func (r *Repo) ReadCommit(hash string) (Commit, error) {
	data, err := r.readAs("commit", hash)
	if err != nil {
		return Commit{}, err
	}
	head, message, _ := strings.Cut(string(data), "\n\n")
	c := Commit{Message: message}
	for _, line := range strings.Split(head, "\n") {
		name, value, _ := strings.Cut(line, " ")
		switch name {
		case "tree":
			c.Tree = value
		case "parent":
			c.Parents = append(c.Parents, value)
		case "author":
			c.Author = value
		case "committer":
			c.Committer = value
		}
	}
	// 途中までしか持ってきていない（git clone --depth の）リポジトリは、そこで終わりにする
	if cut, _ := os.ReadFile(filepath.Join(r.Dir, "shallow")); bytes.Contains(cut, []byte(hash)) {
		c.Parents = nil
	}
	return c, nil
}

// Flatten は tree を、道筋 → 中身の一覧に広げる。
func (r *Repo) Flatten(tree, prefix string, out map[string]Entry) error {
	data, err := r.readAs("tree", tree)
	if err != nil {
		return err
	}
	entries, err := DecodeTree(data)
	if err != nil {
		return err
	}
	for _, e := range entries {
		path := prefix + e.Name
		if e.Mode == "40000" {
			if err := r.Flatten(e.Hash, path+"/", out); err != nil {
				return err
			}
			continue
		}
		out[path] = Entry{e.Mode, path, e.Hash}
	}
	return nil
}

func isHash(s string) bool {
	_, err := hex.DecodeString(s)
	return err == nil && len(s) == 40
}
