package main

import (
	"context"
	"hash/fnv"
	"math/rand/v2"
	"net/http"
	"net/url"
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
