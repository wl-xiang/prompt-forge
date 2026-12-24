package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"promptforge/internal/store"
)

type testEnv struct {
	srv *Server
	st  *store.Store
	dir string
}

func newTestEnv(t *testing.T, token string) *testEnv {
	t.Helper()
	return newTestEnvWithPassword(t, token, "")
}

func newTestEnvWithPassword(t *testing.T, token, password string) *testEnv {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "test.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { st.Close() })
	if err := st.EnsureDefaultWorkspace(); err != nil {
		t.Fatalf("default workspace: %v", err)
	}
	srv := New(Options{
		Store:      st,
		Token:      token,
		Password:   password,
		Version:    "test",
		DataDir:    dir,
		IndexHTML:  []byte("<html></html>"),
		DefaultDir: dir,
	})
	return &testEnv{srv: srv, st: st, dir: dir}
}

func (e *testEnv) do(t *testing.T, method, path string, body interface{}) map[string]interface{} {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code >= 400 {
		t.Fatalf("%s %s -> %d: %s", method, path, rec.Code, rec.Body.String())
	}
	out := map[string]interface{}{}
	if rec.Body.Len() > 0 {
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode %s: %v\n%s", path, err, rec.Body.String())
		}
	}
	return out
}

func (e *testEnv) raw(method, path string, body interface{}) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

func asMap(v interface{}) map[string]interface{} {
	m, _ := v.(map[string]interface{})
	return m
}

func asList(v interface{}) []interface{} {
	l, _ := v.([]interface{})
	return l
}

func TestEndToEndWorkflow(t *testing.T) {
	e := newTestEnv(t, "")

	state := e.do(t, "GET", "/api/state", nil)
	workspaces := asList(state["workspaces"])
	if len(workspaces) != 1 {
		t.Fatalf("workspaces = %d", len(workspaces))
	}
	wsID := asMap(workspaces[0])["id"].(string)

	created := e.do(t, "POST", "/api/threads", map[string]interface{}{"workspaceId": wsID, "title": "Demo Thread"})
	thread := asMap(created["thread"])
	threadID := asMap(thread["thread"])["id"].(string)
	batches := asList(thread["batches"])
	if len(batches) != 1 {
		t.Fatalf("initial batches = %d", len(batches))
	}
	draftID := asMap(batches[0])["id"].(string)

	// Three items in the inbox.
	e.do(t, "POST", "/api/threads/"+threadID+"/items", map[string]interface{}{
		"bodies": []string{"第一条需求", "第二条需求\n多行内容", "第三条需求"},
	})
	detail := e.do(t, "GET", "/api/threads/"+threadID, nil)
	inbox := asList(detail["inbox"])
	if len(inbox) != 3 {
		t.Fatalf("inbox = %d", len(inbox))
	}
	id1 := asMap(inbox[0])["id"].(string)
	id2 := asMap(inbox[1])["id"].(string)
	id3 := asMap(inbox[2])["id"].(string)

	// One section, then arrange: two items in the section, one ungrouped.
	e.do(t, "POST", "/api/batches/"+draftID+"/sections", map[string]interface{}{"title": "登录"})
	detail = e.do(t, "GET", "/api/threads/"+threadID, nil)
	batch0 := asMap(asList(detail["batches"])[0])
	sectionID := asMap(asList(batch0["sections"])[0])["id"].(string)

	e.do(t, "PUT", "/api/threads/"+threadID+"/layout", map[string]interface{}{
		"inbox": []string{},
		"batches": []map[string]interface{}{
			{
				"id":    draftID,
				"items": []string{id3},
				"sections": []map[string]interface{}{
					{"id": sectionID, "items": []string{id1, id2}},
				},
			},
		},
	})

	// Prompt text: ungrouped first numbered from 1, section restarts at 1.
	prompt := e.do(t, "GET", "/api/batches/"+draftID+"/prompt", nil)
	text := prompt["text"].(string)
	want := "1. 第三条需求\n\n# 登录\n\n1. 第一条需求\n2. 第二条需求\n   多行内容"
	if text != want {
		t.Fatalf("prompt mismatch\n--- got ---\n%s\n--- want ---\n%s", text, want)
	}
	if prompt["itemCount"].(float64) != 3 {
		t.Fatalf("itemCount = %v", prompt["itemCount"])
	}

	// Send the batch: it becomes immutable and a fresh draft appears.
	sent := e.do(t, "POST", "/api/batches/"+draftID+"/send", nil)
	after := asMap(sent["thread"])
	batches = asList(after["batches"])
	if len(batches) != 2 {
		t.Fatalf("batches after send = %d", len(batches))
	}
	if asMap(batches[0])["status"].(string) != "sent" {
		t.Fatalf("first batch not sent: %v", batches[0])
	}
	if after["draftCount"].(float64) != 1 {
		t.Fatalf("draftCount = %v", after["draftCount"])
	}

	// Editing a sent item body must fail, status change must work.
	rec := e.raw("PATCH", "/api/items/"+id1, map[string]interface{}{"body": "改不了"})
	if rec.Code != http.StatusConflict {
		t.Fatalf("editing sent item -> %d", rec.Code)
	}
	e.do(t, "PATCH", "/api/items/"+id1, map[string]interface{}{"progress": "done"})
	e.do(t, "POST", "/api/items/status", map[string]interface{}{"batchId": draftID, "all": true, "progress": "done"})

	// Pull an item out of the sent batch.
	pulled := e.do(t, "POST", "/api/items/"+id2+"/pull", map[string]interface{}{"reason": "bugfix"})
	newItem := asMap(pulled["item"])
	if newItem["pullReason"].(string) != "bugfix" {
		t.Fatalf("pull reason lost: %v", newItem)
	}

	// Undo the pull.
	undone := e.do(t, "POST", "/api/threads/"+threadID+"/undo", nil)
	detail = asMap(undone["thread"])
	if len(asList(detail["inbox"])) != 0 {
		t.Fatalf("undo did not remove the pulled item: %v", detail["inbox"])
	}

	// Export twice: the second time nothing is written.
	outDir := filepath.Join(e.dir, "out")
	res := e.do(t, "POST", "/api/threads/"+threadID+"/export", map[string]interface{}{"dir": outDir})
	files := asList(res["files"])
	if len(files) != 1 || !asMap(files[0])["written"].(bool) {
		t.Fatalf("export result: %v", res)
	}
	content, err := os.ReadFile(filepath.Join(outDir, "Prompt.md"))
	if err != nil {
		t.Fatalf("read exported: %v", err)
	}
	if !strings.Contains(string(content), "[x] 第一条需求") {
		t.Fatalf("export lost status:\n%s", content)
	}

	// Re-import the exported file: same thread, nothing duplicated.
	imp := e.do(t, "POST", "/api/import", map[string]interface{}{
		"text": string(content), "asType": "thread", "workspaceId": wsID,
	})
	result := asMap(imp["result"])
	if result["createdThreads"].(float64) != 0 {
		t.Fatalf("re-import created a thread: %v", result)
	}
	if result["createdBatches"].(float64) != 0 || result["appendedItems"].(float64) != 0 {
		t.Fatalf("re-import duplicated content: %v", result)
	}
	if result["threadId"].(string) != threadID {
		t.Fatalf("re-import targeted another thread: %v", result)
	}

	// Second export must not rewrite a file whose content is unchanged.
	res = e.do(t, "POST", "/api/threads/"+threadID+"/export", map[string]interface{}{"dir": outDir})
	if asMap(asList(res["files"])[0])["written"].(bool) {
		t.Fatal("identical export was rewritten")
	}
}

func TestImportSamplesAndRoundTrip(t *testing.T) {
	e := newTestEnv(t, "")
	state := e.do(t, "GET", "/api/state", nil)
	wsID := asMap(asList(state["workspaces"])[0])["id"].(string)

	cases := map[string]int{
		"example1.md": 2, "example2.md": 1, "example3.md": 8, "example4.md": 1, "example5.md": 1,
	}
	for name, wantBatches := range cases {
		raw, err := os.ReadFile(filepath.Join("..", "..", "internal", "mdproto", "testdata", name))
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		res := e.do(t, "POST", "/api/import", map[string]interface{}{
			"text": string(raw), "asType": "thread", "workspaceId": wsID, "fileName": name,
		})
		result := asMap(res["result"])
		threadID := result["threadId"].(string)
		detail := asMap(res["thread"])
		batches := asList(detail["batches"])
		if len(batches) != wantBatches {
			t.Fatalf("%s: batches = %d, want %d", name, len(batches), wantBatches)
		}

		// Export and import again: must be idempotent.
		outDir := filepath.Join(e.dir, "out-"+strings.TrimSuffix(name, ".md"))
		e.do(t, "POST", "/api/threads/"+threadID+"/export", map[string]interface{}{"dir": outDir})
		content, err := os.ReadFile(filepath.Join(outDir, "Prompt.md"))
		if err != nil {
			t.Fatalf("%s: export: %v", name, err)
		}
		again := e.do(t, "POST", "/api/import", map[string]interface{}{
			"text": string(content), "asType": "thread", "workspaceId": wsID,
		})
		r2 := asMap(again["result"])
		if r2["createdBatches"].(float64) != 0 || r2["appendedItems"].(float64) != 0 || r2["updatedItems"].(float64) != 0 {
			t.Fatalf("%s: re-import changed data: %v", name, r2)
		}
	}
}

func TestTokenAndOriginProtection(t *testing.T) {
	e := newTestEnv(t, "secret-token")

	req := httptest.NewRequest("GET", "/api/state", nil)
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("missing token -> %d", rec.Code)
	}

	req = httptest.NewRequest("GET", "/api/state", nil)
	req.Header.Set("X-PF-Token", "secret-token")
	rec = httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("valid token -> %d: %s", rec.Code, rec.Body.String())
	}

	// The page itself stays reachable so the token can be picked up.
	req = httptest.NewRequest("GET", "/", nil)
	rec = httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("page -> %d", rec.Code)
	}

	// A cross-site write is refused.
	req = httptest.NewRequest("POST", "/api/workspaces", strings.NewReader(`{"name":"x"}`))
	req.Header.Set("X-PF-Token", "secret-token")
	req.Header.Set("Origin", "http://evil.example")
	rec = httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("cross-site write -> %d", rec.Code)
	}

	// Same origin write is fine.
	req = httptest.NewRequest("POST", "/api/workspaces", strings.NewReader(`{"name":"x"}`))
	req.Header.Set("X-PF-Token", "secret-token")
	req.Header.Set("Origin", "http://"+req.Host)
	rec = httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("same origin write -> %d: %s", rec.Code, rec.Body.String())
	}
}

func TestBatchImportAndTrash(t *testing.T) {
	e := newTestEnv(t, "")
	state := e.do(t, "GET", "/api/state", nil)
	wsID := asMap(asList(state["workspaces"])[0])["id"].(string)
	created := e.do(t, "POST", "/api/threads", map[string]interface{}{"workspaceId": wsID, "title": "Target"})
	threadID := asMap(asMap(created["thread"])["thread"])["id"].(string)

	batchDoc := "<!-- promptforge v1 type=batch id=b_doc1 title=batch_doc status=sent -->\n1. 甲\n2. [x] 乙\n"
	res := e.do(t, "POST", "/api/import", map[string]interface{}{
		"text": batchDoc, "asType": "batch", "targetThreadId": threadID, "batchStatus": "sent",
	})
	result := asMap(res["result"])
	if result["createdBatches"].(float64) != 1 {
		t.Fatalf("batch import: %v", result)
	}
	detail := asMap(res["thread"])
	var imported map[string]interface{}
	for _, b := range asList(detail["batches"]) {
		if asMap(b)["id"].(string) == "b_doc1" {
			imported = asMap(b)
		}
	}
	if imported == nil {
		t.Fatal("imported batch missing")
	}
	items := asList(imported["items"])
	if len(items) != 2 {
		t.Fatalf("items = %d", len(items))
	}
	if asMap(items[0])["progress"].(string) != "pending" {
		t.Fatalf("unmarked item should be pending: %v", items[0])
	}
	if asMap(items[1])["progress"].(string) != "done" {
		t.Fatalf("marked item should be done: %v", items[1])
	}

	// The batch id exists: a second import merges instead of duplicating.
	res = e.do(t, "POST", "/api/import", map[string]interface{}{
		"text": batchDoc, "asType": "batch", "targetThreadId": threadID, "batchStatus": "sent",
	})
	if asMap(res["result"])["createdBatches"].(float64) != 0 {
		t.Fatalf("duplicate batch created: %v", res["result"])
	}

	// Trash and restore.
	e.do(t, "DELETE", "/api/threads/"+threadID, nil)
	trash := e.do(t, "GET", "/api/trash", nil)
	if len(asList(trash["items"])) != 1 {
		t.Fatalf("trash = %v", trash["items"])
	}
	e.do(t, "POST", "/api/trash/"+threadID+"/restore", nil)
	trash = e.do(t, "GET", "/api/trash", nil)
	if len(asList(trash["items"])) != 0 {
		t.Fatalf("trash after restore = %v", trash["items"])
	}
}

func TestBackupAndRestore(t *testing.T) {
	e := newTestEnv(t, "")
	state := e.do(t, "GET", "/api/state", nil)
	wsID := asMap(asList(state["workspaces"])[0])["id"].(string)
	e.do(t, "POST", "/api/threads", map[string]interface{}{"workspaceId": wsID, "title": "Before"})

	created := e.do(t, "POST", "/api/backups", nil)
	backups := asList(created["backups"])
	if len(backups) != 1 {
		t.Fatalf("backups = %d", len(backups))
	}
	name := asMap(backups[0])["name"].(string)

	e.do(t, "POST", "/api/threads", map[string]interface{}{"workspaceId": wsID, "title": "After"})
	state = e.do(t, "GET", "/api/state", nil)
	if n := len(asList(asMap(asList(state["workspaces"])[0])["threads"])); n != 2 {
		t.Fatalf("threads before restore = %d", n)
	}

	e.do(t, "POST", "/api/restore", map[string]interface{}{"name": name})
	state = e.do(t, "GET", "/api/state", nil)
	if n := len(asList(asMap(asList(state["workspaces"])[0])["threads"])); n != 1 {
		t.Fatalf("threads after restore = %d", n)
	}
}

func TestDraftLimit(t *testing.T) {
	e := newTestEnv(t, "")
	state := e.do(t, "GET", "/api/state", nil)
	wsID := asMap(asList(state["workspaces"])[0])["id"].(string)
	settings := asMap(state["settings"])
	settings["draftLimit"] = 2
	e.do(t, "PUT", "/api/settings", settings)

	created := e.do(t, "POST", "/api/threads", map[string]interface{}{"workspaceId": wsID, "title": "Limits"})
	threadID := asMap(asMap(created["thread"])["thread"])["id"].(string)
	e.do(t, "POST", "/api/threads/"+threadID+"/batches", map[string]interface{}{"title": "second"})
	rec := e.raw("POST", "/api/threads/"+threadID+"/batches", map[string]interface{}{"title": "third"})
	if rec.Code != http.StatusConflict {
		t.Fatalf("third draft -> %d, want 409", rec.Code)
	}
}

func TestOptimizePromptAndDiff(t *testing.T) {
	e := newTestEnv(t, "")
	state := e.do(t, "GET", "/api/state", nil)
	wsID := asMap(asList(state["workspaces"])[0])["id"].(string)
	created := e.do(t, "POST", "/api/threads", map[string]interface{}{"workspaceId": wsID, "title": "Opt"})
	thread := asMap(created["thread"])
	threadID := asMap(thread["thread"])["id"].(string)
	draftID := asMap(asList(thread["batches"])[0])["id"].(string)
	e.do(t, "POST", "/api/threads/"+threadID+"/items", map[string]interface{}{
		"bodies": []string{"第一条", "第二条"}, "batchId": draftID,
	})

	opt := e.do(t, "POST", "/api/batches/"+draftID+"/optimize", map[string]interface{}{
		"modes": []string{"concise", "dedupe"},
	})
	text := opt["text"].(string)
	if !strings.Contains(text, "## 优化后需求") || !strings.Contains(text, "第一条") {
		t.Fatalf("optimize prompt missing content:\n%s", text)
	}

	answer := "## 优化后需求\n\n1. 第一条（精简）\n2. 第二条（精简）\n"
	diff := e.do(t, "POST", "/api/batches/"+draftID+"/optimize/diff", map[string]interface{}{"text": answer})
	entries := asList(diff["entries"])
	if len(entries) != 2 {
		t.Fatalf("entries = %d", len(entries))
	}
	if !strings.Contains(asMap(entries[0])["after"].(string), "精简") {
		t.Fatalf("diff content: %v", entries[0])
	}

	itemID := asMap(entries[0])["itemId"].(string)
	if itemID == "" {
		t.Fatal("itemId not mapped")
	}
	e.do(t, "PATCH", "/api/items/"+itemID, map[string]interface{}{"body": "第一条（精简）"})
	prompt := e.do(t, "GET", "/api/batches/"+draftID+"/prompt", nil)
	if !strings.Contains(prompt["text"].(string), "第一条（精简）") {
		t.Fatalf("apply failed: %v", prompt["text"])
	}
}

func TestOptimizeFreeformText(t *testing.T) {
	e := newTestEnv(t, "")

	res := e.do(t, "POST", "/api/optimize/text", map[string]interface{}{
		"text":  "把登录页改成暗色主题，保留记住我",
		"modes": []string{"professional", "concise"},
	})
	text := res["text"].(string)
	for _, want := range []string{"<提示词草稿>", "把登录页改成暗色主题", "专业化", "精简化", "只输出优化后的提示词正文"} {
		if !strings.Contains(text, want) {
			t.Fatalf("freeform optimize prompt missing %q:\n%s", want, text)
		}
	}

	if rec := e.raw("POST", "/api/optimize/text", map[string]interface{}{"text": "  ", "modes": []string{"professional"}}); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty text -> %d, want 400", rec.Code)
	}
	if rec := e.raw("POST", "/api/optimize/text", map[string]interface{}{"text": "x", "modes": []string{}}); rec.Code != http.StatusBadRequest {
		t.Fatalf("no modes -> %d, want 400", rec.Code)
	}
}

func TestSearchAndSettingsPersist(t *testing.T) {
	e := newTestEnv(t, "")
	state := e.do(t, "GET", "/api/state", nil)
	wsID := asMap(asList(state["workspaces"])[0])["id"].(string)
	created := e.do(t, "POST", "/api/threads", map[string]interface{}{"workspaceId": wsID, "title": "Search"})
	threadID := asMap(asMap(created["thread"])["thread"])["id"].(string)
	e.do(t, "POST", "/api/threads/"+threadID+"/items", map[string]interface{}{
		"bodies": []string{"深色模式支持", "导出 Markdown"},
	})
	found := e.do(t, "GET", "/api/search?q=深色", nil)
	hits := asList(found["items"])
	if len(hits) != 1 {
		t.Fatalf("search = %v", found["items"])
	}
	hit := asMap(hits[0])
	if hit["threadTitle"].(string) != "Search" || hit["workspaceName"].(string) == "" {
		t.Fatalf("search hit lost context: %v", hit)
	}
	if status, ok := hit["batchStatus"].(string); ok && status != "" {
		t.Fatalf("inbox hit should not have a batch status: %v", hit)
	}

	// A hit inside a sent (history) batch must carry the batch title & status so
	// the UI can open the history view and expand that batch.
	detail := e.do(t, "GET", "/api/threads/"+threadID, nil)
	draftID := asMap(asList(detail["batches"])[0])["id"].(string)
	e.do(t, "POST", "/api/threads/"+threadID+"/items", map[string]interface{}{
		"bodies": []string{"深色批次条目"}, "batchId": draftID,
	})
	e.do(t, "POST", "/api/batches/"+draftID+"/send", nil)
	found = e.do(t, "GET", "/api/search?q=深色", nil)
	hits = asList(found["items"])
	if len(hits) != 2 {
		t.Fatalf("search after send = %v", hits)
	}
	var sentHit map[string]interface{}
	for _, raw := range hits {
		if status, _ := asMap(raw)["batchStatus"].(string); status == "sent" {
			sentHit = asMap(raw)
		}
	}
	if sentHit == nil || sentHit["batchTitle"].(string) == "" || sentHit["batchId"].(string) != draftID {
		t.Fatalf("sent batch hit lost context: %v", hits)
	}

	settings := asMap(state["settings"])
	settings["themeMode"] = "dark"
	settings["radius"] = 12
	settings["themeColor"] = "#3355ff"
	e.do(t, "PUT", "/api/settings", settings)
	again := e.do(t, "GET", "/api/settings", nil)
	if again["themeMode"].(string) != "dark" || again["radius"].(float64) != 12 {
		t.Fatalf("settings not saved: %v", again)
	}

}

func TestRemotePasswordLoginAndSession(t *testing.T) {
	e := newTestEnvWithPassword(t, "bootstrap-token", "correct horse")

	rec := e.raw("GET", "/api/state", nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthorized state -> %d", rec.Code)
	}

	rec = e.raw("POST", "/api/auth/login", map[string]interface{}{"password": "wrong"})
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong password -> %d", rec.Code)
	}

	rec = e.raw("POST", "/api/auth/login", map[string]interface{}{"password": "correct horse"})
	if rec.Code != http.StatusOK {
		t.Fatalf("correct password -> %d: %s", rec.Code, rec.Body.String())
	}
	cookies := rec.Result().Cookies()
	var session *http.Cookie
	for _, c := range cookies {
		if c.Name == "pf_session" {
			session = c
		}
	}
	if session == nil || session.Value == "" {
		t.Fatal("login did not create a session cookie")
	}
	if !session.HttpOnly || session.SameSite != http.SameSiteStrictMode {
		t.Fatalf("session cookie flags: %+v", session)
	}

	req := httptest.NewRequest("GET", "/api/state", nil)
	req.AddCookie(session)
	rec = httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("cookie state -> %d: %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest("POST", "/api/auth/logout", nil)
	req.AddCookie(session)
	rec = httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("logout -> %d", rec.Code)
	}

	req = httptest.NewRequest("GET", "/api/state", nil)
	req.AddCookie(session)
	rec = httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("session after logout -> %d", rec.Code)
	}
}

func TestDefaultThemeIsBlue(t *testing.T) {
	if got := store.DefaultSettings().ThemeColor; got != "#1783ff" {
		t.Fatalf("default theme color = %q", got)
	}
	e := newTestEnv(t, "")
	settings, err := e.st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if settings.ThemeColor != "#1783ff" {
		t.Fatalf("stored default theme color = %q", settings.ThemeColor)
	}
	settings.ThemeColor = ""
	if _, err := e.st.SaveSettings(settings); err != nil {
		t.Fatal(err)
	}
	settings, err = e.st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if settings.ThemeColor != "#1783ff" {
		t.Fatalf("legacy unset theme color = %q, want blue default", settings.ThemeColor)
	}
	settings.ThemeColor = "#2563eb"
	if _, err := e.st.SaveSettings(settings); err != nil {
		t.Fatal(err)
	}
	settings, err = e.st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if settings.ThemeColor != "#1783ff" {
		t.Fatalf("legacy #2563eb theme color = %q, want upgraded blue default", settings.ThemeColor)
	}
}

func TestBgGradientSettings(t *testing.T) {
	e := newTestEnv(t, "")
	settings, err := e.st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if settings.BgGradient != 40 || settings.BgGradientSpread != 60 || settings.BgGradientPosition != "top-left" {
		t.Fatalf("default bg gradient = %d/%d/%s, want 40/60/top-left", settings.BgGradient, settings.BgGradientSpread, settings.BgGradientPosition)
	}
	if settings.BgSecondaryColor != "#ffffff" || settings.ShadowScale != 100 {
		t.Fatalf("default secondary/shadow = %s/%d, want #ffffff/100", settings.BgSecondaryColor, settings.ShadowScale)
	}
	settings.BgGradient = 85
	settings.BgGradientSpread = 15
	settings.BgGradientPosition = "bottom-right"
	if _, err := e.st.SaveSettings(settings); err != nil {
		t.Fatal(err)
	}
	got, err := e.st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if got.BgGradient != 85 || got.BgGradientSpread != 15 || got.BgGradientPosition != "bottom-right" {
		t.Fatalf("saved bg gradient = %d/%d/%s, want 85/15/bottom-right", got.BgGradient, got.BgGradientSpread, got.BgGradientPosition)
	}
	got.BgGradient = 150
	got.BgGradientSpread = -5
	got.BgGradientPosition = "nowhere"
	saved, err := e.st.SaveSettings(got)
	if err != nil {
		t.Fatal(err)
	}
	if saved.BgGradient != 100 || saved.BgGradientSpread != 0 || saved.BgGradientPosition != "top-left" {
		t.Fatalf("clamped bg gradient = %d/%d/%s, want 100/0/top-left", saved.BgGradient, saved.BgGradientSpread, saved.BgGradientPosition)
	}
	got.BgSecondaryColor = "#FDE68A"
	got.ShadowScale = 160
	saved, err = e.st.SaveSettings(got)
	if err != nil {
		t.Fatal(err)
	}
	if saved.BgSecondaryColor != "#fde68a" || saved.ShadowScale != 160 {
		t.Fatalf("saved secondary/shadow = %s/%d, want #fde68a/160", saved.BgSecondaryColor, saved.ShadowScale)
	}
	// 辅色禁止与主题色相同（含短 hex 等价形式），重合时回退到安全辅色。
	got.BgSecondaryColor = "#FFF"
	got.ThemeColor = "#ffffff"
	saved, err = e.st.SaveSettings(got)
	if err != nil {
		t.Fatal(err)
	}
	if strings.EqualFold(saved.BgSecondaryColor, saved.ThemeColor) || saved.BgSecondaryColor == "#fff" {
		t.Fatalf("secondary color must differ from themeColor, got %s vs %s", saved.BgSecondaryColor, saved.ThemeColor)
	}
	got.BgSecondaryColor = "not-a-color"
	if _, err := e.st.SaveSettings(got); err == nil {
		t.Fatal("invalid bgSecondaryColor should be rejected")
	}
	got.BgSecondaryColor = "#ffffff"
	got.ShadowScale = 260
	saved, err = e.st.SaveSettings(got)
	if err != nil {
		t.Fatal(err)
	}
	if saved.ShadowScale != 200 {
		t.Fatalf("shadowScale upper clamp = %d, want 200", saved.ShadowScale)
	}
	got.ShadowScale = -20
	saved, err = e.st.SaveSettings(got)
	if err != nil {
		t.Fatal(err)
	}
	if saved.ShadowScale != 0 {
		t.Fatalf("shadowScale lower clamp = %d, want 0", saved.ShadowScale)
	}
}

func TestInvalidSettingsRejected(t *testing.T) {
	e := newTestEnv(t, "")
	rec := e.raw("PUT", "/api/settings", map[string]interface{}{"themeMode": "purple", "radius": 8, "draftLimit": 3})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid theme -> %d", rec.Code)
	}
}

func TestSettingsColorScheme(t *testing.T) {
	e := newTestEnv(t, "")
	for _, scheme := range []string{"one-dark", "aurora"} {
		state := e.do(t, "GET", "/api/state", nil)
		settings := asMap(state["settings"])
		settings["colorScheme"] = scheme
		e.do(t, "PUT", "/api/settings", settings)
		again := e.do(t, "GET", "/api/settings", nil)
		if again["colorScheme"].(string) != scheme {
			t.Fatalf("colorScheme %q not saved: %v", scheme, again)
		}
	}
	rec := e.raw("PUT", "/api/settings", map[string]interface{}{"colorScheme": "solarized"})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid colorScheme -> %d", rec.Code)
	}
}

func TestSettingsPaneOrderAndThreadAddButton(t *testing.T) {
	e := newTestEnv(t, "")
	state := e.do(t, "GET", "/api/state", nil)
	settings := asMap(state["settings"])
	if settings["paneOrder"].(string) != "batch-left" || settings["showThreadAddButton"].(bool) != true {
		t.Fatalf("new settings defaults: %v", settings)
	}
	settings["paneOrder"] = "inbox-left"
	settings["showThreadAddButton"] = false
	e.do(t, "PUT", "/api/settings", settings)
	again := e.do(t, "GET", "/api/settings", nil)
	if again["paneOrder"].(string) != "inbox-left" {
		t.Fatalf("paneOrder not saved: %v", again)
	}
	if again["showThreadAddButton"].(bool) {
		t.Fatalf("showThreadAddButton not saved: %v", again)
	}
	// 未知的左右顺序回落默认值，不报错。
	settings["paneOrder"] = "left-left"
	e.do(t, "PUT", "/api/settings", settings)
	again = e.do(t, "GET", "/api/settings", nil)
	if again["paneOrder"].(string) != "batch-left" {
		t.Fatalf("invalid paneOrder not reset: %v", again)
	}
}

func TestPromptPreviewErrors(t *testing.T) {
	e := newTestEnv(t, "")
	bad := e.do(t, "POST", "/api/import/preview", map[string]interface{}{
		"text": "<!-- promptforge v9 type=thread title=x -->\n1. 甲\n",
	})
	if bad["ok"].(bool) {
		t.Fatal("v9 header accepted")
	}
	if !strings.Contains(bad["error"].(string), "v9") {
		t.Fatalf("error message: %v", bad["error"])
	}

	good := e.do(t, "POST", "/api/import/preview", map[string]interface{}{
		"text": "1. 甲\n2. 乙\n", "asType": "thread",
	})
	if !good["ok"].(bool) || good["type"].(string) != "thread" {
		t.Fatalf("preview: %v", good)
	}
	if len(asList(good["threads"])) != 1 {
		t.Fatalf("preview threads: %v", good["threads"])
	}
}
