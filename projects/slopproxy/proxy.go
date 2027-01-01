package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"html/template"
	"io"
	"log/slog"
	"math"
	"math/rand/v2"
	"net"
	"net/http"
	"net/http/httputil"
	"path"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Proxy は受け取って、回して、数える。設定は、動かしたまま入れ替えられる。
type Proxy struct {
	log     *slog.Logger
	state   atomic.Pointer[state]
	mu      sync.Mutex
	started time.Time
	minute  minute
}

// minute は、この 1 分に来た頼みを、1 秒ごとに数える。
type minute struct {
	mu    sync.Mutex
	last  int64
	asked [60]int
	bad   [60]int
}

func (m *minute) add(now int64, bad bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.turn(now)
	m.asked[now%60]++
	if bad {
		m.bad[now%60]++
	}
}

// turn は、過ぎた秒を 0 に戻す。
func (m *minute) turn(now int64) {
	for m.last = max(m.last, now-60); m.last < now; {
		m.last++
		m.asked[m.last%60], m.bad[m.last%60] = 0, 0
	}
}

type state struct {
	lanes []*lane
	stop  context.CancelFunc
}

type lane struct {
	*Pool
	buckets   Buckets
	transport *http.Transport
	refused   atomic.Int64 // 頼みすぎで断った数
	empty     atomic.Int64 // 回す先がなかった数
	hits      atomic.Int64 // 覚えていた返事で済んだ数
	shelf     shelf
	files     http.Handler
	statuses  [6]atomic.Int64
	slow      histogram
}

// 時間の区切り（秒）
var bounds = [...]float64{0.005, 0.025, 0.1, 0.5, 2.5, 10}

type histogram struct {
	counts [len(bounds) + 1]atomic.Int64
	micros atomic.Int64
}

func (h *histogram) add(d time.Duration) {
	i := 0
	for i < len(bounds) && d.Seconds() > bounds[i] {
		i++
	}
	h.counts[i].Add(1)
	h.micros.Add(d.Microseconds())
}

// NewProxy は、まだ何も回さない。Use で設定を入れる。
func NewProxy(log *slog.Logger) *Proxy { return &Proxy{log: log, started: time.Now()} }

// Use は設定を入れ替える。途中の頼みは、前の設定のまま最後まで終わる。
func (p *Proxy) Use(c *Config) {
	p.mu.Lock()
	defer p.mu.Unlock()
	ctx, stop := context.WithCancel(context.Background())
	next := &state{stop: stop}
	for _, route := range c.Routes {
		l := &lane{Pool: NewPool(route), buckets: Buckets{limit: route.Limit}, transport: &http.Transport{
			DialContext:           (&net.Dialer{Timeout: 3 * time.Second}).DialContext,
			ResponseHeaderTimeout: time.Duration(route.Timeout),
			MaxIdleConnsPerHost:   64,
			IdleConnTimeout:       60 * time.Second,
		}}
		if route.Files != "" {
			files, err := open(route.Files)
			if err != nil {
				p.log.Error("フォルダーを開けません", "error", err)
				files = http.NotFoundHandler()
			}
			if route.Strip {
				files = http.StripPrefix(strings.TrimSuffix(route.Path, "/"), files)
			}
			l.files = files
		}
		next.lanes = append(next.lanes, l)
		go l.Watch(ctx, &http.Client{Transport: l.transport}, func(b *Backend, down bool) {
			if down {
				p.log.Warn("外しました", "server", b.URL.String())
			} else {
				p.log.Info("戻しました", "server", b.URL.String())
			}
		})
	}
	if old := p.state.Swap(next); old != nil {
		old.stop()
		for _, l := range old.lanes {
			l.transport.CloseIdleConnections()
		}
	}
}

func (p *Proxy) find(r *http.Request) *lane {
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	for _, l := range p.state.Load().lanes {
		path := strings.TrimSuffix(l.Route.Path, "/")
		if (l.Route.Host == "" || strings.EqualFold(l.Route.Host, host)) && (r.URL.Path == path || strings.HasPrefix(r.URL.Path, path+"/")) {
			return l
		}
	}
	return nil
}

// watcher は、返した番号を覚えておく。
type watcher struct {
	http.ResponseWriter
	status int
	done   bool // 最後まで流せた
}

func (w *watcher) WriteHeader(status int) {
	if w.status == 0 || w.status == http.StatusContinue {
		w.status = status
	}
	w.ResponseWriter.WriteHeader(status)
}
func (w *watcher) Write(data []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(data)
}

// Unwrap があると、少しずつ流すことや、WebSocket への切り替えもできる。
func (w *watcher) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// 何度やっても同じ結果になる頼みだけは、送ったあとで切れても、やり直してよい
func repeatable(method string) bool {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodOptions, http.MethodPut, http.MethodDelete:
		return true
	}
	return false
}

const keep = 1 << 20

func (p *Proxy) ServeHTTP(out http.ResponseWriter, r *http.Request) {
	start := time.Now()
	w := &watcher{ResponseWriter: out}
	l := p.find(r)
	if l == nil {
		http.Error(w, "行き先がありません", http.StatusNotFound)
		return
	}
	var server string
	defer func() {
		took := time.Since(start)
		l.statuses[min(5, max(0, w.status/100))].Add(1)
		l.slow.add(took)
		p.minute.add(start.Unix(), w.status >= 500)
		p.log.Info("頼み", "method", r.Method, "path", r.URL.Path, "status", w.status, "server", server, "ms", took.Milliseconds())
	}()
	who, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		who = r.RemoteAddr
	}
	if ok, wait := l.buckets.Take(who, start); !ok {
		l.refused.Add(1)
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
		http.Error(w, "頼みすぎです。少し待ってください", http.StatusTooManyRequests)
		return
	}

	squeeze := l.Route.Gzip && r.Method != http.MethodHead && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") && r.Header.Get("Range") == ""
	clothes := &dress{ResponseWriter: out, headers: l.Route.Headers, squeeze: squeeze}
	defer clothes.close()
	w.ResponseWriter = clothes
	if slop := l.Route.Slop; rand.Float64() < slop.Slow {
		select {
		case <-time.After(time.Duration(slop.By)):
		case <-r.Context().Done():
		}
	}
	if rand.Float64() < l.Route.Slop.Fail {
		l.sorry(w, "たぶん、いま混んでいます", http.StatusServiceUnavailable)
		return
	}
	if l.Route.Redirect != "" {
		rest := r.URL.EscapedPath()
		if l.Route.Strip {
			rest = strings.TrimPrefix(rest, strings.TrimSuffix(l.Route.Path, "/"))
		}
		to := strings.TrimSuffix(l.Route.Redirect, "/") + "/" + strings.TrimLeft(rest, "/")
		if r.URL.RawQuery != "" {
			to += "?" + r.URL.RawQuery
		}
		http.Redirect(w, r, to, http.StatusTemporaryRedirect)
		return
	}
	if l.files != nil {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "見るだけです", http.StatusMethodNotAllowed)
			return
		}
		if l.Route.Strip && l.Route.Path != "/" && r.URL.Path == strings.TrimSuffix(l.Route.Path, "/") {
			// 最後の / がないと、中のリンクがずれる
			http.Redirect(w, r, path.Base(r.URL.Path)+"/", http.StatusMovedPermanently)
			return
		}
		server = "files"
		l.files.ServeHTTP(w, r)
		return
	}

	// だれに返しても同じはずの頼みだけを、覚えておく
	var old *answer
	key := r.Host + r.URL.RequestURI()
	if l.Route.Cache > 0 && r.Method == http.MethodGet && r.Header.Get("Cookie") == "" && r.Header.Get("Authorization") == "" && r.Header.Get("Range") == "" && r.Header.Get("Upgrade") == "" {
		if old = l.shelf.get(key); old != nil && start.Sub(old.at) < time.Duration(l.Route.Cache) {
			l.hits.Add(1)
			server = "覚えていた"
			old.write(w, r, "hit")
			return
		}
		if old != nil && start.Sub(old.at) > staleTime {
			old = nil
		}
		// 縮んだものや「変わっていない」だけを覚えても、次の人に渡せない
		r.Header.Del("Accept-Encoding")
		r.Header.Del("If-None-Match")
		r.Header.Del("If-Modified-Since")
		record := &tape{ResponseWriter: w.ResponseWriter}
		w.ResponseWriter = record
		defer func() {
			if size := record.header.Get("Content-Length"); record.header != nil && w.done && r.Context().Err() == nil && (size == "" || size == strconv.Itoa(len(record.body))) {
				l.shelf.put(key, &answer{record.header, record.body, start})
			}
		}()
	}

	// 中身が小さければ取っておく。やり直すときに、もう一度送るため
	tries := l.Route.Retries + 1
	var body []byte
	if r.Body != nil && r.Body != http.NoBody && tries > 1 {
		head, err := io.ReadAll(io.LimitReader(r.Body, keep+1))
		if err != nil {
			http.Error(w, "最後まで届きませんでした", http.StatusBadRequest)
			return
		}
		if len(head) > keep {
			tries = 1
			r.Body = struct {
				io.Reader
				io.Closer
			}{io.MultiReader(bytes.NewReader(head), r.Body), r.Body}
		} else {
			body = head
		}
	}

	tried := map[*Backend]bool{}
	for {
		b := l.Pick(who, tried)
		if b == nil {
			l.empty.Add(1)
			status, words := http.StatusServiceUnavailable, "動いているサーバーがありません"
			if len(tried) > 0 {
				status, words = http.StatusBadGateway, "サーバーにつながりませんでした"
			}
			if old != nil {
				// 全部だめでも、さっきの答えなら言える
				old.write(w, r, "stale")
				return
			}
			l.sorry(w, words, status)
			return
		}
		tried[b] = true
		server = b.URL.String()
		if body != nil {
			r.Body = io.NopCloser(bytes.NewReader(body))
			r.ContentLength = int64(len(body))
		}
		// 古い答えがあるときは、だめでもここへ戻ってくる
		if p.pass(w, r, l, b, len(tried) < tries || old != nil) {
			w.done = true
			return
		}
	}
}

// write は、覚えておいた返事を渡す。
func (a *answer) write(w http.ResponseWriter, r *http.Request, how string) {
	h := w.Header()
	for name, values := range a.header {
		h[name] = slices.Clone(values)
	}
	h.Set("Age", strconv.Itoa(int(time.Since(a.at).Seconds())))
	h.Set("X-Slop-Cache", how)
	tag := strings.TrimPrefix(h.Get("ETag"), "W/")
	if tag != "" && strings.TrimPrefix(r.Header.Get("If-None-Match"), "W/") == tag {
		h.Del("Content-Length")
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(a.body)
}

// sorry は、用意してあるおわびのページを見せる。なければ、わけだけを書く。
func (l *lane) sorry(w http.ResponseWriter, words string, status int) {
	if l.Route.sorry == nil {
		http.Error(w, words, status)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write(l.Route.sorry)
}

// pass は 1 台に渡す。やり直してよい失敗なら false を返し、まだ何も書いていない。
func (p *Proxy) pass(w *watcher, r *http.Request, l *lane, b *Backend, more bool) (done bool) {
	b.Active.Add(1)
	b.Served.Add(1)
	defer b.Active.Add(-1)
	done = true
	proxy := &httputil.ReverseProxy{
		Transport:     l.transport,
		FlushInterval: -1,
		ErrorLog:      slog.NewLogLogger(p.log.Handler(), slog.LevelWarn),
		Rewrite: func(pr *httputil.ProxyRequest) {
			if l.Route.Strip {
				path := strings.TrimSuffix(l.Route.Path, "/")
				pr.Out.URL.Path = "/" + strings.TrimPrefix(strings.TrimPrefix(pr.Out.URL.Path, path), "/")
				pr.Out.URL.RawPath = ""
			}
			pr.SetURL(b.URL)
			pr.Out.Host = pr.In.Host
			// 相手が書いてきた X-Forwarded-* は信じずに、書き直す
			pr.SetXForwarded()
		},
		ErrorHandler: func(_ http.ResponseWriter, _ *http.Request, err error) {
			if r.Context().Err() != nil {
				w.status = 499 // 頼んだ人が、待たずに帰った
				return
			}
			b.Failed.Add(1)
			var dial *net.OpError
			unsent := errors.As(err, &dial) && dial.Op == "dial"
			if more && (unsent || repeatable(r.Method)) {
				done = false
				return
			}
			var late interface{ Timeout() bool }
			if errors.As(err, &late) && late.Timeout() {
				l.sorry(w, "サーバーが時間までに答えませんでした", http.StatusGatewayTimeout)
				return
			}
			l.sorry(w, "サーバーにつながりませんでした", http.StatusBadGateway)
		},
	}
	proxy.ServeHTTP(w, r)
	return done
}

// Admin は、様子を見るための小さなページと、Prometheus 用の数字。
func (p *Proxy) Admin() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.Header.Get("Accept"), "text/html") {
			p.page(w)
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		fmt.Fprintf(w, "slopproxy（%s 前から動いています）\n", time.Since(p.started).Round(time.Second))
		for _, l := range p.state.Load().lanes {
			fmt.Fprintf(w, "\n%s%s（%s）　断った %d、行き先なし %d、覚えていた %d\n", l.Route.Host, l.Route.Path, l.way(), l.refused.Load(), l.empty.Load(), l.hits.Load())
			for _, b := range l.Backends {
				word := "動いています"
				if b.Down.Load() {
					word = "止まっています"
				}
				fmt.Fprintf(w, "  %s　%s　今 %d、全部で %d、失敗 %d\n", b.URL, word, b.Active.Load(), b.Served.Load(), b.Failed.Load())
			}
		}
	})
	mux.HandleFunc("GET /metrics", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		lanes := p.state.Load().lanes
		family := func(name, kind, help string, each func(l *lane, label string)) {
			fmt.Fprintf(w, "# HELP slopproxy_%s %s\n# TYPE slopproxy_%s %s\n", name, help, name, kind)
			for _, l := range lanes {
				each(l, fmt.Sprintf("route=%q", l.Route.Host+l.Route.Path))
			}
		}
		family("responses_total", "counter", "返した数", func(l *lane, label string) {
			for i := 1; i <= 5; i++ {
				fmt.Fprintf(w, "slopproxy_responses_total{%s,status=\"%dxx\"} %d\n", label, i, l.statuses[i].Load())
			}
		})
		family("refused_total", "counter", "頼みすぎで断った数", func(l *lane, label string) {
			fmt.Fprintf(w, "slopproxy_refused_total{%s} %d\n", label, l.refused.Load())
		})
		family("cache_hits_total", "counter", "覚えていた返事で済んだ数", func(l *lane, label string) {
			fmt.Fprintf(w, "slopproxy_cache_hits_total{%s} %d\n", label, l.hits.Load())
		})
		family("seconds", "histogram", "かかった時間", func(l *lane, label string) {
			var sum int64
			for i := range l.slow.counts {
				sum += l.slow.counts[i].Load()
				edge := "+Inf"
				if i < len(bounds) {
					edge = strconv.FormatFloat(bounds[i], 'g', -1, 64)
				}
				fmt.Fprintf(w, "slopproxy_seconds_bucket{%s,le=\"%s\"} %d\n", label, edge, sum)
			}
			fmt.Fprintf(w, "slopproxy_seconds_sum{%s} %g\nslopproxy_seconds_count{%s} %d\n", label, float64(l.slow.micros.Load())/1e6, label, sum)
		})
		family("server_up", "gauge", "動いていれば 1", func(l *lane, label string) {
			for _, b := range l.Backends {
				up := 1
				if b.Down.Load() {
					up = 0
				}
				fmt.Fprintf(w, "slopproxy_server_up{%s,server=%q} %d\n", label, b.URL, up)
			}
		})
	})
	return mux
}

// way は、回し方か、行き先。
func (l *lane) way() string {
	switch {
	case l.Route.Files != "":
		return l.Route.Files
	case l.Route.Redirect != "":
		return l.Route.Redirect
	}
	return l.Route.Policy
}

var board = template.Must(template.New("").Parse(`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="2"><title>slopproxy</title><style>
:root { color-scheme: light dark; --ink: light-dark(#1d2b24, #e3ebe5); --paper: light-dark(#fbfcf8, #141a17); --line: light-dark(#b9c6bc, #3c4a42); --go: light-dark(#0b5c8a, #7cc4ee); --bad: light-dark(#b3261e, #ff9d94); }
* { box-sizing: border-box; }
body { margin: auto; max-width: 60rem; padding: 1rem 1.2rem 4rem; color: var(--ink); background: var(--paper); font: 1rem/1.7 "Hiragino Sans", "Noto Sans JP", sans-serif; overflow-wrap: anywhere; }
h1 { border-bottom: 4px double var(--line); margin: 0 0 1rem; font-size: 1.4rem; }
h1 small { font-weight: 400; font-size: .9rem; }
h2 { font-size: 1.1rem; margin: 2rem 0 .2rem; }
p { margin: 0 0 .5rem; font-size: .9rem; }
svg { display: block; width: 100%; height: 7rem; border-bottom: 1px solid var(--line); }
svg rect { fill: var(--go); } svg .bad { fill: var(--bad); }
ul { list-style: none; margin: 0; padding: 0; }
li { border-top: 1px solid var(--line); padding: .4rem 0; }
li.down b { color: var(--bad); text-decoration: line-through; }
meter { width: 100%; height: .8rem; display: block; }
</style></head><body><h1>slopproxy <small>{{.Up}} 前から</small></h1>
<p>この 1 分に {{.Sum}} 回、いちばん多い 1 秒に {{.Most}} 回</p>
<svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="1 秒ごとの頼みの数">{{range .Bars}}<rect x="{{.X}}" y="{{.Y}}" width="8" height="{{.H}}"/><rect class="bad" x="{{.X}}" y="{{.Z}}" width="8" height="{{.B}}"/>{{end}}</svg>
{{range .Lanes}}<h2>{{.Name}}</h2><p>{{.Way}}　断った {{.Refused}}　行き先なし {{.Empty}}　覚えていた {{.Hits}}</p>
<ul>{{range .Servers}}<li{{if .Down}} class="down"{{end}}><b>{{.URL}}</b>{{if .Down}} 止まっています{{end}}<br>今 {{.Active}}　全部で {{.Served}}　失敗 {{.Failed}}<meter min="0" max="{{.Most}}" value="{{.Served}}"></meter></li>{{end}}</ul>{{end}}
</body></html>`))

// page は、ブラウザーで見る様子。2 秒ごとに読み直す。
func (p *Proxy) page(w http.ResponseWriter) {
	type bar struct{ X, Y, H, Z, B int }
	type one struct {
		URL                          string
		Down                         bool
		Active, Served, Failed, Most int64
	}
	type road struct {
		Name, Way            string
		Refused, Empty, Hits int64
		Servers              []one
	}
	data := struct {
		Up        time.Duration
		Sum, Most int
		Bars      []bar
		Lanes     []road
	}{Up: time.Since(p.started).Round(time.Second)}
	now := time.Now().Unix()
	p.minute.mu.Lock()
	p.minute.turn(now)
	asked, bad := p.minute.asked, p.minute.bad
	p.minute.mu.Unlock()
	data.Most = slices.Max(asked[:])
	for i := range 60 {
		at := (now + 1 + int64(i)) % 60
		data.Sum += asked[at]
		h, b := 100*asked[at]/max(1, data.Most), 100*bad[at]/max(1, data.Most)
		data.Bars = append(data.Bars, bar{i*10 + 1, 100 - h, h, 100 - b, b})
	}
	for _, l := range p.state.Load().lanes {
		r := road{Name: l.Route.Host + l.Route.Path, Way: l.way(), Refused: l.refused.Load(), Empty: l.empty.Load(), Hits: l.hits.Load()}
		most := int64(1)
		for _, b := range l.Backends {
			most = max(most, b.Served.Load())
		}
		for _, b := range l.Backends {
			r.Servers = append(r.Servers, one{b.URL.String(), b.Down.Load(), b.Active.Load(), b.Served.Load(), b.Failed.Load(), most})
		}
		data.Lanes = append(data.Lanes, r)
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
	_ = board.Execute(w, data)
}
