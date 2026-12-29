package server

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/KJMAN678/make-architecture-gpt/internal/design"
	_ "github.com/mattn/go-sqlite3"
)

type Workspace struct {
	Executable string           `json:"executable"`
	Home       string           `json:"home,omitempty"`
	Projects   []design.Project `json:"projects"`
	Target     string           `json:"target"`
}

type Ticket struct {
	ID        string          `json:"id"`
	Type      string          `json:"type"`
	Kind      string          `json:"kind"`
	DocID     string          `json:"docId"`
	Target    string          `json:"target"`
	Text      string          `json:"text"`
	Status    string          `json:"status"`
	CreatedAt string          `json:"createdAt"`
	Change    *design.Change  `json:"change,omitempty"`
	Before    json.RawMessage `json:"before,omitempty"`
}

type database struct{ *sql.DB }

func openDatabase(home string) (database, error) {
	u := url.URL{Scheme: "file", Path: filepath.Join(home, "workspace.sqlite"), RawQuery: "_busy_timeout=3000&_foreign_keys=1&_journal_mode=WAL"}
	db, err := sql.Open("sqlite3", u.String())
	if err != nil {
		return database{}, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`
 CREATE TABLE IF NOT EXISTS projects (
   id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE
 );
 CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tickets (
   id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), body TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS project_tickets ON tickets(project);
 `)
	if err != nil {
		db.Close()
		return database{}, err
	}
	return database{db}, nil
}

func (db database) project(id string) (design.Project, error) {
	var p design.Project
	err := db.QueryRow("SELECT id,name,path FROM projects WHERE id=?", id).Scan(&p.ID, &p.Name, &p.Path)
	if errors.Is(err, sql.ErrNoRows) {
		err = errors.New("プロジェクトが未登録です")
	}
	return p, err
}
func (db database) checkPath(path, id string) error {
	var existing string
	err := db.QueryRow("SELECT id FROM projects WHERE path=?", path).Scan(&existing)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if existing != id {
		return errors.New("このフォルダは登録済みです。プロジェクト一覧または「既存を開く」から元の設計を開いてください")
	}
	return nil
}

func (db database) register(p design.Project) error {
	if err := db.checkPath(p.Path, p.ID); err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Preserve tickets after a move. A second checkout must never silently
	// redirect a running MCP client to a different copy of the same ID.
	var other string
	err = tx.QueryRow("SELECT path FROM projects WHERE id=?", p.ID).Scan(&other)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if other != "" && other != p.Path {
		if _, err := os.Lstat(filepath.Join(other, "architecture", "project.yaml")); !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("このプロジェクトは既に別の場所で登録されています（%s）", other)
		}
		if _, err := tx.Exec("DELETE FROM settings WHERE key='target' AND value=?", p.ID); err != nil {
			return err
		}
	}
	_, err = tx.Exec("INSERT INTO projects(id,name,path) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,path=excluded.path", p.ID, p.Name, p.Path)
	if err != nil {
		return err
	}
	return tx.Commit()
}
func (db database) target() (string, error) {
	var id string
	err := db.QueryRow("SELECT COALESCE((SELECT value FROM settings WHERE key='target'),'')").Scan(&id)
	return id, err
}
func (db database) selectTarget(id string) error {
	if id != "" {
		if _, err := db.project(id); err != nil {
			return err
		}
	}
	_, err := db.Exec("INSERT OR REPLACE INTO settings(key,value) VALUES('target',?)", id)
	return err
}
func (db database) workspace() (Workspace, error) {
	w := Workspace{Projects: []design.Project{}}
	w.Executable, _ = os.Executable()
	if home := os.Getenv("MAG_HOME"); home != "" {
		w.Home, _ = filepath.Abs(home)
	}
	var err error
	if w.Target, err = db.target(); err != nil {
		return w, err
	}
	rows, err := db.Query("SELECT id,name,path FROM projects ORDER BY rowid DESC")
	if err != nil {
		return w, err
	}
	defer rows.Close()
	for rows.Next() {
		var p design.Project
		if err := rows.Scan(&p.ID, &p.Name, &p.Path); err != nil {
			return w, err
		}
		w.Projects = append(w.Projects, p)
	}
	return w, rows.Err()
}
func (db database) putTicket(pid string, t Ticket) (Ticket, error) {
	if t.ID == "" {
		t.ID = design.NewID(t.Type)
		t.CreatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	b, err := json.Marshal(t)
	if err != nil {
		return t, err
	}
	_, err = db.Exec("INSERT INTO tickets(id,project,body) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE tickets.project=excluded.project", t.ID, pid, string(b))
	return t, err
}
func (db database) tickets(pid string) ([]Ticket, error) {
	rows, err := db.Query("SELECT body FROM tickets WHERE project=? ORDER BY rowid DESC", pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Ticket{}
	for rows.Next() {
		var b []byte
		if err := rows.Scan(&b); err != nil {
			return nil, err
		}
		var t Ticket
		if err := json.Unmarshal(b, &t); err != nil {
			return nil, err
		}
		result = append(result, t)
	}
	return result, rows.Err()
}
