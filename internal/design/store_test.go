package design

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func create(t *testing.T) *Store {
	t.Helper()
	s, err := Create(t.TempDir(), "本棚")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}
func edit(t *testing.T, d Document) Change {
	t.Helper()
	b, err := json.Marshal(d.Data)
	if err != nil {
		t.Fatal(err)
	}
	return Change{d.Kind, d.ID, d.Version, b}
}
func TestOutlineRetainsIDs(t *testing.T) {
	s := create(t)
	want := []struct{ md, ids string }{
		{"## 認証\n- ログイン\n## 注文\n- 購入", "FN-001,FN-002"},
		{"## 注文\n- 購入\n## 認証\n- ログイン", "FN-002,FN-001"},
		{"## 注文\n- 購入\n## 認証処理\n- ログインしたい", "FN-002,FN-001"},
		{"## 認証処理\n- ログインしたい", "FN-001"},
		{"## 認証処理\n- ログインしたい\n## 本棚\n- 読む", "FN-001,FN-003"},
	}
	for _, tc := range want {
		d, err := s.Document(Features, Features)
		if err != nil {
			t.Fatal(err)
		}
		d.Data = &Outline{Markdown: tc.md}
		if _, err := s.Save(edit(t, d)); err != nil {
			t.Fatal(err)
		}
		d, err = s.Document(Features, Features)
		if err != nil {
			t.Fatal(err)
		}
		out := d.Data.(*Outline)
		ids := []string{}
		for _, f := range out.Items {
			ids = append(ids, f.ID)
		}
		if strings.Join(ids, ",") != tc.ids || out.Markdown != tc.md {
			t.Fatalf("got %#v", out)
		}
	}
}

func TestExternalChangeAndChecks(t *testing.T) {
	s := create(t)
	if err := s.SeedExample(); err != nil {
		t.Fatal(err)
	}
	if issues := s.Snapshot().Issues; len(issues) != 0 {
		t.Fatalf("unexpected sample issues: %+v", issues)
	}
	d, err := s.Document(TableKind, "TBL-001")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Remove("database/TBL-001.yaml"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Save(edit(t, d)); !errors.Is(err, ErrConflict) {
		t.Fatal("expected conflict", err)
	}
	if err := s.Remove("mockups/SCR-002.html"); err != nil {
		t.Fatal(err)
	}
	if err := s.WriteFile("requirements/REQ-001.yaml", []byte("sections: []\ntitle: テスト\nfeatureId: FN-001\n"), 0644); err != nil {
		t.Fatal(err)
	}
	issues := s.Snapshot().Issues
	for _, want := range []string{"仕様がありません", "外部キー", "TBL-001", "未作成"} {
		found := false
		for _, i := range issues {
			if strings.Contains(i.Text, want) {
				found = true
			}
		}
		if !found {
			t.Errorf("%s was not detected: %v", want, issues)
		}
	}
	if err := s.WriteFile("requirements/REQ-001.yaml", []byte("[["), 0644); err != nil {
		t.Fatal(err)
	}
	snap := s.Snapshot()
	if snap.Find(RequirementKind, "REQ-001") != nil || snap.Find(RequirementKind, "REQ-002") == nil || len(snap.Issues) == 0 {
		t.Fatal("must still load unaffected files")
	}
}

func TestExport(t *testing.T) {
	s := create(t)
	if err := s.SeedExample(); err != nil {
		t.Fatal(err)
	}
	b, err := s.Export(s.Snapshot(), []Unresolved{{"proposal", "pending", "REQ-001", "", "要相談"}})
	if err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	checkLinks(t, z)
	for name, want := range map[string][]string{
		"features/ユーザー認証.md":   {"REQ-001", "REQ-002", "flowchart LR", "../mockups/SCR-001.html", "../database.md#tbl-001", "## API 一覧", "| API-001 | POST | /login |", "| API-002 | POST | /logout |"},
		"mockups/SCR-001.html": {"SCR-002.html"},
		"database.md":          {"erDiagram", "TBL-001", "ユーザー"},
		"README.md":            {"承認待ち", "要相談"}, "implementation.md": {"README.md", "database.md"},
	} {
		data, err := fs.ReadFile(z, name)
		if err != nil {
			t.Fatal(err)
		}
		for _, v := range want {
			if !bytes.Contains(data, []byte(v)) {
				t.Errorf("%s missing %s", name, v)
			}
		}
		if name == "database.md" && bytes.Count(data, []byte("## TBL-001 ")) != 1 {
			t.Error("expected one user table")
		}
		local, err := s.ReadFile("docs/" + name)
		if err != nil || !bytes.Equal(data, local) {
			t.Error("zip and on-disk export differ", name)
		}
	}
	if err := s.WriteFile("docs/README.md", []byte("manual"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Export(s.Snapshot(), nil); err == nil {
		t.Error("must protect hand-edited docs")
	}
}

// Verify the archive itself so these checks also catch missing ZIP entries.
func checkLinks(t *testing.T, z *zip.Reader) {
	t.Helper()
	mdLink := regexp.MustCompile(`\]\(([^)]+)\)`)
	htmlLink := regexp.MustCompile(`href="([^"]+)"`)
	links := 0
	for _, entry := range z.File {
		link := mdLink
		if strings.HasSuffix(entry.Name, ".html") {
			link = htmlLink
		}
		data, err := fs.ReadFile(z, entry.Name)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range link.FindAllStringSubmatch(string(data), -1) {
			u, err := url.Parse(m[1])
			if err != nil || u.IsAbs() || u.Host != "" || path.IsAbs(u.Path) {
				t.Errorf("expected relative link in %s: %s", entry.Name, m[1])
				continue
			}
			dst := path.Join(path.Dir(entry.Name), u.Path)
			if u.Path == "" {
				dst = entry.Name
			}
			contents, err := fs.ReadFile(z, dst)
			if err != nil {
				t.Errorf("%s → %s: %v", entry.Name, m[1], err)
				continue
			}
			if u.Fragment != "" && !bytes.Contains(contents, []byte(`id="`+u.Fragment+`"`)) {
				t.Errorf("%s → %s: anchor not found", entry.Name, m[1])
			}
			links++
		}
	}
	if links < 12 {
		t.Errorf("too few internal links: %d", links)
	}
}

func TestPathsAndExistingProjects(t *testing.T) {
	s := create(t)
	if _, err := Create(s.Project.Path, "別の設計"); err == nil {
		t.Error("must not reuse an existing folder")
	}
	if _, err := Filename(MockupKind, "SCR-../../data"); err == nil {
		t.Fatal("traversal")
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(s.Name(), "mockups")); err != nil {
		t.Fatal(err)
	}
	d := Document{MockupKind, "SCR-001", "", &Mockup{"ログイン", "html"}}
	if _, err := s.Save(edit(t, d)); err == nil {
		t.Error("must reject symlink")
	}
}

func TestGitRestoreRechecksReferences(t *testing.T) {
	gitPath, err := exec.LookPath("git")
	if err != nil {
		t.Skip("requires git")
	}
	s := create(t)
	git := func(args ...string) {
		t.Helper()
		cmd := exec.Command(gitPath, args...)
		cmd.Dir = s.Project.Path
		cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null", "HOME=" + s.Project.Path}
		if output, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %s: %s (%v)", args[0], output, err)
		}
	}
	if err := s.SeedExample(); err != nil {
		t.Fatal(err)
	}
	git("init", "--quiet")
	git("add", "architecture/database/TBL-001.yaml")
	parent, err := s.Document(TableKind, "TBL-001")
	if err != nil {
		t.Fatal(err)
	}
	parent.Data.(*Table).Columns[0].ID = "COL-111"
	child, err := s.Document(TableKind, "TBL-002")
	if err != nil {
		t.Fatal(err)
	}
	child.Data.(*Table).Columns[1].RefColumn = "COL-111"
	for _, d := range []Document{parent, child} {
		if _, err := s.Save(edit(t, d)); err != nil {
			t.Fatal(err)
		}
	}
	if issues := s.Snapshot().Issues; len(issues) != 0 {
		t.Fatalf("before restore: %v", issues)
	}
	git("restore", "--worktree", "--", "architecture/database/TBL-001.yaml")
	snap := s.Snapshot()
	if len(snap.Issues) != 1 || snap.Issues[0].ID != "TBL-002" || !strings.Contains(snap.Issues[0].Text, "COL-111") {
		t.Fatal(snap.Issues)
	}
	if snap.Find(TableKind, "TBL-001").Version != parent.Version {
		t.Fatal("wrong restored version")
	}
}

func TestManualEditIssues(t *testing.T) {
	s := create(t)
	if err := s.SeedExample(); err != nil {
		t.Fatal(err)
	}
	req, err := s.Document(RequirementKind, "REQ-002")
	if err != nil {
		t.Fatal(err)
	}
	v := req.Data.(*Requirement)
	v.Sections[0].Specs[0].ID = "SPEC-001"
	v.Sections[0].Specs[1].APIs = []string{"API-001"}
	if _, err := s.Save(edit(t, req)); err != nil {
		t.Fatal(err)
	}
	if err := s.WriteFile("database/TBL-002.yaml", []byte("name: テスト\nposition: {x: .inf, y: .nan}\n"), 0644); err != nil {
		t.Fatal(err)
	}
	snap := s.Snapshot()
	if _, err := json.Marshal(snap); err != nil {
		t.Fatal(err)
	}
	for _, msg := range []string{"API-001 が REQ-002", "SPEC-001 が重複", "座標"} {
		found := false
		for _, i := range snap.Issues {
			if strings.Contains(i.Text, msg) {
				found = true
			}
		}
		if !found {
			t.Errorf("missing issue %s in %v", msg, snap.Issues)
		}
	}
	v.Sections[0].Specs[0].Screens = []string{"TBL-001"}
	if err := validate(v); err == nil {
		t.Error("type mismatch in screen references")
	}
}

func TestInternalSymlinkIsNotAFileAlias(t *testing.T) {
	s := create(t)
	if err := s.SeedExample(); err != nil {
		t.Fatal(err)
	}
	if err := s.Rename("requirements", "real"); err != nil {
		t.Fatal(err)
	}
	if err := s.Symlink("real", "requirements"); err != nil {
		t.Fatal(err)
	}
	b, err := s.ReadFile("real/REQ-001.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(RequirementKind, "REQ-001", Version(b)); err == nil {
		t.Fatal("deleted through symlink")
	}
	if d, err := s.ReadFile("real/REQ-001.yaml"); err != nil || !bytes.Equal(b, d) {
		t.Fatal("unexpected write")
	}
}

func TestExportAfterCaseOnlyRename(t *testing.T) {
	s := create(t)
	for _, name := range []string{"Login", "LOGIN", "認証"} {
		doc, err := s.Document(Features, Features)
		if err != nil {
			t.Fatal(err)
		}
		doc.Data = &Outline{Markdown: "## " + name + "\n- ログインしたい"}
		if _, err = s.Save(edit(t, doc)); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Export(s.Snapshot(), nil); err != nil {
			t.Fatal(err)
		}
		list, err := fs.ReadDir(s.FS(), "docs/features")
		if err != nil || len(list) != 1 {
			t.Fatal("unexpected exports", list, err)
		}
		md, err := s.ReadFile("docs/features/" + name + ".md")
		if err != nil || !strings.Contains(string(md), "# "+name) {
			t.Fatal("missing renamed file", err)
		}
	}
}

func TestExportNormalizesJapaneseFileNames(t *testing.T) {
	s := create(t)
	doc, err := s.Document(Features, Features)
	if err != nil {
		t.Fatal(err)
	}
	doc.Data = &Outline{Markdown: "## ログイン\n- 最初\n## ロク\u3099イン\n- 次"}
	if _, err = s.Save(edit(t, doc)); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if _, err := s.Export(s.Snapshot(), nil); err != nil {
			t.Fatal(err)
		}
		for name, label := range map[string]string{"ログイン": "最初", "ログイン-2": "次"} {
			content, err := s.ReadFile("docs/features/" + name + ".md")
			if err != nil || !strings.Contains(string(content), label) {
				t.Fatalf("%s: %s %v", name, content, err)
			}
		}
	}
}
