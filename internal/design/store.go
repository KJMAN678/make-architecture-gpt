package design

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"go.yaml.in/yaml/v3"
)

const MaxDoc = 4 << 20

type Store struct {
	*os.Root
	Project Project
}

func NewID(prefix string) string {
	var b [8]byte
	rand.Read(b[:])
	return fmt.Sprintf("%s-%x", prefix, b[:])
}

func Version(data []byte) string {
	return fmt.Sprintf("%x", sha256.Sum256(data))
}

// Open is used only after the browser has explicitly registered a repository.
func Open(project Project) (*Store, error) {
	parent, err := os.OpenRoot(project.Path)
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	st, err := parent.Lstat("architecture")
	if err != nil {
		return nil, err
	}
	if !st.IsDir() {
		return nil, errors.New("architecture は通常のディレクトリを指定してください")
	}
	root, err := parent.OpenRoot("architecture")
	if err != nil {
		return nil, err
	}
	s := &Store{Root: root}
	b, err := s.read("project.yaml")
	if err == nil {
		err = yaml.Unmarshal(b, &s.Project)
	}
	if err != nil || s.Project.ID == "" || strings.TrimSpace(s.Project.Name) == "" {
		root.Close()
		return nil, errors.New("architecture/project.yaml が見つからないか、形式が正しくありません")
	}
	if project.ID != "" && s.Project.ID != project.ID {
		root.Close()
		return nil, errors.New("プロジェクト ID が登録時と異なります。フォルダを再確認してください")
	}
	s.Project.Path = project.Path
	return s, nil
}

func Create(path, name string) (*Store, error) {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 256 {
		return nil, errors.New("プロジェクト名を入力してください（256 バイト以内）")
	}
	if err := os.MkdirAll(path, 0755); err != nil {
		return nil, err
	}
	parent, err := os.OpenRoot(path)
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	if err := parent.Mkdir("architecture", 0755); err != nil {
		if errors.Is(err, os.ErrExist) {
			return nil, errors.New("architecture が既にあります。「既存を開く」を選択してください")
		}
		return nil, err
	}
	root, err := parent.OpenRoot("architecture")
	if err != nil {
		return nil, err
	}
	s := &Store{Root: root, Project: Project{ID: NewID("prj"), Name: name, Path: path}}
	b, err := yaml.Marshal(s.Project)
	if err == nil {
		err = s.atomic("project.yaml", b)
	}
	if err == nil {
		err = s.atomic("features.md", []byte{})
	}
	if err != nil {
		s.Close()
		return nil, err
	}
	return s, nil
}

// os.Root confines operations to architecture/. Also keep the different
// document directories separate even when a symlink points inside that root.
func (s *Store) checkDir(dir string) error {
	if !filepath.IsLocal(dir) {
		return fmt.Errorf("無効なディレクトリです（%s）", dir)
	}
	for dir != "." {
		st, err := s.Lstat(dir)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		if err == nil && !st.IsDir() {
			return fmt.Errorf("通常のディレクトリではありません（%s）", dir)
		}
		dir = filepath.Dir(dir)
	}
	return nil
}

func (s *Store) read(path string) ([]byte, error) {
	if err := s.checkDir(filepath.Dir(path)); err != nil {
		return nil, err
	}
	info, err := s.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("通常のファイルではありません（%s）", path)
	}
	f, err := s.Root.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, MaxDoc+1))
	if len(data) > MaxDoc {
		return nil, fmt.Errorf("%s が 4 MiB を超えています", path)
	}
	if !utf8.Valid(data) {
		return nil, fmt.Errorf("%s を UTF-8 で保存してください", path)
	}
	return data, err
}

func (s *Store) atomic(path string, b []byte) error {
	dir := filepath.Dir(path)
	if err := s.checkDir(dir); err != nil {
		return err
	}
	if err := s.MkdirAll(dir, 0755); err != nil {
		return err
	}
	if st, err := s.Lstat(dir); err != nil || !st.IsDir() {
		return fmt.Errorf("無効なディレクトリです（%s）", dir)
	}
	temp := filepath.Join(dir, "."+NewID("write"))
	f, err := s.OpenFile(temp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
	if err != nil {
		return err
	}
	defer s.Remove(temp)
	_, err = f.Write(b)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return s.Rename(temp, path)
}

const meta = "<!-- MAG "

func decode(kind, id string, raw []byte) (Document, error) {
	data := emptyData(kind)
	var err error
	switch kind {
	case Features:
		data, _ = parseOutline(string(raw), "")
	case MockupKind:
		m := data.(*Mockup)
		m.Title = id
		m.HTML = string(raw)
		if line, body, found := strings.Cut(m.HTML, "\n"); found && strings.HasPrefix(line, meta) && strings.HasSuffix(line, " -->") {
			err = json.Unmarshal([]byte(line[len(meta):len(line)-4]), &m.Title)
			m.HTML = body
		}
	default:
		dec := yaml.NewDecoder(bytes.NewReader(raw))
		dec.KnownFields(true)
		err = dec.Decode(data)
		if err == nil && dec.Decode(new(any)) != io.EOF {
			err = errors.New("1ファイルに1件の YAML を指定してください")
		}
	}
	if err != nil {
		return Document{}, fmt.Errorf("%s の読み込みに失敗しました。%w", id, err)
	}
	if !finitePositions(data) {
		return Document{}, fmt.Errorf("%s の座標に有限の数値を指定してください", id)
	}
	normalize(data)
	return Document{kind, id, Version(raw), data}, nil
}

func (s *Store) Document(kind, id string) (Document, error) {
	path, err := Filename(kind, id)
	if err != nil {
		return Document{}, err
	}
	raw, err := s.read(path)
	if err != nil {
		return Document{}, err
	}
	return decode(kind, id, raw)
}

// Prepare validates edits and proposals with identical rules. The current
// version is always read from disk, including when approving an old proposal.
func (s *Store) Prepare(c Change) (Document, []byte, error) {
	path, err := Filename(c.Kind, c.ID)
	if err != nil {
		return Document{}, nil, err
	}
	raw, err := s.read(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return Document{}, nil, err
	}
	if err == nil && Version(raw) != c.Version || err != nil && c.Version != "" {
		return Document{}, nil, ErrConflict
	}
	data := emptyData(c.Kind)
	if len(c.Data) == 0 || c.Data[0] != '{' {
		return Document{}, nil, errors.New("設計データをオブジェクトで指定してください")
	}
	dec := json.NewDecoder(bytes.NewReader(c.Data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(data); err != nil {
		return Document{}, nil, fmt.Errorf("入力形式が正しくありません。%w", err)
	}
	normalize(data)
	if err := validate(data); err != nil {
		return Document{}, nil, err
	}
	var b []byte
	switch x := data.(type) {
	case *Outline:
		data, b = parseOutline(x.Markdown, string(raw))
	case *Mockup:
		title, _ := json.Marshal(x.Title)
		b = []byte(meta + string(title) + " -->\n" + x.HTML)
	default:
		b, err = yaml.Marshal(data)
		if err != nil {
			return Document{}, nil, err
		}
	}
	if len(b) > MaxDoc {
		return Document{}, nil, errors.New("1ファイルあたり 4 MiB 以下にしてください")
	}
	return Document{c.Kind, c.ID, Version(b), data}, b, nil
}

func (s *Store) Save(c Change) (Document, error) {
	doc, b, err := s.Prepare(c)
	if err != nil {
		return Document{}, err
	}
	path, _ := Filename(c.Kind, c.ID)
	return doc, s.atomic(path, b)
}

func (s *Store) Delete(kind, id, version string) error {
	if kind == Features {
		return errors.New("機能一覧は削除できません")
	}
	doc, err := s.Document(kind, id)
	if err != nil {
		return err
	}
	if doc.Version != version {
		return ErrConflict
	}
	path, _ := Filename(kind, id)
	return s.Remove(path)
}

func (s *Store) Snapshot() Snapshot {
	snap := Snapshot{Project: s.Project, Docs: []Document{}, Issues: []Issue{}}
	load := func(kind, id string) {
		d, err := s.Document(kind, id)
		if err != nil {
			snap.Issues = append(snap.Issues, Issue{kind, id, "", err.Error(), "error"})
			return
		}
		snap.Docs = append(snap.Docs, d)
	}
	load(Features, Features)
	for _, kind := range []string{RequirementKind, MockupKind, GraphKind, TableKind} {
		spec := kinds[kind]
		if err := s.checkDir(spec.dir); err != nil {
			snap.Issues = append(snap.Issues, Issue{kind, "", "", err.Error(), "error"})
			continue
		}
		entries, err := fs.ReadDir(s.FS(), spec.dir)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			snap.Issues = append(snap.Issues, Issue{kind, "", "", err.Error(), "error"})
		}
		for _, entry := range entries {
			if !strings.HasSuffix(entry.Name(), spec.ext) {
				continue
			}
			id := strings.TrimSuffix(entry.Name(), spec.ext)
			load(kind, id)
		}
	}
	snap.Check()
	return snap
}
