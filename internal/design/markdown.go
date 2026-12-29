package design

import (
	"fmt"
	"html"
	"net/url"
	"sort"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

type Unresolved struct {
	Type, Status, ID, Target, Text string
}

type builder struct{ strings.Builder }

func (b *builder) line(format string, args ...any) { fmt.Fprintf(&b.Builder, format+"\n", args...) }
func md(s string) string {
	return strings.NewReplacer("\r", " ", "\n", " ", "\\", "\\\\", "|", "\\|", "[", "\\[", "]", "\\]", "*", "\\*", "`", "\\`").Replace(html.EscapeString(s))
}
func fileName(s string) string {
	// APFS treats canonically equivalent spellings as the same name. Normalize
	// before deduplicating so decomposed kana also get distinct export files.
	s = norm.NFC.String(s)
	s = strings.TrimSpace(strings.Map(func(r rune) rune {
		if strings.ContainsRune("/\\:*?\"<>|", r) || unicode.IsControl(r) {
			return '_'
		}
		return r
	}, s))
	if s == "" || strings.HasPrefix(s, ".") {
		s = "機能-" + s
	}
	if r := []rune(s); len(r) > 54 {
		s = string(r[:54])
	}
	return s
}

func (s Snapshot) markdown(unresolved []Unresolved) map[string][]byte {
	files := map[string][]byte{}
	var index builder
	index.line("# %s\n\n## 機能別の設計\n", md(s.Project.Name))
	var features []Feature
	groups := map[string][]Document{}
	for _, d := range s.Docs {
		switch x := d.Data.(type) {
		case *Outline:
			features = x.Items
		case *Requirement:
			groups[x.FeatureID] = append(groups[x.FeatureID], d)
		case *Mockup:
			files["mockups/"+d.ID+".html"] = []byte(x.HTML)
		}
	}
	seen := map[string]bool{}
	write := func(f Feature) {
		name := fileName(f.Name)
		for i := 2; seen[strings.ToLower(name)]; i++ {
			name = fmt.Sprintf("%s-%d", fileName(f.Name), i)
		}
		seen[strings.ToLower(name)] = true
		index.line("- [%s](features/%s.md)（%s）", md(f.Name), url.PathEscape(name), md(f.ID))
		files["features/"+name+".md"] = s.featureMarkdown(f, groups[f.ID])
		delete(groups, f.ID)
	}
	for _, f := range features {
		write(f)
	}
	// Preserve orphaned requirements when exporting a partially restored project.
	ids := []string{}
	for id := range groups {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		write(Feature{ID: id, Name: "未分類 " + id})
	}
	files["database.md"] = s.databaseMarkdown()
	index.line("\n## 共通資料\n\n- [論理データベース設計](database.md)\n- [実装指示書](implementation.md)\n\n## 未解決事項\n")
	if len(unresolved)+len(s.Issues) == 0 {
		index.line("なし")
	}
	labels := map[string]string{"request": "修正依頼", "proposal": "変更提案", "finding": "AI レビュー", "open": "未対応", "working": "対応中", "done": "確認待ち", "pending": "承認待ち"}
	for _, u := range unresolved {
		index.line("- %s（%s） %s %s — %s", labels[u.Type], labels[u.Status], md(u.ID), md(u.Target), md(u.Text))
	}
	for _, v := range s.Issues {
		index.line("- 自動検査 %s %s — %s", md(v.ID), md(v.Target), md(v.Text))
	}
	files["README.md"] = []byte(index.String())
	files["implementation.md"] = []byte(fmt.Sprintf("# %s の実装指示書\n\n", md(s.Project.Name)) + `1. [目次と未解決事項](README.md) を読み、実装対象に関係する未承認の提案や未確定の仕様をユーザーに確認してください。承認されるまで実装には含めません。
2. 対象の機能別資料にある要求 ID と仕様 ID をたどり、正常系と異常系の受け入れ条件を整理してください。
3. 画面モックは表示と操作の参考に使い、実装コードは別途作成してください。ロバストネス図で API と処理の対応を確認してください。
4. [論理 ER図とテーブル定義](database.md) を参照して、API の入出力と DB の物理名・型・インデックスを実装時に決定してください。
5. 実装結果とテスト結果を仕様 ID ごとに報告してください。
`)
	return files
}

func (s Snapshot) featureMarkdown(f Feature, reqs []Document) []byte {
	var b builder
	b.line("# %s\n\n%s ・ [設計の目次と未解決事項](../README.md) ・ [テーブル定義](../database.md)\n", md(f.Name), md(f.ID))
	if d := s.Find(Features, Features); d != nil && f.Line > 0 {
		out := d.Data.(*Outline)
		lines := strings.Split(out.Markdown, "\n")
		end := len(lines)
		for _, item := range out.Items {
			if item.Line > f.Line {
				end = item.Line - 1
				break
			}
		}
		b.line("%s\n", strings.TrimSpace(strings.Join(lines[f.Line:end], "\n")))
	}
	type apiDefinition struct{ id, method, path, summary string }
	var apis []apiDefinition
	uses := map[apiDefinition][]string{}
	for _, d := range reqs {
		r := d.Data.(*Requirement)
		b.line("## %s %s\n\n%s\n", d.ID, md(r.Title), md(r.Reason))
		related := map[string]bool{}
		for _, section := range r.Sections {
			b.line("### %s %s\n\n%s\n", md(section.ID), md(section.Title), md(section.Reason))
			for _, sp := range section.Specs {
				b.line("- **%s** %s", md(sp.ID), md(sp.Text))
				for _, screen := range sp.Screens {
					b.line("  - %s", s.screenLink(screen))
					related[screen] = true
				}
				for _, api := range sp.APIs {
					b.line("  - API %s", md(api))
				}
				for _, table := range sp.Tables {
					b.line("  - %s", s.tableLink(table))
					related[table] = true
				}
			}
			b.line("")
		}
		if g := s.Find(GraphKind, d.ID); g != nil {
			graph := g.Data.(*Graph)
			b.line("### ロバストネス図\n\n```mermaid\nflowchart LR")
			ids := map[string]int{}
			for i, n := range graph.Nodes {
				ids[n.ID] = i + 1
				name := n.Name
				if n.Type == "api" {
					name = n.Method + " " + n.Path
				}
				b.line("  n%d[\"%s\"]", i+1, mermaidText(n.ID+" "+name))
			}
			for _, e := range graph.Edges {
				label := ""
				if e.Label != "" {
					label = "|\"" + mermaidText(e.Label) + "\"|"
				}
				b.line("  n%d -->%s n%d", ids[e.From], label, ids[e.To])
			}
			b.line("```\n")
			var additional []string
			for _, n := range graph.Nodes {
				if n.Type == "api" {
					api := apiDefinition{n.ID, n.Method, n.Path, n.Summary}
					if _, seen := uses[api]; !seen {
						apis = append(apis, api)
					}
					uses[api] = append(uses[api], d.ID)
				}
				if related[n.ID] {
					continue
				}
				if n.Type == "screen" {
					additional = append(additional, s.screenLink(n.ID))
				}
				if n.Type == "table" {
					additional = append(additional, s.tableLink(n.ID))
				}
			}
			if len(additional) > 0 {
				b.line("### 図の関連設計\n\n- %s\n", strings.Join(additional, "\n- "))
			}
		}
	}
	if len(apis) > 0 {
		b.line("## API 一覧\n\n| ID | メソッド | パス | 概要 | 要求 |\n| --- | --- | --- | --- | --- |")
		for _, api := range apis {
			b.line("| %s | %s | %s | %s | %s |", md(api.id), md(api.method), md(api.path), md(api.summary), strings.Join(uses[api], "、"))
		}
	}
	return []byte(b.String())
}
func (s Snapshot) screenLink(id string) string {
	if doc := s.Find(MockupKind, id); doc != nil {
		return fmt.Sprintf("[%s %s](../mockups/%s.html)", id, md(doc.Data.(*Mockup).Title), id)
	}
	return "画面 " + md(id) + "（未作成）"
}
func (s Snapshot) tableLink(id string) string {
	if d := s.Find(TableKind, id); d != nil {
		return fmt.Sprintf("[%s %s](../database.md#%s)", id, md(d.Data.(*Table).Name), strings.ToLower(id))
	}
	return "テーブル " + md(id) + "（未定義）"
}

func mermaidText(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune("\"`<>|{}[]#\\", r) {
			return ' '
		}
		return r
	}, s)
}

func erToken(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return '_'
	}, s)
	if s == "" {
		return "未設定"
	}
	if s[0] >= '0' && s[0] <= '9' {
		return "_" + s
	}
	return s
}

func (s Snapshot) databaseMarkdown() []byte {
	var b, detail builder
	b.line("# 論理データベース設計\n\n[目次](README.md)\n")
	ids := map[string]string{}
	for _, d := range s.Docs {
		if d.Kind == TableKind {
			ids[d.ID] = fmt.Sprintf("T%d", len(ids)+1)
		}
	}
	if len(ids) == 0 {
		b.line("テーブルはまだありません。")
		return []byte(b.String())
	}
	b.line("```mermaid\nerDiagram")
	for _, d := range s.Docs {
		if d.Kind != TableKind {
			continue
		}
		t := d.Data.(*Table)
		detail.line("<a id=\"%s\"></a>\n\n## %s %s\n\n| ID | 論理名 | 型 | キー | 必須 | 参照先 | 多重度 |\n| --- | --- | --- | --- | --- | --- | --- |", strings.ToLower(d.ID), d.ID, md(t.Name))
		b.line("  %s[\"%s\"]", ids[d.ID], mermaidText(t.Name))
		if len(t.Columns) > 0 {
			b.line("  %s {", ids[d.ID])
		}
		for _, col := range t.Columns {
			keys := []string{}
			if col.PK {
				keys = append(keys, "PK")
			}
			if col.Unique {
				keys = append(keys, "UK")
			}
			target, required := "", ""
			if col.Required {
				required = "必須"
			}
			if col.RefTable != "" {
				keys = append(keys, "FK")
				target = col.RefTable + "." + col.RefColumn
			}
			b.line("    %s %s %s", erToken(col.Type), erToken(col.Name), strings.Join(keys, ", "))
			detail.line("| %s | %s | %s | %s | %s | %s | %s |", md(col.ID), md(col.Name), md(col.Type), strings.Join(keys, ", "), required, md(target), md(col.Cardinality))
		}
		if len(t.Columns) > 0 {
			b.line("  }")
		}
		detail.line("")
	}
	arrows := map[string]string{"1:N": "||--o{", "1:1": "||--||", "0..1:N": "|o--o{", "0..1:1": "|o--||"}
	for _, d := range s.Docs {
		if d.Kind != TableKind {
			continue
		}
		for _, col := range d.Data.(*Table).Columns {
			if ids[col.RefTable] != "" && arrows[col.Cardinality] != "" {
				b.line("  %s %s %s : \"%s\"", ids[col.RefTable], arrows[col.Cardinality], ids[d.ID], mermaidText(col.Name))
			}
		}
	}
	b.line("```\n")
	return []byte(b.String() + detail.String())
}
