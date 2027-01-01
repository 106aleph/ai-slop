package main

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// pack は、git gc がまとめたもの。.idx が目次で、.pack が中身。
type pack struct {
	path  string
	index []byte
	count int
}

const idxHead = 8 + 256*4 // 目印と版、頭の 1 バイトごとの数

var errPack = errors.New("pack が壊れています")

// loadPacks は、目次だけを読む。中身は、聞かれたところだけ読む。
func (r *Repo) loadPacks() ([]*pack, error) {
	if r.packs != nil {
		return r.packs, nil
	}
	names, err := filepath.Glob(filepath.Join(r.Dir, "objects", "pack", "*.idx"))
	if err != nil {
		return nil, err
	}
	packs := []*pack{}
	for _, name := range names {
		index, err := os.ReadFile(name)
		if err != nil {
			return nil, err
		}
		if len(index) < idxHead || !bytes.Equal(index[:8], []byte{0xff, 't', 'O', 'c', 0, 0, 0, 2}) {
			return nil, fmt.Errorf("%s は読めない形です", filepath.Base(name))
		}
		p := &pack{path: strings.TrimSuffix(name, ".idx") + ".pack", index: index}
		p.count = int(binary.BigEndian.Uint32(index[idxHead-4:]))
		if len(index) < idxHead+p.count*28+40 {
			return nil, fmt.Errorf("%s: %w", filepath.Base(name), errPack)
		}
		packs = append(packs, p)
	}
	r.packs = packs
	return packs, nil
}

func (p *pack) name(i int) string { return hex.EncodeToString(p.index[idxHead+i*20:][:20]) }

// first は、hash 以上の名前が始まるところ。名前は順に並んでいる。
func (p *pack) first(hash string) int {
	return sort.Search(p.count, func(i int) bool { return p.name(i) >= hash })
}

// offset は、pack の中の場所。2 GiB から先は、別の表にある。
func (p *pack) offset(i int) (int64, error) {
	at := binary.BigEndian.Uint32(p.index[idxHead+p.count*24+i*4:])
	if at&0x80000000 == 0 {
		return int64(at), nil
	}
	far := idxHead + p.count*28 + int(at&0x7fffffff)*8
	if far+8 > len(p.index)-40 {
		return 0, errPack
	}
	return int64(binary.BigEndian.Uint64(p.index[far:])), nil
}

// readPacked は、pack の中から探す。なければ、種類が空になる。
func (r *Repo) readPacked(hash string) (string, []byte, error) {
	packs, err := r.loadPacks()
	if err != nil {
		return "", nil, err
	}
	for _, p := range packs {
		i := p.first(hash)
		if i == p.count || p.name(i) != hash {
			continue
		}
		at, err := p.offset(i)
		if err != nil {
			return "", nil, err
		}
		file, err := os.Open(p.path)
		if err != nil {
			return "", nil, err
		}
		defer file.Close()
		return r.unpack(file, at, 0)
	}
	return "", nil, nil
}

// unpack は 1 つ取り出す。「あれの、ここだけ違う」と書いてあれば、あれを先に取り出す。
func (r *Repo) unpack(file *os.File, at int64, depth int) (string, []byte, error) {
	if depth > 5000 || at < 12 {
		return "", nil, errPack
	}
	head := make([]byte, 64)
	n, err := file.ReadAt(head, at)
	if err != nil && !errors.Is(err, io.EOF) {
		return "", nil, err
	}
	in := bytes.NewReader(head[:n])
	first, err := in.ReadByte()
	if err != nil {
		return "", nil, errPack
	}
	size := int64(first & 15)
	for shift, b := 4, first; b&0x80 != 0; shift += 7 {
		if b, err = in.ReadByte(); err != nil || shift > 50 {
			return "", nil, errPack
		}
		size |= int64(b&0x7f) << shift
	}

	var kind string
	var base []byte
	switch first >> 4 & 7 {
	case 1:
		kind = "commit"
	case 2:
		kind = "tree"
	case 3:
		kind = "blob"
	case 4:
		kind = "tag"
	case 6: // 同じ pack の、いくつか前
		var back int64
		for {
			b, err := in.ReadByte()
			if err != nil || back > 1<<50 {
				return "", nil, errPack
			}
			back |= int64(b & 0x7f)
			if b&0x80 == 0 {
				break
			}
			back = (back + 1) << 7
		}
		if back <= 0 {
			return "", nil, errPack
		}
		kind, base, err = r.unpack(file, at-back, depth+1)
	case 7: // 名前で指す
		raw := make([]byte, 20)
		if _, err := io.ReadFull(in, raw); err != nil {
			return "", nil, errPack
		}
		kind, base, err = r.Read(hex.EncodeToString(raw))
	default:
		return "", nil, errPack
	}
	if err != nil && !errors.Is(err, io.EOF) {
		return "", nil, err
	}

	start := at + int64(n-in.Len())
	z, err := zlib.NewReader(io.NewSectionReader(file, start, 1<<62-start))
	if err != nil {
		return "", nil, fmt.Errorf("%w: %w", errPack, err)
	}
	data, err := io.ReadAll(io.LimitReader(z, size+1))
	if err != nil {
		return "", nil, fmt.Errorf("%w: %w", errPack, err)
	}
	if int64(len(data)) != size {
		return "", nil, errPack
	}
	if first>>4&7 >= 6 {
		data, err = patch(base, data)
	}
	return kind, data, err
}

// patch は、「元のここからここまでを写す」と「これを足す」の並びを、順にやる。
func patch(base, delta []byte) ([]byte, error) {
	from, n := binary.Uvarint(delta)
	if n <= 0 || from != uint64(len(base)) {
		return nil, errPack
	}
	delta = delta[n:]
	to, n := binary.Uvarint(delta)
	if n <= 0 {
		return nil, errPack
	}
	delta = delta[n:]
	var out []byte
	for len(delta) > 0 {
		op := delta[0]
		delta = delta[1:]
		if op&0x80 == 0 {
			if op == 0 || int(op) > len(delta) {
				return nil, errPack
			}
			out = append(out, delta[:op]...)
			delta = delta[op:]
			continue
		}
		var at, size uint64
		for i := range 7 {
			if op>>i&1 == 0 {
				continue
			}
			if len(delta) == 0 {
				return nil, errPack
			}
			if i < 4 {
				at |= uint64(delta[0]) << (8 * i)
			} else {
				size |= uint64(delta[0]) << (8 * (i - 4))
			}
			delta = delta[1:]
		}
		if size == 0 {
			size = 0x10000
		}
		if at+size > uint64(len(base)) || uint64(len(out))+size > to {
			return nil, errPack
		}
		out = append(out, base[at:at+size]...)
	}
	if uint64(len(out)) != to {
		return nil, errPack
	}
	return out, nil
}

// startingWith は、名前の頭が合うオブジェクトを、ばらのものからも pack からも集める。
func (r *Repo) startingWith(head string) ([]string, error) {
	loose, err := filepath.Glob(filepath.Join(r.Dir, "objects", head[:2], head[2:]+"*"))
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for _, path := range loose {
		seen[head[:2]+filepath.Base(path)] = true
	}
	packs, err := r.loadPacks()
	if err != nil {
		return nil, err
	}
	for _, p := range packs {
		for i := p.first(head); i < p.count && strings.HasPrefix(p.name(i), head); i++ {
			seen[p.name(i)] = true
		}
	}
	var found []string
	for hash := range seen {
		found = append(found, hash)
	}
	return found, nil
}
