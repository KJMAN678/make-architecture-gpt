package design

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

var heading = regexp.MustCompile(`^##[ \t]+(.+?)\s*$`)
var marker = regexp.MustCompile(`\s*<!--\s*(FN-[0-9]+)\s*-->\s*$`)
var counter = regexp.MustCompile(`^<!-- mag-next: (\d+) -->\n?`)

func linesWithIDs(md string) ([]string, []Feature, int) {
	next := 1
	if m := counter.FindStringSubmatch(md); m != nil {
		next, _ = strconv.Atoi(m[1])
		md = md[len(m[0]):]
	}
	lines := strings.Split(strings.ReplaceAll(md, "\r\n", "\n"), "\n")
	items := []Feature{}
	for line, s := range lines {
		match := heading.FindStringSubmatch(s)
		if match == nil {
			continue
		}
		name, id := strings.TrimSpace(match[1]), ""
		if mark := marker.FindStringSubmatch(name); mark != nil {
			id = mark[1]
			name = strings.TrimSpace(marker.ReplaceAllString(name, ""))
			lines[line] = marker.ReplaceAllString(s, "")
			n, _ := strconv.Atoi(id[3:])
			next = max(next, n+1)
		}
		if name != "" {
			items = append(items, Feature{id, name, line + 1})
		}
	}
	return lines, items, next
}

// IDs are comments in the Git file. Hide them in the editor, then reconcile by
// name before using position for in-place renames. Never recycle a deleted ID.
func parseOutline(md, previous string) (*Outline, []byte) {
	lines, items, next := linesWithIDs(md)
	_, old, cursor := linesWithIDs(previous)
	next = max(1, next, cursor)
	used := map[string]bool{}
	for _, f := range items {
		if f.ID != "" {
			used[f.ID] = true
		}
	}
	for i, f := range items {
		if f.ID != "" {
			continue
		}
		for _, p := range old {
			if p.ID != "" && !used[p.ID] && p.Name == f.Name {
				items[i].ID = p.ID
				used[p.ID] = true
				break
			}
		}
	}
	// A renamed heading can also move if its list stays the same.
	if previous != "" {
		oldLines, _, _ := linesWithIDs(previous)
		body := func(lines []string, items []Feature, i int) string {
			end := len(lines)
			if i+1 < len(items) {
				end = items[i+1].Line - 1
			}
			return strings.TrimSpace(strings.Join(lines[items[i].Line:end], "\n"))
		}
		for i, f := range items {
			if f.ID != "" {
				continue
			}
			text := body(lines, items, i)
			if text == "" {
				continue
			}
			for j, p := range old {
				if p.ID != "" && !used[p.ID] && text == body(oldLines, old, j) {
					items[i].ID = p.ID
					used[p.ID] = true
					break
				}
			}
		}
	}
	out := &Outline{Markdown: strings.Join(lines, "\n"), Items: items}
	for i := range items {
		f := &items[i]
		if f.ID == "" && len(old) == len(items) && !used[old[i].ID] {
			f.ID = old[i].ID
		}
		if f.ID == "" {
			f.ID = fmt.Sprintf("FN-%03d", next)
			next++
		}
		used[f.ID] = true
		lines[f.Line-1] += " <!-- " + f.ID + " -->"
	}
	return out, []byte(fmt.Sprintf("<!-- mag-next: %d -->\n%s", next, strings.Join(lines, "\n")))
}
