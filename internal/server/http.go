package server

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/KJMAN678/make-architecture-gpt/internal/design"
)

// Endpoint is shared with the stdio processes through a user-private file.
// Only the bridge uses the bearer token; the browser never receives it.
type Endpoint struct {
	Address string `json:"address"`
	Token   string `json:"token"`
}

func (s *Service) Handler(endpoint Endpoint, ui fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServerFS(ui))
	mux.HandleFunc("GET /events", s.events)
	mux.HandleFunc("POST /api", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Mag-Client") != "browser" {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		s.command(w, r, false)
	})
	mux.HandleFunc("POST /bridge", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+endpoint.Token)) != 1 {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		s.command(w, r, true)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Loopback only. No cross-origin CORS, form submissions, or arbitrary Host.
		if o := r.Header.Get("Origin"); r.Host != endpoint.Address || o != "" && o != "http://"+endpoint.Address {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; frame-src 'self'; form-action 'none'; connect-src 'self'")
		w.Header().Set("Cache-Control", "no-store")
		mux.ServeHTTP(w, r)
	})
}

func (s *Service) command(w http.ResponseWriter, r *http.Request, agent bool) {
	w.Header().Set("Content-Type", "application/json")
	var c Command
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 12<<20))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&c) != nil || decoder.Decode(new(any)) != io.EOF {
		w.WriteHeader(400)
		json.NewEncoder(w).Encode(map[string]string{"error": "入力形式またはデータサイズを確認してください"})
		return
	}
	if c.Op == "chooseFolder" && !agent {
		path, err := exec.CommandContext(r.Context(), "/usr/bin/osascript", "-e", `POSIX path of (choose folder with prompt "設計対象のフォルダを選択")`).Output()
		if err != nil && !strings.Contains(err.Error(), "exit status") {
			w.WriteHeader(400)
			json.NewEncoder(w).Encode(map[string]string{"error": "フォルダのパスを直接入力してください"})
			return
		}
		json.NewEncoder(w).Encode(strings.TrimSpace(string(path)))
		return
	}
	out, err := s.Execute(c, agent)
	if err != nil {
		code := 400
		if errors.Is(err, design.ErrConflict) {
			code = 409
		}
		w.WriteHeader(code)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}
	if b, ok := out.([]byte); ok {
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", `attachment; filename="architecture.zip"`)
		w.Write(b)
		return
	}
	json.NewEncoder(w).Encode(out)
}

// Watch only the design inputs, not generated docs. External Git operations
// have no application event so we compare metadata on active subscriptions.
func stamp(dir string) string {
	if dir == "" {
		return ""
	}
	var b strings.Builder
	for _, sub := range []string{"", "requirements", "mockups", "robustness", "database"} {
		path := filepath.Join(dir, "architecture", sub)
		if st, err := os.Lstat(path); err != nil || !st.IsDir() {
			continue
		}
		entries, _ := os.ReadDir(path)
		for _, e := range entries {
			if sub == "" && e.Name() != "features.md" && e.Name() != "project.yaml" {
				continue
			}
			if e.Type().IsRegular() {
				if info, err := e.Info(); err == nil {
					fmt.Fprintf(&b, "%s/%s/%d/%d;", sub, e.Name(), info.Size(), info.ModTime().UnixNano())
				}
			}
		}
	}
	return b.String()
}

func (s *Service) events(w http.ResponseWriter, r *http.Request) {
	f, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "stream unsupported", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	project, _ := s.db.project(r.URL.Query().Get("project"))
	changed := s.subscribe()
	last := stamp(project.Path)
	io.WriteString(w, "event: ready\ndata: connected\n\n")
	f.Flush()
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-changed:
			changed = s.subscribe()
			last = stamp(project.Path)
		case <-tick.C:
			next := stamp(project.Path)
			if last == next {
				if _, err := io.WriteString(w, ": keep-alive\n\n"); err != nil {
					return
				}
				f.Flush()
				continue
			}
			last = next
		}
		if _, err := io.WriteString(w, "data: changed\n\n"); err != nil {
			return
		}
		f.Flush()
	}
}
