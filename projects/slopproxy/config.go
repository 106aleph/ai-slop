package main

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"time"
)

// Duration は "3s" のように書く。
type Duration time.Duration

func (d *Duration) UnmarshalJSON(data []byte) error {
	var text string
	if err := json.Unmarshal(data, &text); err != nil {
		return errors.New(`時間は "3s" のように書いてください`)
	}
	value, err := time.ParseDuration(text)
	if err != nil || value <= 0 {
		return fmt.Errorf("%q は時間として読めません", text)
	}
	*d = Duration(value)
	return nil
}

// Config は設定ファイル全体。
type Config struct {
	Listen string  `json:"listen"`
	Secure *Secure `json:"secure"`
	Admin  string  `json:"admin"`
	Routes []Route `json:"routes"`
}

// Secure は、暗号にして待つところ。
type Secure struct {
	Listen string `json:"listen"`
	Cert   string `json:"cert"`
	Key    string `json:"key"`
	Only   bool   `json:"only"` // 暗号でない頼みは、こちらへ回す
	pair   *tls.Certificate
}

// Route は、どの頼みを、どのサーバーに回すか。上から順に見て、最初に合ったものを使う。
type Route struct {
	Host    string   `json:"host"`
	Path    string   `json:"path"`
	Strip   bool     `json:"strip"`   // Path の部分を消してから渡す
	Policy  string   `json:"policy"`  // round（順番）、least（空いているところ）、sticky（同じ人は同じところ）、tabun（たぶん）
	Servers []Server `json:"servers"` // 回す先
	Health  Health   `json:"health"`
	Retries int      `json:"retries"` // つながらなかったとき、ほかで試す回数
	Timeout Duration `json:"timeout"`
	Limit   Limit    `json:"limit"`
	Sorry   string   `json:"sorry"` // 行き先が全部だめなときに見せる HTML のファイル
	sorry   []byte

	Files    string            `json:"files"`    // servers の代わりに、このフォルダーの中身を見せる
	Redirect string            `json:"redirect"` // servers の代わりに、ここへ行ってもらう
	Cache    Duration          `json:"cache"`    // 返事を覚えておく時間
	Gzip     bool              `json:"gzip"`     // 文字の返事を縮める
	Headers  map[string]string `json:"headers"`  // 返事に付けるヘッダー。"" なら消す
	Slop     Slop              `json:"slop"`
}

// Slop は、本番でだけ起きることを、手元で起こす。
type Slop struct {
	Slow float64  `json:"slow"` // 遅くする割合（0 から 1）
	By   Duration `json:"by"`   // どれだけ遅くするか
	Fail float64  `json:"fail"` // だめにする割合（0 から 1）
}

// Server は回す先の 1 台。
type Server struct {
	URL    string `json:"url"`
	Weight int    `json:"weight"`
}

// Health は、生きているかの調べ方。
type Health struct {
	Path  string   `json:"path"`
	Every Duration `json:"every"`
	Fails int      `json:"fails"` // 続けて何回だめなら外すか
}

// Limit は、1 人あたりの頼める速さ。
type Limit struct {
	PerSecond float64 `json:"per_second"`
	Burst     float64 `json:"burst"`
}

// LoadConfig は読んで、足りないところを埋めて、おかしなところを全部まとめて言う。
func LoadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	var c Config
	if err := decoder.Decode(&c); err != nil {
		return nil, fmt.Errorf("%s が読めません: %w", path, err)
	}
	return &c, c.check()
}

func (c *Config) check() error {
	var wrong []error
	say := func(format string, args ...any) { wrong = append(wrong, fmt.Errorf(format, args...)) }
	if c.Listen == "" {
		c.Listen = "127.0.0.1:8098"
	}
	if s := c.Secure; s != nil {
		if s.Listen == "" {
			s.Listen = "127.0.0.1:8443"
		}
		if pair, err := tls.LoadX509KeyPair(s.Cert, s.Key); err != nil {
			say("secure: 証明書を読めません: %v", err)
		} else {
			s.pair = &pair
		}
	}
	if len(c.Routes) == 0 {
		say("routes が 1 つもありません")
	}
	for i := range c.Routes {
		r := &c.Routes[i]
		name := fmt.Sprintf("routes の %d 番目", i+1)
		if r.Path == "" {
			r.Path = "/"
		}
		if !strings.HasPrefix(r.Path, "/") {
			say("%s: path は / で始めてください", name)
		}
		switch r.Policy {
		case "":
			r.Policy = "round"
		case "round", "least", "sticky", "tabun":
		default:
			say("%s: %q という回し方はありません（round、least、sticky、tabun）", name, r.Policy)
		}
		ways := 0
		for _, used := range []bool{len(r.Servers) > 0, r.Files != "", r.Redirect != ""} {
			if used {
				ways++
			}
		}
		if ways == 0 {
			say("%s: servers がありません", name)
		} else if ways > 1 {
			say("%s: servers、files、redirect は、どれか 1 つだけ書いてください", name)
		}
		if r.Files != "" {
			if info, err := os.Stat(r.Files); err != nil || !info.IsDir() {
				say("%s: files の %q は、フォルダーではありません", name, r.Files)
			}
		}
		if u, err := url.Parse(r.Redirect); r.Redirect != "" && (err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "") {
			say("%s: redirect の %q は http:// か https:// で始まる URL ではありません", name, r.Redirect)
		}
		if r.Slop.Slow < 0 || r.Slop.Slow > 1 || r.Slop.Fail < 0 || r.Slop.Fail > 1 {
			say("%s: slop の割合は 0 から 1 です", name)
		}
		if r.Slop.By == 0 {
			r.Slop.By = Duration(2 * time.Second)
		}
		for j := range r.Servers {
			s := &r.Servers[j]
			if u, err := url.Parse(s.URL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
				say("%s: %q は http:// か https:// で始まる URL ではありません", name, s.URL)
			}
			if s.Weight == 0 {
				s.Weight = 1
			}
			if s.Weight < 0 {
				say("%s: weight にマイナスは使えません", name)
			}
		}
		if r.Sorry != "" {
			var err error
			if r.sorry, err = os.ReadFile(r.Sorry); err != nil {
				say("%s: sorry を読めません: %v", name, err)
			}
		}
		if r.Retries < 0 || r.Limit.PerSecond < 0 || r.Limit.Burst < 0 {
			say("%s: マイナスは使えません", name)
		}
		if r.Limit.PerSecond > 0 && r.Limit.Burst < 1 {
			r.Limit.Burst = max(1, r.Limit.PerSecond)
		}
		if r.Timeout == 0 {
			r.Timeout = Duration(30 * time.Second)
		}
		if r.Health.Every == 0 {
			r.Health.Every = Duration(5 * time.Second)
		}
		if r.Health.Fails <= 0 {
			r.Health.Fails = 2
		}
	}
	return errors.Join(wrong...)
}
