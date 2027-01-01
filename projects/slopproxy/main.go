// slopproxy は、何台かのサーバーに頼みを振り分けるリバースプロキシ。
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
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
	failed := make(chan error, len(servers))
	for _, server := range servers {
		listener, err := net.Listen("tcp", server.Addr)
		if err != nil {
			return err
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
