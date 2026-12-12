package store

import (
	"path/filepath"
	"testing"
)

func TestSeedExampleData(t *testing.T) {
	st, err := Open(filepath.Join(t.TempDir(), "seed.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer st.Close()
	if err := st.EnsureDefaultWorkspace(); err != nil {
		t.Fatalf("default workspace: %v", err)
	}

	seeded, err := st.SeedExampleData()
	if err != nil || !seeded {
		t.Fatalf("seed = %v, %v; want true", seeded, err)
	}

	state, err := st.ListState()
	if err != nil {
		t.Fatalf("state: %v", err)
	}
	if len(state) != 2 {
		t.Fatalf("workspaces = %d, want Default + Example", len(state))
	}
	var example *WorkspaceSummary
	for i := range state {
		if state[i].Name == ExampleWorkspaceName {
			example = &state[i]
		}
	}
	if example == nil {
		t.Fatalf("example workspace missing")
	}
	if len(example.Threads) != 2 {
		t.Fatalf("example threads = %d, want 2", len(example.Threads))
	}

	login := example.Threads[0]
	if login.Title != "示例 · 登录页改版" {
		t.Fatalf("first example thread = %q", login.Title)
	}
	if login.SentBatches != 2 {
		t.Fatalf("sent batches = %d, want 2", login.SentBatches)
	}
	if login.Progress.Total != 7 || login.Progress.Done != 5 {
		t.Fatalf("progress = %+v, want 5/7", login.Progress)
	}

	detail, err := st.LoadThread(login.ID)
	if err != nil {
		t.Fatalf("load thread: %v", err)
	}
	if len(detail.Inbox) != 3 {
		t.Fatalf("inbox = %d, want 3", len(detail.Inbox))
	}
	if len(detail.Batches) != 3 {
		t.Fatalf("batches = %d, want 3", len(detail.Batches))
	}
	if detail.Inbox[0].OriginBatchID == "" || detail.Inbox[0].PullReason == "" {
		t.Fatalf("pulled inbox item lost its origin: %+v", detail.Inbox[0])
	}
	if len(detail.Batches[0].Sections) != 1 || len(detail.Batches[0].Sections[0].Items) != 2 {
		t.Fatalf("first sent batch sections = %+v", detail.Batches[0].Sections)
	}

	// The demo is a one-off: a second call must not duplicate anything.
	again, err := st.SeedExampleData()
	if err != nil {
		t.Fatalf("second seed: %v", err)
	}
	if again {
		t.Fatalf("second seed wrote data again")
	}
	state, err = st.ListState()
	if err != nil {
		t.Fatalf("state after second seed: %v", err)
	}
	if len(state) != 2 || len(state[1].Threads) != 2 {
		t.Fatalf("seed duplicated: %d workspaces", len(state))
	}
}

func TestSeedExampleDataSkipsExistingData(t *testing.T) {
	st, err := Open(filepath.Join(t.TempDir(), "seed-existing.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer st.Close()
	if err := st.EnsureDefaultWorkspace(); err != nil {
		t.Fatalf("default workspace: %v", err)
	}
	ws, err := st.ListWorkspaces()
	if err != nil || len(ws) != 1 {
		t.Fatalf("workspaces: %v, %v", ws, err)
	}
	if _, err := st.CreateThread(ws[0].ID, "已有内容"); err != nil {
		t.Fatalf("create thread: %v", err)
	}
	seeded, err := st.SeedExampleData()
	if err != nil {
		t.Fatalf("seed: %v", err)
	}
	if seeded {
		t.Fatalf("seeded over existing data")
	}
	state, err := st.ListState()
	if err != nil {
		t.Fatalf("state: %v", err)
	}
	if len(state) != 1 {
		t.Fatalf("workspaces = %d, want 1", len(state))
	}
}
