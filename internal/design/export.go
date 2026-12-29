package design

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"sort"
	"strings"
)

// Only overwrite or retire files that still match our previous export. A
// hand-edited document under docs/ is not an implicit grant to delete it.
func (s *Store) Export(snap Snapshot, unresolved []Unresolved) ([]byte, error) {
	files := snap.markdown(unresolved)
	manifest := "docs/.mag-files.json"
	previous := map[string]string{}
	if raw, err := s.read(manifest); err == nil {
		if err := json.Unmarshal(raw, &previous); err != nil {
			return nil, fmt.Errorf("出力管理ファイルが壊れています。%w", err)
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	for _, dir := range []string{"docs", "docs/features", "docs/mockups"} {
		if st, err := s.Lstat(dir); err == nil && !st.IsDir() {
			return nil, fmt.Errorf("通常のディレクトリではありません（%s）", dir)
		}
	}
	next := map[string]string{}
	paths := []string{}
	for name, b := range files {
		next[name] = Version(b)
		paths = append(paths, name)
	}
	sort.Strings(paths)
	stale := map[string]fs.FileInfo{}
	for name, version := range previous {
		if !fs.ValidPath(name) || !allowedOutput(name) {
			return nil, errors.New("出力管理ファイルに無効なパスがあります")
		}
		if _, ok := files[name]; ok {
			continue
		}
		if data, err := s.read("docs/" + name); err == nil && Version(data) == version {
			if info, err := s.Lstat("docs/" + name); err == nil {
				stale[name] = info
			}
		}
	}
	for _, name := range paths {
		old, err := s.read("docs/" + name)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		expected, known := previous[name]
		if !known && len(stale) > 0 {
			// On a case-insensitive volume a renamed heading can still resolve
			// to the original file. Compare file identity, never just the name.
			info, err := s.Lstat("docs/" + name)
			if err != nil {
				return nil, err
			}
			for prior, oldInfo := range stale {
				if os.SameFile(oldInfo, info) {
					expected = previous[prior]
					delete(stale, prior)
					break
				}
			}
		}
		if hash := Version(old); hash != expected && hash != next[name] {
			return nil, fmt.Errorf("docs/%s に手編集があります。別の場所に退避してから再出力してください", name)
		}
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, name := range paths {
		f, err := zw.Create(name)
		if err != nil {
			return nil, err
		}
		if _, err = f.Write(files[name]); err != nil {
			return nil, err
		}
		if err = s.atomic("docs/"+name, files[name]); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	for name := range stale {
		if b, err := s.read("docs/" + name); err != nil || Version(b) != previous[name] {
			continue
		}
		if err := s.Remove("docs/" + name); err != nil && !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
	}
	b, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return nil, err
	}
	if err := s.atomic(manifest, b); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func allowedOutput(name string) bool {
	return name == "README.md" || name == "database.md" || name == "implementation.md" ||
		path.Dir(name) == "features" && strings.HasSuffix(name, ".md") ||
		path.Dir(name) == "mockups" && strings.HasSuffix(name, ".html")
}
