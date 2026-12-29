package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"

	"github.com/KJMAN678/make-architecture-gpt/internal/bridge"
	"github.com/KJMAN678/make-architecture-gpt/internal/server"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

//go:embed public
var assets embed.FS

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	home := os.Getenv("MAG_HOME")
	if home == "" {
		dir, err := os.UserConfigDir()
		if err != nil {
			return err
		}
		home = filepath.Join(dir, "make-architecture-gpt")
	}
	abs, err := filepath.Abs(home)
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if len(os.Args) == 2 && os.Args[1] == "mcp" {
		return bridge.New(abs).Run(ctx, &mcp.StdioTransport{})
	}
	port := flag.Int("port", 7341, "HTTP port (0 for a free port)")
	noOpen := flag.Bool("no-open", false, "Do not open the browser")
	flag.Parse()
	if flag.NArg() != 0 {
		return errors.New("起動方法: make-architecture-gpt [--port 7341] [--no-open] または make-architecture-gpt mcp")
	}
	return serve(ctx, abs, *port, !*noOpen)
}

func serve(ctx context.Context, home string, port int, open bool) error {
	if _, err := assets.ReadFile("public/dist/index.html"); err != nil {
		return errors.New("画面がビルドされていません。make build を実行してください")
	}
	if err := os.MkdirAll(home, 0700); err != nil {
		return err
	}
	lock, err := os.OpenFile(filepath.Join(home, "server.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return errors.New("このワークスペースのサーバーは既に起動中です")
	}
	listener, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return err
	}
	defer listener.Close()
	svc, err := server.New(home)
	if err != nil {
		return err
	}
	defer svc.Close()
	ep := server.Endpoint{Address: listener.Addr().String(), Token: rand.Text()}
	key := filepath.Join(home, "endpoint.json")
	b, err := json.Marshal(ep)
	if err != nil {
		return err
	}
	if err := os.WriteFile(key, b, 0600); err != nil {
		return err
	}
	defer os.Remove(key)
	ui, err := fs.Sub(assets, "public/dist")
	if err != nil {
		return err
	}
	srv := &http.Server{Handler: svc.Handler(ep, ui), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 90 * time.Second}
	done := make(chan error, 1)
	go func() { done <- srv.Serve(listener) }()
	address := "http://" + ep.Address
	fmt.Println("Make Architecture GPT", address)
	if open && runtime.GOOS == "darwin" {
		if err := exec.Command("open", address).Run(); err != nil {
			fmt.Fprintln(os.Stderr, "ブラウザで上の URL を開いてください。")
		}
	}
	select {
	case <-ctx.Done():
		return srv.Close()
	case err := <-done:
		return err
	}
}
