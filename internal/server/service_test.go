package server

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/KJMAN678/make-architecture-gpt/internal/design"
)

func start(t *testing.T, home string) *Service {
	t.Helper()
	s, err := New(home)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}
func execute[T any](t *testing.T, s *Service, c Command, agent bool) T {
	t.Helper()
	result, err := s.Execute(c, agent)
	if err != nil {
		t.Fatalf("%s: %v", c.Op, err)
	}
	return result.(T)
}
func fail(t *testing.T, s *Service, c Command, agent bool) {
	t.Helper()
	if _, err := s.Execute(c, agent); err == nil {
		t.Fatalf("unexpected success: %+v", c)
	}
}
func change(d design.Document) *design.Change {
	b, _ := json.Marshal(d.Data)
	return &design.Change{ID: d.ID, Kind: d.Kind, Data: b, Version: d.Version}
}

func TestWorkspaceAndIsolation(t *testing.T) {
	home := t.TempDir()
	s := start(t, home)
	first := execute[design.Project](t, s, Command{Op: "create", Name: "A", Path: t.TempDir()}, false)
	other := execute[design.Project](t, s, Command{Op: "create", Name: "B", Path: t.TempDir()}, false)
	fail(t, s, Command{Op: "context"}, true)
	execute[Workspace](t, s, Command{Op: "target", ProjectID: first.ID}, false)
	execute[State](t, s, Command{Op: "snapshot", ProjectID: other.ID}, false)
	ctx := execute[State](t, s, Command{Op: "context"}, true)
	if ctx.Project.ID != first.ID || ctx.Project.Path != "" {
		t.Fatal("browsing must not affect MCP target or disclose path")
	}
	for _, op := range []string{"target", "create", "delete", "register", "snapshot", "export", "workspace", "chooseFolder"} {
		fail(t, s, Command{Op: op, ProjectID: first.ID}, true)
	}
	fail(t, s, Command{Op: "read", Kind: "features", DocID: "features", ProjectID: other.ID}, true)
	execute[Workspace](t, s, Command{Op: "target", ProjectID: other.ID}, false)
	fail(t, s, Command{Op: "save", ProjectID: first.ID, Change: change(ctx.Docs[0])}, true)
	execute[design.Project](t, s, Command{Op: "register", Path: first.Path}, false)
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened := start(t, home)
	w := execute[Workspace](t, reopened, Command{Op: "workspace"}, false)
	if len(w.Projects) != 2 || w.Target != other.ID {
		t.Fatalf("workspace %+v", w)
	}
	local := start(t, t.TempDir())
	execute[design.Project](t, local, Command{Op: "register", Path: first.Path}, false)
	if w := execute[Workspace](t, local, Command{Op: "workspace"}, false); len(w.Projects) != 1 || w.Target != "" {
		t.Fatal(w)
	}
}

func TestConcurrentUpdates(t *testing.T) {
	s := start(t, t.TempDir())
	p := execute[design.Project](t, s, Command{Op: "example"}, false)
	execute[Workspace](t, s, Command{Op: "target", ProjectID: p.ID}, false)
	c := Command{Op: "read", Kind: "mockup", DocID: "SCR-001", ProjectID: p.ID}
	d := execute[design.Document](t, s, c, true)
	d.Data.(*design.Mockup).HTML += "<!--change-->"
	c.Op = "save"
	c.Change = change(d)
	wg := sync.WaitGroup{}
	errs := make(chan error, 2)
	for _, agent := range []bool{true, false} {
		wg.Add(1)
		go func() { defer wg.Done(); _, err := s.Execute(c, agent); errs <- err }()
	}
	wg.Wait()
	a, b := <-errs, <-errs
	if !(a == nil && errors.Is(b, design.ErrConflict) || b == nil && errors.Is(a, design.ErrConflict)) {
		t.Fatal(a, b)
	}
}

func TestReviewLifecycle(t *testing.T) {
	home := t.TempDir()
	s := start(t, home)
	p := execute[design.Project](t, s, Command{Op: "example"}, false)
	execute[Workspace](t, s, Command{Op: "target", ProjectID: p.ID}, false)
	command := func(op string) Command { return Command{Op: op, ProjectID: p.ID} }
	initial := execute[State](t, s, command("snapshot"), false)
	screen := initial.Find("mockup", "SCR-001")
	screen.Data.(*design.Mockup).HTML += "<!-- new screen -->"
	req := initial.Find("requirement", "REQ-001")
	req.Data.(*design.Requirement).Reason = "承認した理由"
	c := command("request")
	c.Kind = "mockup"
	c.DocID = "SCR-001"
	c.Target = "button"
	c.Text = "ログインの確認"
	task := execute[Ticket](t, s, c, false)
	c = command("transition")
	c.TicketID = task.ID
	c.Status = "working"
	execute[Ticket](t, s, c, true)
	edit := command("save")
	edit.TicketID = task.ID
	edit.Change = change(*req)
	fail(t, s, edit, true)
	edit.Change = change(*screen)
	execute[design.Document](t, s, edit, true)
	proposal := command("propose")
	proposal.Text = "要求にも反映"
	proposal.Change = change(*req)
	first := execute[Ticket](t, s, proposal, true)
	second := execute[Ticket](t, s, proposal, true)
	before := execute[State](t, s, command("snapshot"), false)
	if before.Find("requirement", "REQ-001").Version != req.Version || before.Find("mockup", "SCR-001").Version == screen.Version {
		t.Fatal("incorrect pending state")
	}
	c.Status = "done"
	execute[Ticket](t, s, c, true)
	c.Status = "confirmed"
	fail(t, s, c, true)
	execute[Ticket](t, s, c, false)
	c.TicketID = first.ID
	c.Status = "approved"
	fail(t, s, c, true)
	execute[Ticket](t, s, c, false)
	c.TicketID = second.ID
	if _, err := s.Execute(c, false); !errors.Is(err, design.ErrConflict) {
		t.Fatalf("stale proposal %v", err)
	}
	c.Status = "rejected"
	execute[Ticket](t, s, c, false)
	req2 := initial.Find("requirement", "REQ-002")
	req2.Data.(*design.Requirement).Reason = "未承認の内容"
	proposal.Text = "保留中の提案"
	proposal.Change = change(*req2)
	execute[Ticket](t, s, proposal, true)
	c = command("finding")
	c.Kind = "table"
	c.DocID = "TBL-001"
	c.Text = "保存期間を確認する"
	execute[Ticket](t, s, c, true)
	s.Close()
	reopened := start(t, home)
	output := execute[[]byte](t, reopened, command("export"), false)
	z, err := zip.NewReader(bytes.NewReader(output), int64(len(output)))
	if err != nil {
		t.Fatal(err)
	}
	feature, err := fs.ReadFile(z, "features/ユーザー認証.md")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(feature, []byte("承認した理由")) || bytes.Contains(feature, []byte("未承認の内容")) {
		t.Fatal("incorrect proposal state in feature export")
	}
	index, _ := fs.ReadFile(z, "README.md")
	if !bytes.Contains(index, []byte("保留中の提案")) || !bytes.Contains(index, []byte("保存期間を確認する")) || bytes.Contains(index, []byte("ログインの確認")) {
		t.Fatal(string(index))
	}
}

func TestHTTPBoundary(t *testing.T) {
	s := start(t, t.TempDir())
	ep := Endpoint{"127.0.0.1:7341", "private"}
	h := s.Handler(ep, fstest.MapFS{})
	for _, tc := range []struct {
		host, origin, path, client, auth string
		code                             int
	}{
		{ep.Address, "", "/api", "browser", "", 200},
		{ep.Address, "", "/api", "", "", 403},
		{"other.test", "", "/api", "browser", "", 403},
		{ep.Address, "http://other.test", "/api", "browser", "", 403},
		{ep.Address, "null", "/api", "browser", "", 403},
		{ep.Address, "", "/bridge", "", "", 403},
		{ep.Address, "http://" + ep.Address, "/bridge", "", "Bearer private", 403},
		{ep.Address, "", "/bridge", "", "Bearer private", 400},
	} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "http://"+tc.host+tc.path, strings.NewReader(`{"op":"workspace"}`))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-Mag-Client", tc.client)
		r.Header.Set("Authorization", tc.auth)
		h.ServeHTTP(w, r)
		if w.Code != tc.code {
			t.Errorf("%+v returned %d", tc, w.Code)
		}
	}
}

func TestExternalEditStamp(t *testing.T) {
	s := start(t, t.TempDir())
	p := execute[design.Project](t, s, Command{Op: "example"}, false)
	before := stamp(p.Path)
	if err := os.WriteFile(filepath.Join(p.Path, "architecture/features.md"), []byte("## 新機能"), 0644); err != nil {
		t.Fatal(err)
	}
	if stamp(p.Path) == before {
		t.Fatal("external changes were not detected")
	}
}

func TestRelocatedProjectKeepsWorkAndClearsTarget(t *testing.T) {
	s := start(t, t.TempDir())
	p := execute[design.Project](t, s, Command{Op: "example"}, false)
	execute[Workspace](t, s, Command{Op: "target", ProjectID: p.ID}, false)
	req := execute[Ticket](t, s, Command{Op: "request", ProjectID: p.ID, Kind: "features", DocID: "features", Text: "確認する"}, false)
	other := filepath.Join(t.TempDir(), "移動先")
	if err := os.CopyFS(other, os.DirFS(p.Path)); err != nil {
		t.Fatal(err)
	}
	relocate := Command{Op: "register", Path: other}
	fail(t, s, relocate, false)
	if a := execute[State](t, s, Command{Op: "context"}, true); a.Project.ID != p.ID {
		t.Fatal("MCP target changed")
	}
	if err := os.Rename(filepath.Join(p.Path, "architecture"), filepath.Join(p.Path, "moved")); err != nil {
		t.Fatal(err)
	}
	fail(t, s, Command{Op: "create", Path: p.Path, Name: "別の設計"}, false)
	if _, err := os.Stat(filepath.Join(p.Path, "architecture")); !os.IsNotExist(err) {
		t.Fatal("created orphaned files")
	}
	fresh := execute[design.Project](t, s, relocate, false)
	if fresh.ID != p.ID || fresh.Path == p.Path {
		t.Fatal(fresh)
	}
	fail(t, s, Command{Op: "context"}, true)
	w := execute[Workspace](t, s, Command{Op: "workspace"}, false)
	if len(w.Projects) != 1 || w.Projects[0].Path != fresh.Path || w.Target != "" {
		t.Fatal(w)
	}
	state := execute[State](t, s, Command{Op: "snapshot", ProjectID: p.ID}, false)
	if len(state.Tickets) != 1 || state.Tickets[0].ID != req.ID {
		t.Fatal(state.Tickets)
	}
}

func TestResubmitAndWithdraw(t *testing.T) {
	s := start(t, t.TempDir())
	p := execute[design.Project](t, s, Command{Op: "example"}, false)
	execute[Workspace](t, s, Command{Op: "target", ProjectID: p.ID}, false)
	task := execute[Ticket](t, s, Command{Op: "request", ProjectID: p.ID, Kind: "mockup", DocID: "SCR-001", Target: "button", Text: "表示を調整"}, false)
	if task.Status != "open" {
		t.Fatal(task)
	}
	for _, step := range []struct {
		status            string
		agent, shouldFail bool
	}{
		{"confirmed", false, true}, {"working", true, false}, {"withdrawn", false, true}, {"done", true, false},
		{"open", false, false}, {"working", true, false}, {"open", false, false}, {"withdrawn", false, false}, {"working", true, true},
	} {
		c := Command{Op: "transition", ProjectID: p.ID, TicketID: task.ID, Status: step.status}
		if step.shouldFail {
			fail(t, s, c, step.agent)
			continue
		}
		if actual := execute[Ticket](t, s, c, step.agent); actual.Status != step.status {
			t.Fatal(actual)
		}
	}
	if a := execute[State](t, s, Command{Op: "context"}, true); len(a.Tickets) != 0 {
		t.Fatal(a.Tickets)
	}
}
