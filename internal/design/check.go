package design

import (
	"fmt"
	"slices"
)

// Check only inspects the snapshot. It never changes the Git files, even if a
// partial restore left broken references or a document failed to parse.
func (s *Snapshot) Check() {
	keys := map[string]bool{}
	features := map[string]bool{}
	named := map[string]Node{}
	apis := map[string]map[string]bool{}
	tables := map[string]*Table{}
	used := map[string]bool{}
	var current Document
	issue := func(level, target, format string, a ...any) {
		s.Issues = append(s.Issues, Issue{current.Kind, current.ID, target, fmt.Sprintf(format, a...), level})
	}
	define := func(id string) {
		if keys[id] {
			issue("error", id, "ID %s が重複しています", id)
		}
		keys[id] = true
	}
	for _, d := range s.Docs {
		current = d
		if err := validate(d.Data); err != nil {
			issue("error", d.ID, "%v", err)
		}
		switch v := d.Data.(type) {
		case *Outline:
			for _, f := range v.Items {
				define(f.ID)
				features[f.ID] = true
			}
		case *Requirement:
			define(d.ID)
			for _, sec := range v.Sections {
				define(sec.ID)
				for _, sp := range sec.Specs {
					define(sp.ID)
					for _, group := range [][]string{sp.Screens, sp.APIs, sp.Tables} {
						for _, id := range group {
							used[id] = true
						}
					}
				}
			}
		case *Table:
			define(d.ID)
			tables[d.ID] = v
		case *Mockup:
			define(d.ID)
		case *Graph:
			apis[d.ID] = map[string]bool{}
			for _, n := range v.Nodes {
				if n.Type == "api" {
					apis[d.ID][n.ID] = true
				}
				n.Position = nil
				if prev, ok := named[n.ID]; ok && prev != n {
					issue("error", n.ID, "%s の定義が要求ごとに異なります", n.ID)
				}
				named[n.ID] = n
			}
		}
	}
	for _, d := range s.Docs {
		current = d
		switch v := d.Data.(type) {
		case *Requirement:
			if !features[v.FeatureID] {
				issue("error", d.ID, "機能 %s が見つかりません", v.FeatureID)
			}
			count := 0
			for _, sec := range v.Sections {
				count += len(sec.Specs)
				if len(sec.Specs) == 0 {
					issue("warning", sec.ID, "下位要求「%s」に仕様がありません", sec.Title)
				}
				for _, sp := range sec.Specs {
					for _, id := range sp.Screens {
						if s.Find(MockupKind, id) == nil {
							issue("warning", sp.ID, "画面モック %s が未作成です", id)
						}
					}
					for _, id := range sp.APIs {
						if !apis[d.ID][id] {
							issue("error", sp.ID, "API %s が %s の図にありません", id, d.ID)
						}
					}
					for _, id := range sp.Tables {
						if tables[id] == nil {
							issue("error", sp.ID, "テーブル %s が見つかりません", id)
						}
					}
				}
			}
			if count == 0 {
				issue("warning", d.ID, "要求「%s」に仕様がありません", v.Title)
			}
		case *Mockup:
			if !used[d.ID] {
				issue("warning", d.ID, "画面「%s」が仕様に紐づいていません", v.Title)
			}
		case *Graph:
			if s.Find(RequirementKind, d.ID) == nil {
				issue("error", d.ID, "図の要求 %s が見つかりません", d.ID)
			}
			for _, n := range v.Nodes {
				switch n.Type {
				case "screen":
					if s.Find(MockupKind, n.ID) == nil {
						issue("warning", n.ID, "画面モック %s が未作成です", n.ID)
					}
				case "api":
					if !used[n.ID] {
						issue("warning", n.ID, "API %s が仕様に紐づいていません", n.ID)
					}
					if n.Path == "" || n.Method == "" || n.Summary == "" {
						issue("warning", n.ID, "API %s のメソッド、パス、概要を確認してください", n.ID)
					}
				case "table":
					if tables[n.ID] == nil {
						issue("error", n.ID, "テーブル %s が見つかりません", n.ID)
					}
				}
			}
		case *Table:
			if !used[d.ID] {
				issue("warning", d.ID, "テーブル「%s」が仕様に紐づいていません", v.Name)
			}
			for _, c := range v.Columns {
				if c.RefTable != "" {
					t := tables[c.RefTable]
					if t == nil || !slices.ContainsFunc(t.Columns, func(col Column) bool { return col.ID == c.RefColumn }) {
						issue("error", c.ID, "「%s」の外部キーの参照先 %s.%s がありません", c.Name, c.RefTable, c.RefColumn)
					}
				}
			}
		}
	}
}
