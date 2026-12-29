// Package design models the files shared by the browser and the MCP clients.
package design

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
)

const (
	Features        = "features"
	RequirementKind = "requirement"
	MockupKind      = "mockup"
	GraphKind       = "graph"
	TableKind       = "table"
)

type Project struct {
	ID   string `json:"id" yaml:"id"`
	Name string `json:"name" yaml:"name"`
	Path string `json:"path,omitempty" yaml:"-"`
}

type Feature struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Line int    `json:"line"`
}

type Outline struct {
	Markdown string    `json:"markdown"`
	Items    []Feature `json:"items"`
}

type Requirement struct {
	FeatureID string    `json:"featureId" yaml:"featureId"`
	Title     string    `json:"title"`
	Reason    string    `json:"reason"`
	Sections  []Section `json:"sections"`
}

type Section struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Reason string `json:"reason"`
	Specs  []Spec `json:"specs"`
}

type Spec struct {
	ID      string   `json:"id"`
	Text    string   `json:"text"`
	Screens []string `json:"screens"`
	APIs    []string `json:"apis"`
	Tables  []string `json:"tables"`
}

type Mockup struct {
	Title string `json:"title"`
	HTML  string `json:"html"`
}

type Position struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type Graph struct {
	Nodes []Node `json:"nodes"`
	Edges []Edge `json:"edges"`
}

type Node struct {
	ID       string    `json:"id"`
	Type     string    `json:"type"`
	Name     string    `json:"name"`
	Method   string    `json:"method,omitempty" yaml:"method,omitempty"`
	Path     string    `json:"path,omitempty" yaml:"path,omitempty"`
	Summary  string    `json:"summary,omitempty" yaml:"summary,omitempty"`
	Position *Position `json:"position,omitempty" yaml:"position,omitempty"`
}

type Edge struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Label string `json:"label"`
}

type Table struct {
	Name     string    `json:"name"`
	Columns  []Column  `json:"columns"`
	Position *Position `json:"position,omitempty" yaml:"position,omitempty"`
}

type Column struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Type        string `json:"type"`
	PK          bool   `json:"pk"`
	Required    bool   `json:"required"`
	Unique      bool   `json:"unique"`
	RefTable    string `json:"refTable,omitempty" yaml:"refTable,omitempty"`
	RefColumn   string `json:"refColumn,omitempty" yaml:"refColumn,omitempty"`
	Cardinality string `json:"cardinality,omitempty" yaml:"cardinality,omitempty"`
}

// Document IDs live in file names, never in editable titles.
type Document struct {
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Version string `json:"version"`
	Data    any    `json:"data"`
}

type Change struct {
	Kind    string          `json:"kind"`
	ID      string          `json:"id"`
	Version string          `json:"version"`
	Data    json.RawMessage `json:"data"`
}

type Issue struct {
	Kind   string `json:"kind"`
	ID     string `json:"id"`
	Target string `json:"target"`
	Text   string `json:"text"`
	Level  string `json:"level"`
}

type Snapshot struct {
	Project Project    `json:"project"`
	Docs    []Document `json:"docs"`
	Issues  []Issue    `json:"issues"`
}

func (s Snapshot) Find(kind, id string) *Document {
	for i := range s.Docs {
		d := &s.Docs[i]
		if d.Kind == kind && d.ID == id {
			return d
		}
	}
	return nil
}

var ErrConflict = errors.New("他の編集が先に保存されました。最新の内容を確認し、変更を再適用してください")
var validID = regexp.MustCompile(`^[A-Z][A-Z0-9_-]{0,62}$`)
var kinds = map[string]struct{ dir, ext, prefix string }{
	Features:        {"", ".md", ""},
	RequirementKind: {"requirements", ".yaml", "REQ-"},
	GraphKind:       {"robustness", ".yaml", "REQ-"},
	TableKind:       {"database", ".yaml", "TBL-"},
	MockupKind:      {"mockups", ".html", "SCR-"},
}

func Filename(kind, id string) (string, error) {
	if kind == Features && id == Features {
		return "features.md", nil
	}
	spec, ok := kinds[kind]
	if !ok || kind == Features || !validID.MatchString(id) || !strings.HasPrefix(id, spec.prefix) || len(id) <= len(spec.prefix) {
		return "", fmt.Errorf("設計の種類または ID が不正です（%s, %s）", kind, id)
	}
	return spec.dir + "/" + id + spec.ext, nil
}

func emptyData(kind string) any {
	switch kind {
	case Features:
		return &Outline{}
	case RequirementKind:
		return &Requirement{}
	case GraphKind:
		return &Graph{}
	case MockupKind:
		return &Mockup{}
	case TableKind:
		return &Table{}
	}
	return nil
}

var NodePrefixes = map[string]string{"actor": "ACT-", "screen": "SCR-", "api": "API-", "control": "CTL-", "table": "TBL-", "external": "EXT-"}

func prefixedID(id, prefix string) bool {
	return len(id) > len(prefix) && strings.HasPrefix(id, prefix) && validID.MatchString(id)
}

// YAML accepts infinities and NaN. Isolate a bad file before sending JSON so
// all other documents remain usable after a manual edit or a Git restore.
func finitePositions(data any) bool {
	finite := func(p *Position) bool {
		return p == nil || !math.IsInf(p.X, 0) && !math.IsInf(p.Y, 0) && !math.IsNaN(p.X) && !math.IsNaN(p.Y)
	}
	switch x := data.(type) {
	case *Graph:
		for _, n := range x.Nodes {
			if !finite(n.Position) {
				return false
			}
		}
	case *Table:
		return finite(x.Position)
	}
	return true
}

func normalize(data any) {
	switch x := data.(type) {
	case *Requirement:
		if x.Sections == nil {
			x.Sections = []Section{}
		}
		for i := range x.Sections {
			s := &x.Sections[i]
			if s.Specs == nil {
				s.Specs = []Spec{}
			}
			for j := range s.Specs {
				v := &s.Specs[j]
				if v.Screens == nil {
					v.Screens = []string{}
				}
				if v.APIs == nil {
					v.APIs = []string{}
				}
				if v.Tables == nil {
					v.Tables = []string{}
				}
			}
		}
	case *Graph:
		if x.Nodes == nil {
			x.Nodes = []Node{}
		}
		if x.Edges == nil {
			x.Edges = []Edge{}
		}
	case *Table:
		if x.Columns == nil {
			x.Columns = []Column{}
		}
	}
}

func validate(data any) error {
	seen := map[string]bool{}
	check := func(id, name string) error {
		if !validID.MatchString(id) || seen[id] {
			return fmt.Errorf("ID が未設定、不正、または重複しています（%s）", id)
		}
		if strings.TrimSpace(name) == "" {
			return fmt.Errorf("%s の名称または内容を入力してください", id)
		}
		seen[id] = true
		return nil
	}
	switch x := data.(type) {
	case *Requirement:
		if strings.TrimSpace(x.Title) == "" || !prefixedID(x.FeatureID, "FN-") {
			return errors.New("機能と要求を入力してください")
		}
		for _, s := range x.Sections {
			if err := check(s.ID, s.Title); err != nil {
				return err
			}
			for _, spec := range s.Specs {
				if err := check(spec.ID, spec.Text); err != nil {
					return err
				}
				for i, ids := range [][]string{spec.Screens, spec.APIs, spec.Tables} {
					prefix := [...]string{"SCR-", "API-", "TBL-"}[i]
					for _, id := range ids {
						if !prefixedID(id, prefix) {
							return fmt.Errorf("参照 ID は %s から始めてください（%s）", prefix, id)
						}
					}
				}
			}
		}
	case *Mockup:
		if strings.TrimSpace(x.Title) == "" || strings.TrimSpace(x.HTML) == "" {
			return errors.New("画面名と HTML を入力してください")
		}
	case *Graph:
		for _, n := range x.Nodes {
			prefix, ok := NodePrefixes[n.Type]
			if !ok || !prefixedID(n.ID, prefix) {
				return fmt.Errorf("要素の種類と ID が一致しません（%s）", n.ID)
			}
			if err := check(n.ID, n.Name); err != nil {
				return err
			}
		}
		for _, e := range x.Edges {
			if !seen[e.From] || !seen[e.To] {
				return fmt.Errorf("接続先が図にありません（%s → %s）", e.From, e.To)
			}
		}
	case *Table:
		if strings.TrimSpace(x.Name) == "" {
			return errors.New("テーブルの論理名を入力してください")
		}
		for _, c := range x.Columns {
			if err := check(c.ID, c.Name); err != nil {
				return err
			}
			if strings.TrimSpace(c.Type) == "" {
				return fmt.Errorf("%s のデータ型を入力してください", c.ID)
			}
			if c.RefTable != "" || c.RefColumn != "" || c.Cardinality != "" {
				if !prefixedID(c.RefTable, "TBL-") || !validID.MatchString(c.RefColumn) {
					return fmt.Errorf("%s の参照テーブルとカラムを選択してください", c.ID)
				}
				switch c.Cardinality {
				case "1:1", "1:N", "0..1:N", "0..1:1":
				default:
					return errors.New("外部キーの多重度を指定してください")
				}
			}
		}
	}
	return nil
}
