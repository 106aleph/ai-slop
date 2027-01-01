package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/http/httputil"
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
			l.sorry(w, words, status)
			return
		}
		tried[b] = true
		server = b.URL.String()
		if body != nil {
			r.Body = io.NopCloser(bytes.NewReader(body))
			r.ContentLength = int64(len(body))
		}
		if p.pass(w, r, l, b, len(tried) < tries) {
			return
		}
	}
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
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		fmt.Fprintf(w, "slopproxy（%s 前から動いています）\n", time.Since(p.started).Round(time.Second))
		for _, l := range p.state.Load().lanes {
			fmt.Fprintf(w, "\n%s%s（%s）　断った %d、行き先なし %d\n", l.Route.Host, l.Route.Path, l.Route.Policy, l.refused.Load(), l.empty.Load())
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
