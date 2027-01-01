package main

import (
	"fmt"
	"strings"
)

// Edit は 1 行の変化。Op は ' '、'-'、'+' のどれか。
type Edit struct {
	Op   byte
	Text string
}

// Diff は Myers の方法で、いちばん少ない変更を探す。
func Diff(a, b []string) []Edit {
	n, m := len(a), len(b)
	limit := n + m
	v := make([]int, 2*limit+2)
	var trace [][]int
	found := false
	for d := 0; d <= limit && !found; d++ {
		trace = append(trace, append([]int(nil), v...))
		for k := -d; k <= d; k += 2 {
			var x int
			if k == -d || (k != d && v[limit+k-1] < v[limit+k+1]) {
				x = v[limit+k+1]
			} else {
				x = v[limit+k-1] + 1
			}
			y := x - k
			for x < n && y < m && a[x] == b[y] {
				x, y = x+1, y+1
			}
			v[limit+k] = x
			if x >= n && y >= m {
				found = true
				break
			}
		}
	}
	// 終わりから始まりへ、来た道を戻る
	var back []Edit
	x, y := n, m
	for d := len(trace) - 1; d >= 0; d-- {
		v, k := trace[d], x-y
		prev := k - 1
		if k == -d || (k != d && v[limit+k-1] < v[limit+k+1]) {
			prev = k + 1
		}
		px := v[limit+prev]
		py := px - prev
		for x > px && y > py && x > 0 && y > 0 {
			x, y = x-1, y-1
			back = append(back, Edit{' ', a[x]})
		}
		if d == 0 {
			break
		}
		if x == px {
			y--
			back = append(back, Edit{'+', b[y]})
		} else {
			x--
			back = append(back, Edit{'-', a[x]})
		}
	}
	for i, j := 0, len(back)-1; i < j; i, j = i+1, j-1 {
		back[i], back[j] = back[j], back[i]
	}
	return back
}

// Unified は patch コマンドがそのまま使える形にする。
func Unified(path, before, after string, isNew, isGone bool) string {
	if before == after {
		return ""
	}
	if strings.ContainsRune(before+after, 0) {
		return fmt.Sprintf("%s は文字のファイルではないので、違いは出しません\n", path)
	}
	split := func(s string) []string {
		all := strings.SplitAfter(s, "\n")
		if all[len(all)-1] == "" {
			all = all[:len(all)-1]
		}
		return all
	}
	edits := Diff(split(before), split(after))
	from, to := "a/"+path, "b/"+path
	if isNew {
		from = "/dev/null"
	}
	if isGone {
		to = "/dev/null"
	}
	var out strings.Builder
	fmt.Fprintf(&out, "--- %s\n+++ %s\n", from, to)
	const around = 3
	oldLine, newLine := 1, 1
	for i := 0; i < len(edits); {
		if edits[i].Op == ' ' {
			i, oldLine, newLine = i+1, oldLine+1, newLine+1
			continue
		}
		start := max(0, i-around)
		for j := start; j < i; j++ {
			oldLine, newLine = oldLine-1, newLine-1
		}
		end, quiet := i, 0
		for end < len(edits) && quiet <= 2*around {
			if edits[end].Op == ' ' {
				quiet++
			} else {
				quiet = 0
			}
			end++
		}
		end -= max(0, quiet-around)
		var olds, news int
		var body strings.Builder
		for _, e := range edits[start:end] {
			if e.Op != '+' {
				olds++
			}
			if e.Op != '-' {
				news++
			}
			body.WriteByte(e.Op)
			body.WriteString(e.Text)
			if !strings.HasSuffix(e.Text, "\n") {
				body.WriteString("\n\\ No newline at end of file\n")
			}
		}
		at := func(line, count int) string {
			if count == 0 {
				line--
			}
			return fmt.Sprintf("%d,%d", line, count)
		}
		fmt.Fprintf(&out, "@@ -%s +%s @@\n%s", at(oldLine, olds), at(newLine, news), body.String())
		oldLine, newLine, i = oldLine+olds, newLine+news, end
	}
	return out.String()
}
