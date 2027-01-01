package main

import (
	"compress/gzip"
	"context"
	"hash/fnv"
	"io/fs"
	"math/rand/v2"
	"net/http"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Backend は回す先の 1 台の、今の様子。
type Backend struct {
	URL    *url.URL
	Weight int
	Down   atomic.Bool
	Active atomic.Int64
	Served atomic.Int64
	Failed atomic.Int64
	misses int // 調べる係だけが触る
	credit int // Pool.mu で守る
}

// Pool は 1 つの道の、回す先の集まり。
type Pool struct {
	Route    Route
	Backends []*Backend
	mu       sync.Mutex
}

// NewPool は設定から作る。URL は、もう調べてある。
func NewPool(route Route) *Pool {
	p := &Pool{Route: route}
	for _, s := range route.Servers {
		u, _ := url.Parse(s.URL)
		p.Backends = append(p.Backends, &Backend{URL: u, Weight: s.Weight})
	}
	return p
}

// Pick は次に回す先。tried にあるものと、止まっているものは選ばない。なければ nil。
func (p *Pool) Pick(who string, tried map[*Backend]bool) *Backend {
	var ready []*Backend
	for _, b := range p.Backends {
		if !b.Down.Load() && !tried[b] {
			ready = append(ready, b)
		}
	}
	if len(ready) == 0 {
		return nil
	}
	switch p.Route.Policy {
	case "least":
		best := ready[0]
		for _, b := range ready[1:] {
			// 重さの分だけ、多く持ってもよい
			if b.Active.Load()*int64(best.Weight) < best.Active.Load()*int64(b.Weight) {
				best = b
			}
		}
		return best
	case "sticky":
		// 誰かが止まっても、ほかの人の行き先は変わらない選び方（ランデブーハッシュ）
		var best *Backend
		var top uint64
		for _, b := range ready {
			h := fnv.New64a()
			h.Write([]byte(who + "\x00" + b.URL.String()))
			// FNV は下のほうの字の違いが上のほうに出にくいので、もう一度混ぜる
			x := h.Sum64()
			x ^= x >> 33
			x *= 0xff51afd7ed558ccd
			x ^= x >> 33
			if best == nil || x > top {
				best, top = b, x
			}
		}
		return best
	case "tabun":
		return ready[rand.IntN(len(ready))]
	}
	// 重さ付きの順番。同じところが続かないように、なめらかに混ぜる（nginx と同じ方法）
	p.mu.Lock()
	defer p.mu.Unlock()
	total := 0
	best := ready[0]
	for _, b := range ready {
		b.credit += b.Weight
		total += b.Weight
		if b.credit > best.credit {
			best = b
		}
	}
	best.credit -= total
	return best
}

// Watch は、止まっているものを外し、直ったら戻す。ctx が終わるまで続ける。
func (p *Pool) Watch(ctx context.Context, client *http.Client, tell func(*Backend, bool)) {
	if p.Route.Health.Path == "" {
		return
	}
	for {
		var wg sync.WaitGroup
		for _, b := range p.Backends {
			wg.Add(1)
			go func() {
				defer wg.Done()
				ok := probe(ctx, client, b.URL.JoinPath(p.Route.Health.Path).String(), time.Duration(p.Route.Health.Every))
				if ok {
					b.misses = 0
				} else {
					b.misses++
				}
				if down := b.misses >= p.Route.Health.Fails; ctx.Err() == nil && b.Down.Swap(down) != down {
					tell(b, down)
				}
			}()
		}
		wg.Wait()
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Duration(p.Route.Health.Every)):
		}
	}
}

func probe(ctx context.Context, client *http.Client, address string, patience time.Duration) bool {
	ctx, cancel := context.WithTimeout(ctx, patience)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return false
	}
	response, err := client.Do(request)
	if err != nil {
		return false
	}
	response.Body.Close()
	return response.StatusCode < 400
}

// Buckets は、1 人ずつのバケツ。水がたまっている分だけ頼める。
type Buckets struct {
	limit Limit
	mu    sync.Mutex
	all   map[string]*bucket
	swept time.Time
}

type bucket struct {
	water float64
	at    time.Time
}

// Take は 1 杯くむ。空なら、次にくめるまでの時間を返す。
func (b *Buckets) Take(who string, now time.Time) (bool, time.Duration) {
	if b.limit.PerSecond == 0 {
		return true, 0
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.all == nil {
		b.all = map[string]*bucket{}
	}
	full := time.Duration(b.limit.Burst / b.limit.PerSecond * float64(time.Second))
	if now.Sub(b.swept) > full {
		// もう満タンに戻っている人の分は、覚えておかなくてよい
		for name, one := range b.all {
			if now.Sub(one.at) > full {
				delete(b.all, name)
			}
		}
		b.swept = now
	}
	one := b.all[who]
	if one == nil {
		one = &bucket{b.limit.Burst, now}
		b.all[who] = one
	}
	one.water = min(b.limit.Burst, one.water+now.Sub(one.at).Seconds()*b.limit.PerSecond)
	one.at = now
	if one.water < 1 {
		return false, time.Duration((1 - one.water) / b.limit.PerSecond * float64(time.Second))
	}
	one.water--
	return true, 0
}

// shelf は、返事を覚えておく棚。
type shelf struct {
	mu    sync.Mutex
	all   map[string]*answer
	bytes int
}

type answer struct {
	header http.Header
	body   []byte
	at     time.Time
}

// 1 つの道で覚えておく量。1 つの返事の量。全部だめなときに、古い返事を出してよい時間
const (
	shelfSize  = 64 << 20
	answerSize = 1 << 20
	staleTime  = time.Hour
)

func (s *shelf) get(key string) *answer {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.all[key]
}

func (s *shelf) put(key string, a *answer) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.all == nil {
		s.all = map[string]*answer{}
	}
	s.drop(key)
	s.all[key] = a
	s.bytes += len(a.body) + answerCost
	// あふれたら、どれからでも捨てる。また聞けばよい
	for old := range s.all {
		if s.bytes <= shelfSize {
			break
		}
		if old != key {
			s.drop(old)
		}
	}
}

// 中身のほかに、ヘッダーなどにかかる分
const answerCost = 2048

func (s *shelf) drop(key string) {
	if a := s.all[key]; a != nil {
		s.bytes -= len(a.body) + answerCost
		delete(s.all, key)
	}
}

// tape は、流しながら、覚えておけそうな返事を写しておく。
type tape struct {
	http.ResponseWriter
	header http.Header
	body   []byte
	asked  bool
}

func (t *tape) WriteHeader(status int) {
	h := t.Header()
	if !t.asked && status >= 200 {
		t.asked = true
		control := strings.ToLower(strings.Join(h.Values("Cache-Control"), ","))
		private := strings.Contains(control, "no-store") || strings.Contains(control, "private") || strings.Contains(control, "no-cache")
		vary := strings.Join(h.Values("Vary"), ",")
		if status == http.StatusOK && !private && len(h["Set-Cookie"]) == 0 && (vary == "" || strings.EqualFold(vary, "Accept-Encoding")) {
			t.header = h.Clone()
		}
	}
	t.ResponseWriter.WriteHeader(status)
}

func (t *tape) Write(data []byte) (int, error) {
	if !t.asked {
		t.WriteHeader(http.StatusOK)
	}
	if t.header != nil {
		if t.body = append(t.body, data...); len(t.body) > answerSize {
			t.header, t.body = nil, nil
		}
	}
	return t.ResponseWriter.Write(data)
}

func (t *tape) Unwrap() http.ResponseWriter { return t.ResponseWriter }

// dress は、出ていく直前の返事に、ヘッダーを付けて、縮める。
type dress struct {
	http.ResponseWriter
	headers map[string]string
	squeeze bool // 縮めてもよい相手か
	zip     *gzip.Writer
	asked   bool
}

func (d *dress) WriteHeader(status int) {
	if d.asked || status < 200 {
		d.ResponseWriter.WriteHeader(status)
		return
	}
	d.asked = true
	h := d.Header()
	if d.squeeze && wordy(h.Get("Content-Type")) {
		h.Add("Vary", "Accept-Encoding")
		small, err := strconv.Atoi(h.Get("Content-Length"))
		if status == http.StatusOK && h.Get("Content-Encoding") == "" && (err != nil || small > 500) {
			h.Set("Content-Encoding", "gzip")
			h.Del("Content-Length")
			h.Del("Accept-Ranges")
			if tag := h.Get("ETag"); tag != "" && !strings.HasPrefix(tag, "W/") {
				h.Set("ETag", "W/"+tag)
			}
			d.zip = gzip.NewWriter(d.ResponseWriter)
		}
	}
	for name, value := range d.headers {
		if value == "" {
			h[http.CanonicalHeaderKey(name)] = nil // nil にしておくと、あとから自動でも付かない
		} else {
			h.Set(name, value)
		}
	}
	d.ResponseWriter.WriteHeader(status)
}

func wordy(kind string) bool {
	kind, _, _ = strings.Cut(strings.ToLower(kind), ";")
	switch kind = strings.TrimSpace(kind); kind {
	case "application/json", "application/javascript", "application/xml", "image/svg+xml":
		return true
	case "text/event-stream":
		return false
	}
	return strings.HasPrefix(kind, "text/") || strings.HasSuffix(kind, "+json") || strings.HasSuffix(kind, "+xml")
}

func (d *dress) Write(data []byte) (int, error) {
	if !d.asked {
		if d.Header().Get("Content-Type") == "" {
			d.Header().Set("Content-Type", http.DetectContentType(data))
		}
		d.WriteHeader(http.StatusOK)
	}
	if d.zip != nil {
		return d.zip.Write(data)
	}
	return d.ResponseWriter.Write(data)
}

// FlushError は、少しずつ届く返事を、縮めながらでも、ためずに出す。
func (d *dress) FlushError() error {
	if d.zip != nil {
		if err := d.zip.Flush(); err != nil {
			return err
		}
	}
	return http.NewResponseController(d.ResponseWriter).Flush()
}

func (d *dress) close() {
	if d.zip != nil {
		_ = d.zip.Close()
	}
}

func (d *dress) Unwrap() http.ResponseWriter { return d.ResponseWriter }

// open は、フォルダーの中だけを見せる。「.」で始まるものと、目次のないフォルダーの中身は見せない。
func open(folder string) (http.Handler, error) {
	root, err := os.OpenRoot(folder)
	if err != nil {
		return nil, err
	}
	return http.FileServerFS(shown{root.FS()}), nil
}

type shown struct{ fs.FS }

func (s shown) Open(name string) (fs.File, error) {
	for part := range strings.SplitSeq(name, "/") {
		if strings.HasPrefix(part, ".") && part != "." {
			return nil, fs.ErrNotExist
		}
	}
	file, err := s.FS.Open(name)
	if err != nil {
		// 外へ出るリンクなども、ないことにする
		return nil, fs.ErrNotExist
	}
	if info, err := file.Stat(); err == nil && info.IsDir() {
		if _, err := fs.Stat(s.FS, path.Join(name, "index.html")); err != nil {
			file.Close()
			return nil, fs.ErrNotExist
		}
	}
	return file, nil
}
