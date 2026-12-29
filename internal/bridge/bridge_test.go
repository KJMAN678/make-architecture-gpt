package bridge

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/KJMAN678/make-architecture-gpt/internal/server"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestMCPToolsWhenWebServerIsStopped(t *testing.T) {
	home := t.TempDir()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	a, b := mcp.NewInMemoryTransports()
	ss, err := New(home).Connect(ctx, a, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ss.Close()
	cs, err := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil).Connect(ctx, b, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer cs.Close()
	list, err := cs.ListTools(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	names := []string{}
	for _, tool := range list.Tools {
		names = append(names, tool.Name)
	}
	slices.Sort(names)
	want := []string{"project_context", "propose_change", "read_document", "report_finding", "save_features", "save_graph", "save_mockup", "save_requirement", "save_table", "set_request_status"}
	if !slices.Equal(names, want) {
		t.Fatalf("unexpected tools: %v", names)
	}
	result, err := cs.CallTool(ctx, &mcp.CallToolParams{Name: "project_context", Arguments: map[string]any{}})
	if err != nil {
		t.Fatal(err)
	}
	if !result.IsError || len(result.Content) == 0 || !strings.Contains(result.Content[0].(*mcp.TextContent).Text, "手動で起動") {
		t.Fatalf("unexpected response: %+v", result)
	}
	entries, err := os.ReadDir(home)
	if err != nil || len(entries) != 0 {
		t.Fatalf("a tool must never start the web server or create its files: %v %v", entries, err)
	}
}

func TestEndpointRequiresExactLoopbackAddress(t *testing.T) {
	c := Client{Home: t.TempDir()}
	for _, host := range []string{"", "127.0.0.1:0", "127.0.0.1:70000", "127.0.0.1:7341/path", "localhost:7341", "192.0.2.1:7341"} {
		b, err := json.Marshal(server.Endpoint{Address: host, Token: "test"})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(c.Home, "endpoint.json"), b, 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := c.call(t.Context(), server.Command{Op: "context"}); err == nil || err.Error() != offline {
			t.Errorf("unexpected server for %s: %v", host, err)
		}
	}
}
