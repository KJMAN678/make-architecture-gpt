// Package server owns the local workspace. Both browser edits and MCP commands
// pass through the same concurrency and persistence checks.
package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/KJMAN678/make-architecture-gpt/internal/design"
)

type Command struct {
	Op        string         `json:"op"`
	ProjectID string         `json:"projectId,omitempty"`
	Name      string         `json:"name,omitempty"`
	Path      string         `json:"path,omitempty"`
	Kind      string         `json:"kind,omitempty"`
	DocID     string         `json:"docId,omitempty"`
	Target    string         `json:"target,omitempty"`
	Text      string         `json:"text,omitempty"`
	Status    string         `json:"status,omitempty"`
	TicketID  string         `json:"ticketId,omitempty"`
	Change    *design.Change `json:"change,omitempty"`
}

type State struct {
	design.Snapshot
	Tickets []Ticket `json:"tickets"`
}

type Service struct {
	db   database
	home string
	// Keep compare-and-write and target selection atomic across both interfaces.
	mu      sync.Mutex
	changed chan struct{}
}

func New(home string) (*Service, error) {
	if err := os.MkdirAll(home, 0700); err != nil {
		return nil, err
	}
	db, err := openDatabase(home)
	if err != nil {
		return nil, err
	}
	return &Service{db: db, home: home, changed: make(chan struct{})}, nil
}

func (s *Service) Close() error { return s.db.Close() }

func (s *Service) subscribe() <-chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.changed
}
func (s *Service) notify() {
	close(s.changed)
	s.changed = make(chan struct{})
}

func (s *Service) register(c Command) (design.Project, error) {
	path := strings.TrimSpace(c.Path)
	var store *design.Store
	var err error
	if c.Op == "example" {
		dir := filepath.Join(s.home, "examples")
		if err = os.MkdirAll(dir, 0700); err != nil {
			return design.Project{}, err
		}
		path, err = os.MkdirTemp(dir, "libris-")
		if err != nil {
			return design.Project{}, err
		}
		c.Name = "読書ノート"
	}
	if strings.HasPrefix(path, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return design.Project{}, err
		}
		path = filepath.Join(home, path[2:])
	}
	if !filepath.IsAbs(path) || filepath.Clean(path) == "/" {
		return design.Project{}, errors.New("プロジェクトフォルダの絶対パスを入力してください")
	}
	path = filepath.Clean(path)
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real
	}
	if c.Op == "register" {
		store, err = design.Open(design.Project{Path: path})
	} else {
		if err := s.db.checkPath(path, ""); err != nil {
			return design.Project{}, err
		}
		store, err = design.Create(path, c.Name)
	}
	if err != nil {
		return design.Project{}, err
	}
	defer store.Close()
	if real, err := filepath.EvalSymlinks(path); err == nil {
		store.Project.Path = real
	}
	if c.Op == "example" {
		if err := store.SeedExample(); err != nil {
			return design.Project{}, err
		}
	}
	return store.Project, s.db.register(store.Project)
}

func (s *Service) Execute(c Command, agent bool) (result any, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	// The MCP endpoint is an allowlist. It cannot register paths, change the
	// target, approve its own proposals, delete files or trigger an export.
	if agent {
		target, err := s.db.target()
		if err != nil {
			return nil, err
		}
		if target == "" {
			return nil, errors.New("Web アプリのプロジェクト一覧で MCP 操作対象を指定してください")
		}
		switch c.Op {
		case "context":
			c.ProjectID = target
		case "read", "save", "propose", "finding", "transition":
			if c.ProjectID != target {
				return nil, errors.New("MCP 操作対象が変わりました。設計の更新を中止し、再確認してください")
			}
		default:
			return nil, errors.New("MCP から利用できない操作です")
		}
	}
	switch c.Op {
	case "workspace":
		return s.db.workspace()
	case "register", "create", "example":
		p, err := s.register(c)
		if err == nil {
			s.notify()
		}
		return p, err
	case "target":
		if err := s.db.selectTarget(c.ProjectID); err != nil {
			return nil, err
		}
		s.notify()
		return s.db.workspace()
	}
	p, err := s.db.project(c.ProjectID)
	if err != nil {
		return nil, err
	}
	st, err := design.Open(p)
	if err != nil {
		return nil, err
	}
	defer st.Close()
	if c.Op == "read" {
		return st.Document(c.Kind, c.DocID)
	}
	tickets, err := s.db.tickets(c.ProjectID)
	if err != nil {
		return nil, err
	}
	switch c.Op {
	case "snapshot":
		return State{st.Snapshot(), tickets}, nil
	case "context":
		return overview(st.Snapshot(), tickets), nil
	case "export":
		list := []design.Unresolved{}
		for _, t := range tickets {
			if t.Status == "confirmed" || t.Status == "withdrawn" || t.Status == "resolved" || t.Status == "approved" || t.Status == "rejected" {
				continue
			}
			list = append(list, design.Unresolved{Type: t.Type, Status: t.Status, ID: t.DocID, Target: t.Target, Text: t.Text})
		}
		return st.Export(st.Snapshot(), list)
	}
	defer func() {
		if err == nil {
			s.notify()
		}
	}()
	switch c.Op {
	case "save", "delete":
		if c.Change == nil {
			return nil, errors.New("保存対象がありません")
		}
		ch := *c.Change
		if c.Op == "delete" {
			return struct{}{}, st.Delete(ch.Kind, ch.ID, ch.Version)
		}
		if agent {
			if err := checkScope(tickets, c.TicketID, ch); err != nil {
				return nil, err
			}
		}
		return st.Save(ch)
	case "request", "propose", "finding":
		t := Ticket{Type: c.Op, Kind: c.Kind, DocID: c.DocID, Target: c.Target, Text: strings.TrimSpace(c.Text), Status: "open"}
		if t.Text == "" {
			return nil, errors.New("内容を入力してください")
		}
		if c.Op == "propose" {
			if c.Change == nil {
				return nil, errors.New("変更案がありません")
			}
			ch := *c.Change
			doc, _, err := st.Prepare(ch)
			if err != nil {
				return nil, err
			}
			t.Kind, t.DocID, t.Type, t.Status = ch.Kind, ch.ID, "proposal", "pending"
			if ch.Version != "" {
				before, err := st.Document(ch.Kind, ch.ID)
				if err != nil {
					return nil, err
				}
				t.Before, err = json.Marshal(before.Data)
				if err != nil {
					return nil, err
				}
			}
			ch.Data, err = json.Marshal(doc.Data)
			if err != nil {
				return nil, err
			}
			t.Change = &ch
		} else if _, err := st.Document(c.Kind, c.DocID); err != nil {
			return nil, err
		}
		return s.db.putTicket(p.ID, t)
	case "transition":
		for _, t := range tickets {
			if t.ID == c.TicketID {
				return s.transition(st, t, c.Status, agent)
			}
		}
		return nil, errors.New("対象の依頼がありません")
	default:
		return nil, fmt.Errorf("不明な操作（%s）", c.Op)
	}
}

func checkScope(tickets []Ticket, request string, ch design.Change) error {
	for _, t := range tickets {
		if t.Type != "request" || t.Status != "working" {
			continue
		}
		if request == "" {
			return errors.New("対応中の修正依頼があるため requestId が必要です。他の変更は提案してください")
		}
		if t.ID == request {
			if t.Kind != ch.Kind || t.DocID != ch.ID {
				return errors.New("依頼対象外です。propose_change で変更案を登録してください")
			}
			return nil
		}
	}
	if request != "" {
		return errors.New("対象の修正依頼を先に対応中にしてください")
	}
	return nil
}

func (s *Service) transition(st *design.Store, t Ticket, status string, agent bool) (Ticket, error) {
	ok := false
	switch t.Type {
	case "request":
		if agent {
			ok = t.Status == "open" && status == "working" || t.Status == "working" && status == "done"
		} else {
			ok = t.Status == "open" && status == "withdrawn" || t.Status == "done" && (status == "confirmed" || status == "open") || t.Status == "working" && status == "open"
		}
	case "finding":
		ok = !agent && t.Status == "open" && status == "resolved"
	case "proposal":
		ok = !agent && t.Status == "pending" && (status == "approved" || status == "rejected")
		if ok && status == "approved" {
			if _, err := st.Save(*t.Change); err != nil {
				return Ticket{}, err
			}
		}
	}
	if !ok {
		return Ticket{}, errors.New("この状態には変更できません。最新の状況を確認してください")
	}
	t.Status = status
	return s.db.putTicket(st.Project.ID, t)
}

func overview(snap design.Snapshot, tickets []Ticket) any {
	snap.Project.Path = ""
	for i, d := range snap.Docs {
		var title string
		switch x := d.Data.(type) {
		case *design.Outline:
			continue
		case *design.Requirement:
			title = x.Title
		case *design.Mockup:
			title = x.Title
		case *design.Table:
			title = x.Name
		case *design.Graph:
			title = d.ID
		}
		snap.Docs[i].Data = map[string]string{"title": title}
	}
	active := []Ticket{}
	for _, t := range tickets {
		if t.Status == "open" || t.Status == "working" || t.Status == "done" || t.Status == "pending" {
			t.Change = nil
			t.Before = nil
			active = append(active, t)
		}
	}
	return State{snap, active}
}
