package main

import (
	"bytes"
	"crypto/sha1"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"syscall"
)

// Staged は index（次のコミットの下書き）の 1 行。git の index v2 と同じ並び。
type Staged struct {
	Stat [10]uint32 // ctime, mtime（秒とナノ秒）, dev, ino, mode, uid, gid, size
	Hash string
	Path string
	Side int // ぶつかっている間だけ、1（元）、2（こちら）、3（あちら）
}

func (s Staged) mode() string { return fmt.Sprintf("%o", s.Stat[6]) }

// Index は道筋の順に並んでいる。
type Index []Staged

func (x Index) find(path string) int {
	i := sort.Search(len(x), func(i int) bool { return x[i].Path >= path })
	if i < len(x) && x[i].Path == path {
		return i
	}
	return -1
}

func (x *Index) put(s Staged) {
	// 同じ名前のファイルとフォルダは、両方は置けない
	kept := (*x)[:0:0]
	for _, old := range *x {
		if old.Path == s.Path || strings.HasPrefix(old.Path, s.Path+"/") || strings.HasPrefix(s.Path, old.Path+"/") {
			continue
		}
		kept = append(kept, old)
	}
	kept = append(kept, s)
	sort.Slice(kept, func(i, j int) bool { return kept[i].Path < kept[j].Path })
	*x = kept
}

func (x *Index) remove(path string) bool {
	before := len(*x)
	*x = slices.DeleteFunc(slices.Clone(*x), func(s Staged) bool { return s.Path == path })
	return len(*x) < before
}

// ReadIndex は、まだ何も足していなければ空を返す。
func (r *Repo) ReadIndex() (Index, error) {
	data, err := os.ReadFile(filepath.Join(r.Dir, "index"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	broken := errors.New("index が壊れています")
	if len(data) < 32 || string(data[:4]) != "DIRC" {
		return nil, broken
	}
	body := data[:len(data)-20]
	if sum := sha1.Sum(body); !bytes.Equal(sum[:], data[len(data)-20:]) {
		return nil, broken
	}
	if v := binary.BigEndian.Uint32(data[4:]); v != 2 {
		return nil, fmt.Errorf("index のバージョン %d は読めません", v)
	}
	count := int(binary.BigEndian.Uint32(data[8:]))
	var x Index
	at := 12
	for range count {
		if at+62 > len(body) {
			return nil, broken
		}
		var s Staged
		for i := range s.Stat {
			s.Stat[i] = binary.BigEndian.Uint32(body[at+i*4:])
		}
		s.Hash = hex.EncodeToString(body[at+40 : at+60])
		s.Side = int(binary.BigEndian.Uint16(body[at+60:]) >> 12 & 3)
		end := bytes.IndexByte(body[at+62:], 0)
		if end < 0 {
			return nil, broken
		}
		s.Path = string(body[at+62 : at+62+end])
		x = append(x, s)
		// 1 行は 8 の倍数の長さにそろえてある
		at += (62 + end + 8) / 8 * 8
	}
	return x, nil
}

// WriteIndex は、本物の git がそのまま読める形で書く。
func (r *Repo) WriteIndex(x Index) error {
	var out bytes.Buffer
	out.WriteString("DIRC")
	_ = binary.Write(&out, binary.BigEndian, [2]uint32{2, uint32(len(x))})
	for _, s := range x {
		start := out.Len()
		_ = binary.Write(&out, binary.BigEndian, s.Stat)
		raw, err := hex.DecodeString(s.Hash)
		if err != nil {
			return err
		}
		out.Write(raw)
		_ = binary.Write(&out, binary.BigEndian, uint16(min(len(s.Path), 0xfff)|s.Side<<12))
		out.WriteString(s.Path)
		out.Write(make([]byte, 8-(out.Len()-start)%8))
	}
	sum := sha1.Sum(out.Bytes())
	out.Write(sum[:])
	return writeAtomic(filepath.Join(r.Dir, "index"), out.Bytes(), 0o644)
}

// contents は、コミットに入る中身。シンボリックリンクは、指している先の文字列が中身になる。
func contents(path string, info os.FileInfo) ([]byte, error) {
	if info.Mode()&os.ModeSymlink != 0 {
		to, err := os.Readlink(path)
		return []byte(to), err
	}
	return os.ReadFile(path)
}

func modeOf(info os.FileInfo) uint32 {
	switch {
	case info.Mode()&os.ModeSymlink != 0:
		return 0o120000
	case info.Mode()&0o111 != 0:
		return 0o100755
	}
	return 0o100644
}

func stage(path string, info os.FileInfo, hash string) Staged {
	s := Staged{Hash: hash, Path: path}
	if st, ok := info.Sys().(*syscall.Stat_t); ok {
		s.Stat = [10]uint32{uint32(st.Ctim.Sec), uint32(st.Ctim.Nsec), uint32(st.Mtim.Sec), uint32(st.Mtim.Nsec), uint32(st.Dev), uint32(st.Ino), 0, st.Uid, st.Gid, uint32(st.Size)}
	}
	s.Stat[6] = modeOf(info)
	return s
}

// TreeOf は index から tree を組み立てて、いちばん上の名前を返す。
func (r *Repo) TreeOf(x Index) (string, error) {
	var build func(part Index, prefix string) (string, error)
	build = func(part Index, prefix string) (string, error) {
		var entries []Entry
		for i := 0; i < len(part); {
			rest := part[i].Path[len(prefix):]
			dir, _, nested := strings.Cut(rest, "/")
			if !nested {
				entries = append(entries, Entry{part[i].mode(), rest, part[i].Hash})
				i++
				continue
			}
			j := i
			for j < len(part) && strings.HasPrefix(part[j].Path, prefix+dir+"/") {
				j++
			}
			hash, err := build(part[i:j], prefix+dir+"/")
			if err != nil {
				return "", err
			}
			entries = append(entries, Entry{"40000", dir, hash})
			i = j
		}
		data, err := EncodeTree(entries)
		if err != nil {
			return "", err
		}
		return r.Write("tree", data)
	}
	return build(x, "")
}
