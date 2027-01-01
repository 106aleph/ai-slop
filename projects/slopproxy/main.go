// slopproxy は、何台かのサーバーに頼みを振り分けるリバースプロキシ。
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

func main() {
	path := flag.String("config", "slopproxy.json", "設定ファイル")
	check := flag.Bool("check", false, "設定を調べるだけ")
	quiet := flag.Bool("quiet", false, "頼みを 1 つずつ書かない")
	flag.Parse()
	if err := run(*path, *check, *quiet); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(path string, check, quiet bool) error {
	config, err := LoadConfig(path)
	if err != nil {
		return err
	}
	if check {
		fmt.Println("設定に問題はありません")
		return nil
	}
	level := slog.LevelInfo
	if quiet {
		level = slog.LevelWarn
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: level}))
	proxy := NewProxy(log)
	proxy.Use(config)

	servers := []*http.Server{{Addr: config.Listen, Handler: proxy, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}}
	if config.Admin != "" {
		servers = append(servers, &http.Server{Addr: config.Admin, Handler: proxy.Admin(), ReadHeaderTimeout: 5 * time.Second})
	}
	var cert atomic.Pointer[tls.Certificate]
	if s := config.Secure; s != nil {
		cert.Store(s.pair)
		// 証明書は、つなぐたびに見る。SIGHUP で新しいものに替わる
		now := func(*tls.ClientHelloInfo) (*tls.Certificate, error) { return cert.Load(), nil }
		servers = append(servers, &http.Server{Addr: s.Listen, Handler: proxy, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute, TLSConfig: &tls.Config{GetCertificate: now}})
		if s.Only {
			servers[0].Handler = http.HandlerFunc(toSecure(s.Listen))
		}
	}
	failed := make(chan error, len(servers))
	for _, server := range servers {
		listener, err := net.Listen("tcp", server.Addr)
		if err != nil {
			return err
		}
		if server.TLSConfig != nil {
			fmt.Fprintf(os.Stderr, "https://%s で待っています\n", listener.Addr())
			go func() { failed <- server.ServeTLS(listener, "", "") }()
			continue
		}
		fmt.Fprintf(os.Stderr, "http://%s で待っています\n", listener.Addr())
		go func() { failed <- server.Serve(listener) }()
	}

	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGHUP, syscall.SIGINT, syscall.SIGTERM)
	for {
		select {
		case err := <-failed:
			return err
		case s := <-signals:
			if s == syscall.SIGHUP {
				// 書き間違えていたら、前の設定のまま続ける
				if next, err := LoadConfig(path); err != nil {
					log.Error("設定を読み直せませんでした", "error", err)
				} else {
					if next.Secure != nil {
						cert.Store(next.Secure.pair)
					}
					proxy.Use(next)
					log.Warn("設定を読み直しました")
				}
				continue
			}
			// 途中の頼みが終わるまで、少し待ってから終わる
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			var wrong error
			for _, server := range servers {
				wrong = errors.Join(wrong, server.Shutdown(ctx))
			}
			return wrong
		}
	}
}

// toSecure は、同じ場所の https へ行ってもらう。
func toSecure(listen string) http.HandlerFunc {
	_, port, _ := net.SplitHostPort(listen)
	return func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = strings.Trim(r.Host, "[]")
		}
		if port != "443" {
			host = net.JoinHostPort(host, port)
		} else if strings.Contains(host, ":") {
			host = "[" + host + "]"
		}
		http.Redirect(w, r, "https://"+host+r.URL.RequestURI(), http.StatusPermanentRedirect)
	}
}
