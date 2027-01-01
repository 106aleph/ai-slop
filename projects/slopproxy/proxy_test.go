package main

import (
	"bufio"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// named は、自分の名前を返すだけのサーバー。
func named(t *testing.T, name string) *httptest.Server {
	t.Helper()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		fmt.Fprintf(w, "%s %s %s %s %s", name, r.Method, r.URL.Path, r.Header.Get("X-Forwarded-For"), body)
	}))
	t.Cleanup(s.Close)
	return s
}

func start(t *testing.T, routes ...Route) (*Proxy, string) {
	t.Helper()
	c := &Config{Routes: routes}
	if err := c.check(); err != nil {
		t.Fatal(err)
	}
	p := NewProxy(slog.New(slog.DiscardHandler))
	p.Use(c)
	t.Cleanup(func() { p.state.Load().stop() })
	s := httptest.NewServer(p)
	t.Cleanup(s.Close)
	return p, s.URL
}

func ask(t *testing.T, method, url, body string) (int, string) {
	t.Helper()
	request, _ := http.NewRequest(method, url, strings.NewReader(body))
	request.Header.Set("X-Forwarded-For", "6.6.6.6")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	return response.StatusCode, string(text)
}

func to(urls ...string) []Server {
	var all []Server
	for _, u := range urls {
		all = append(all, Server{URL: u, Weight: 1})
	}
	return all
}

func TestRoundIsSmooth(t *testing.T) {
	p := NewPool(Route{Policy: "round", Servers: []Server{{"http://a", 3}, {"http://b", 1}, {"http://c", 1}}})
	var order string
	for range 10 {
		order += p.Pick("", nil).URL.Host
	}
	if order != "abacaabaca" && order != "aabacaabac" && strings.Contains(order, "aaa") {
		t.Fatal(order)
	}
	if strings.Count(order, "a") != 6 || strings.Count(order, "b") != 2 {
		t.Fatal(order)
	}
}

func TestStickyMovesOnlyThoseWhoMust(t *testing.T) {
	p := NewPool(Route{Policy: "sticky", Servers: to("http://a", "http://b", "http://c")})
	before := map[string]*Backend{}
	share := map[*Backend]int{}
	for i := range 3000 {
		who := fmt.Sprintf("10.0.%d.%d", i/256, i%256)
		before[who] = p.Pick(who, nil)
		share[before[who]]++
	}
	for b, n := range share {
		if n < 800 || n > 1200 {
			t.Errorf("%s に %d 人、片寄っている", b.URL, n)
		}
	}
	p.Backends[0].Down.Store(true)
	for who, b := range before {
		if now := p.Pick(who, nil); b != p.Backends[0] && now != b {
			t.Fatalf("%s は動かなくてよいのに動いた", who)
		}
	}
}

func TestLeastPicksTheIdleOne(t *testing.T) {
	p := NewPool(Route{Policy: "least", Servers: to("http://a", "http://b")})
	p.Backends[0].Active.Store(2)
	p.Backends[1].Active.Store(1)
	if got := p.Pick("", nil).URL.Host; got != "b" {
		t.Fatal(got)
	}
}

func TestRoutes(t *testing.T) {
	a, b := named(t, "a"), named(t, "b")
	_, url := start(t, Route{Path: "/api", Strip: true, Servers: to(a.URL)}, Route{Host: "example.com", Servers: to(b.URL)})
	if code, text := ask(t, "GET", url+"/api/x", ""); code != 200 || text != "a GET /x 127.0.0.1 " {
		t.Errorf("%d %q", code, text)
	}
	if code, text := ask(t, "GET", url+"/api", ""); code != 200 || !strings.HasPrefix(text, "a GET / ") {
		t.Errorf("%d %q", code, text)
	}
	if code, _ := ask(t, "GET", url+"/apix", ""); code != 404 {
		t.Errorf("/apix は /api ではないのに %d", code)
	}
	request, _ := http.NewRequest("GET", url+"/", nil)
	request.Host = "EXAMPLE.com:80"
	response, err := http.DefaultClient.Do(request)
	if err != nil || response.StatusCode != 200 {
		t.Errorf("%v %v", response, err)
	}
}

func TestRetries(t *testing.T) {
	good := named(t, "良")
	dead := httptest.NewServer(nil)
	dead.Close()
	var hits atomic.Int64
	cut := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		hits.Add(1)
		c, _, _ := http.NewResponseController(w).Hijack()
		c.Close()
	}))
	defer cut.Close()
	_, url := start(t, Route{Path: "/dead", Retries: 1, Servers: to(dead.URL, good.URL)}, Route{Path: "/cut", Retries: 1, Servers: []Server{{cut.URL, 100}, {good.URL, 1}}}, Route{Path: "/only", Servers: to(dead.URL)})
	for range 6 {
		// つながらなかっただけなら、POST でもやり直せる。中身も、もう一度届く
		if code, text := ask(t, "POST", url+"/dead", "卵"); code != 200 || !strings.HasSuffix(text, "卵") {
			t.Fatalf("%d %q", code, text)
		}
	}
	if code, _ := ask(t, "GET", url+"/cut", ""); code != 200 {
		t.Errorf("GET はやり直せるはず: %d", code)
	}
	hits.Store(0)
	// 届いたかもしれない POST は、2 回送らない
	if code, _ := ask(t, "POST", url+"/cut", "注文"); code != 502 || hits.Load() != 1 {
		t.Errorf("%d、%d 回届いた", code, hits.Load())
	}
	if code, text := ask(t, "GET", url+"/only", ""); code != 502 || !strings.Contains(text, "つながりません") {
		t.Errorf("%d %q", code, text)
	}
}

func TestHealth(t *testing.T) {
	var sick atomic.Bool
	a := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if sick.Load() {
			w.WriteHeader(500)
		}
		fmt.Fprint(w, "a")
	}))
	defer a.Close()
	p, url := start(t, Route{Servers: to(a.URL), Health: Health{Path: "/", Every: Duration(10 * time.Millisecond), Fails: 2}})
	wait := func(want int) {
		t.Helper()
		for range 300 {
			if code, _ := ask(t, "GET", url, ""); code == want {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("%d にならない", want)
	}
	wait(200)
	sick.Store(true)
	wait(503)
	w := httptest.NewRecorder()
	p.Admin().ServeHTTP(w, httptest.NewRequest("GET", "/metrics", nil))
	if !strings.Contains(w.Body.String(), "slopproxy_server_up{route=\"/\",server=\""+a.URL+"\"} 0") {
		t.Error(w.Body.String())
	}
	sick.Store(false)
	wait(200)
}

func TestLimit(t *testing.T) {
	b := Buckets{limit: Limit{PerSecond: 2, Burst: 3}}
	now := time.Now()
	for i := range 3 {
		if ok, _ := b.Take("a", now); !ok {
			t.Fatal(i)
		}
	}
	if ok, wait := b.Take("a", now); ok || wait != 500*time.Millisecond {
		t.Fatal(ok, wait)
	}
	if ok, _ := b.Take("b", now); !ok {
		t.Error("別の人まで断った")
	}
	if ok, _ := b.Take("a", now.Add(500*time.Millisecond)); !ok {
		t.Error("待ったのに断った")
	}
	b.Take("c", now.Add(time.Hour))
	if len(b.all) != 1 {
		t.Errorf("古い人を %d 人覚えている", len(b.all))
	}
	_, url := start(t, Route{Servers: to(named(t, "a").URL), Limit: Limit{PerSecond: 0.01, Burst: 1}})
	ask(t, "GET", url, "")
	response, err := http.Get(url)
	if err != nil || response.StatusCode != 429 || response.Header.Get("Retry-After") != "100" {
		t.Errorf("%v %v", response, err)
	}
}

func TestStreamsAndUpgrades(t *testing.T) {
	go1 := make(chan struct{})
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Upgrade") == "echo" {
			w.Header().Set("Connection", "Upgrade")
			w.Header().Set("Upgrade", "echo")
			w.WriteHeader(101)
			c, rw, _ := http.NewResponseController(w).Hijack()
			defer c.Close()
			line, _ := rw.ReadString('\n')
			fmt.Fprint(c, "返事 "+line)
			return
		}
		fmt.Fprintln(w, "1 つ目")
		w.(http.Flusher).Flush()
		<-go1
		fmt.Fprintln(w, "2 つ目")
	}))
	defer s.Close()
	_, url := start(t, Route{Servers: to(s.URL)})
	response, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	lines := bufio.NewReader(response.Body)
	// 2 つ目を書く前に、1 つ目が届く
	if line, _ := lines.ReadString('\n'); line != "1 つ目\n" {
		t.Fatal(line)
	}
	close(go1)
	if line, _ := lines.ReadString('\n'); line != "2 つ目\n" {
		t.Fatal(line)
	}
	c, err := net.Dial("tcp", strings.TrimPrefix(url, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	fmt.Fprint(c, "GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n")
	in := bufio.NewReader(c)
	for {
		line, err := in.ReadString('\n')
		if err != nil {
			t.Fatal(err)
		}
		if line == "\r\n" {
			break
		}
	}
	fmt.Fprint(c, "もしもし\n")
	if line, _ := in.ReadString('\n'); line != "返事 もしもし\n" {
		t.Fatal(line)
	}
}

func TestSwapWhileBusy(t *testing.T) {
	a, b := named(t, "a"), named(t, "b")
	p, url := start(t, Route{Servers: to(a.URL)})
	var wg sync.WaitGroup
	var bad atomic.Int64
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 100 {
				response, err := http.Get(url)
				if err != nil || response.StatusCode != 200 {
					bad.Add(1)
					continue
				}
				_, _ = io.Copy(io.Discard, response.Body)
				response.Body.Close()
			}
		}()
	}
	for i := range 50 {
		c := &Config{Routes: []Route{{Servers: to([]string{a.URL, b.URL}[i%2])}}}
		_ = c.check()
		p.Use(c)
		time.Sleep(time.Millisecond)
	}
	wg.Wait()
	if bad.Load() > 0 {
		t.Errorf("入れ替えの間に %d 回失敗した", bad.Load())
	}
}

func TestConfig(t *testing.T) {
	for text, want := range map[string]string{
		`{"routes":[{"servers":[{"url":"http://a"}]}]}`: "",
		`{}`:                          "routes が 1 つもありません",
		`{"rotues":[]}`:               "rotues",
		`{"routes":[{"servers":[]}]}`: "servers がありません",
		`{"routes":[{"policy":"運"}]}`: "回し方はありません",
		`{"routes":[{"servers":[{"url":"a:80"}]}]}`:                              "URL ではありません",
		`{"routes":[{"timeout":"3"}]}`:                                           "時間として読めません",
		`{"routes":[{"path":"api","servers":[{"url":"http://a","weight":-1}]}]}`: "/ で始めて",
	} {
		path := filepath.Join(t.TempDir(), "c.json")
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		_, err := LoadConfig(path)
		if (want == "") != (err == nil) || (err != nil && !strings.Contains(err.Error(), want)) {
			t.Errorf("%s: %v", text, err)
		}
	}
}

func TestSorry(t *testing.T) {
	dead := httptest.NewServer(nil)
	dead.Close()
	page := t.TempDir() + "/sorry.html"
	if err := os.WriteFile(page, []byte("<h1>いま直しています</h1>"), 0o644); err != nil {
		t.Fatal(err)
	}
	_, url := start(t, Route{Servers: to(dead.URL), Sorry: page})
	response, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	// 見た目はおわびでも、だめだったことは、番号で伝える
	if response.StatusCode != 502 || string(text) != "<h1>いま直しています</h1>" || !strings.HasPrefix(response.Header.Get("Content-Type"), "text/html") {
		t.Fatalf("%d %q %v", response.StatusCode, text, response.Header)
	}
	c := &Config{Routes: []Route{{Servers: to(dead.URL), Sorry: page + "x"}}}
	if err := c.check(); err == nil || !strings.Contains(err.Error(), "sorry") {
		t.Fatalf("ないファイルを通した: %v", err)
	}
}
