package api

import (
	"net/http"

	"promptforge/internal/optimize"
	"promptforge/internal/store"
)

func (s *Server) buildRoutes() []route {
	s.add("POST", "/api/auth/login", s.handleLogin)
	s.add("POST", "/api/auth/logout", s.handleLogout)
	s.add("GET", "/api/state", s.handleState)
	s.add("GET", "/api/settings", s.handleGetSettings)
	s.add("PUT", "/api/settings", s.handlePutSettings)
	s.add("POST", "/api/workspaces", s.handleCreateWorkspace)
	s.add("PATCH", "/api/workspaces/:id", s.handleRenameWorkspace)
	s.add("DELETE", "/api/workspaces/:id", s.handleDeleteWorkspace)
	s.add("POST", "/api/workspaces/:id/export", s.handleExportWorkspace)
	s.add("POST", "/api/threads", s.handleCreateThread)
	s.add("GET", "/api/threads/:id", s.handleGetThread)
	s.add("PATCH", "/api/threads/:id", s.handlePatchThread)
	s.add("DELETE", "/api/threads/:id", s.handleDeleteThread)
	s.add("POST", "/api/threads/:id/items", s.handleCreateItems)
	s.add("PUT", "/api/threads/:id/layout", s.handleLayout)
	s.add("POST", "/api/threads/:id/undo", s.handleUndo)
	s.add("POST", "/api/threads/:id/batches", s.handleCreateBatch)
	s.add("POST", "/api/threads/:id/export", s.handleExportThread)
	s.add("POST", "/api/threads/:id/export-split", s.handleExportThreadSplit)
	s.add("PATCH", "/api/items/:id", s.handlePatchItem)
	s.add("DELETE", "/api/items/:id", s.handleDeleteItem)
	s.add("POST", "/api/items/:id/pull", s.handlePullItem)
	s.add("POST", "/api/items/status", s.handleBulkStatus)
	s.add("PATCH", "/api/batches/:id", s.handlePatchBatch)
	s.add("DELETE", "/api/batches/:id", s.handleDeleteBatch)
	s.add("POST", "/api/batches/:id/send", s.handleSendBatch)
	s.add("GET", "/api/batches/:id/prompt", s.handlePrompt)
	s.add("POST", "/api/batches/:id/sections", s.handleCreateSection)
	s.add("POST", "/api/batches/:id/optimize", s.handleOptimizeBatch)
	s.add("POST", "/api/batches/:id/optimize/diff", s.handleOptimizeDiff)
	s.add("POST", "/api/batches/:id/export", s.handleExportBatch)
	s.add("PATCH", "/api/sections/:id", s.handleRenameSection)
	s.add("DELETE", "/api/sections/:id", s.handleDeleteSection)
	s.add("POST", "/api/optimize/text", s.handleOptimizeText)
	s.add("POST", "/api/optimize", s.handleOptimizeSelection)
	s.add("GET", "/api/trash", s.handleTrash)
	s.add("POST", "/api/trash/:id/restore", s.handleRestoreTrash)
	s.add("DELETE", "/api/trash/:id", s.handlePurgeTrash)
	s.add("GET", "/api/backups", s.handleListBackups)
	s.add("POST", "/api/backups", s.handleCreateBackup)
	s.add("DELETE", "/api/backups/:name", s.handleDeleteBackup)
	s.add("GET", "/api/backups/:name/download", s.handleDownloadBackup)
	s.add("POST", "/api/restore", s.handleRestore)
	s.add("GET", "/api/search", s.handleSearch)
	s.add("POST", "/api/import/preview", s.handlePreview)
	s.add("POST", "/api/import", s.handleImport)
	return s.routes
}

type stateResponse struct {
	Workspaces       []store.WorkspaceSummary `json:"workspaces"`
	Settings         store.Settings           `json:"settings"`
	Version          string                   `json:"version"`
	DataDir          string                   `json:"dataDir"`
	DefaultExportDir string                   `json:"defaultExportDir"`
	TrashCount       int                      `json:"trashCount"`
	Modes            []modeInfo               `json:"modes"`
	PasswordAuth     bool                     `json:"passwordAuth"`
}

type modeInfo struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Hint  string `json:"hint"`
}

func (s *Server) stateData() (*stateResponse, error) {
	ws, err := s.st.ListState()
	if err != nil {
		return nil, err
	}
	settings, err := s.st.GetSettings()
	if err != nil {
		return nil, err
	}
	trash, err := s.st.ListTrash()
	if err != nil {
		return nil, err
	}
	modes := make([]modeInfo, 0, len(optimize.Modes))
	for _, m := range optimize.Modes {
		modes = append(modes, modeInfo{ID: m.ID, Label: m.Label, Hint: m.Hint})
	}
	return &stateResponse{
		Workspaces:       ws,
		Settings:         settings,
		Version:          s.version,
		DataDir:          s.dataDir,
		DefaultExportDir: s.defaultDir,
		TrashCount:       len(trash),
		Modes:            modes,
		PasswordAuth:     s.password != "",
	}, nil
}

func (s *Server) handleState(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	data, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, data)
	return nil
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	st, err := s.st.GetSettings()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, st)
	return nil
}

func (s *Server) handlePutSettings(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in store.Settings
	if err := decode(r, &in); err != nil {
		return err
	}
	saved, err := s.st.SaveSettings(in)
	if err != nil {
		return err
	}
	data, err := s.stateData()
	if err != nil {
		return err
	}
	data.Settings = saved
	writeJSON(w, http.StatusOK, data)
	return nil
}

// ---------------- workspaces ----------------

type nameRequest struct {
	Name string `json:"name"`
}

func (s *Server) handleCreateWorkspace(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in nameRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.st.CreateWorkspace(in.Name); err != nil {
		return err
	}
	data, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, data)
	return nil
}

func (s *Server) handleRenameWorkspace(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in nameRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.st.RenameWorkspace(p["id"], in.Name); err != nil {
		return err
	}
	data, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, data)
	return nil
}

func (s *Server) handleDeleteWorkspace(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	if err := s.st.DeleteWorkspace(p["id"]); err != nil {
		return err
	}
	data, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, data)
	return nil
}

// ---------------- threads ----------------

type createThreadRequest struct {
	WorkspaceID string `json:"workspaceId"`
	Title       string `json:"title"`
}

type threadResponse struct {
	Thread *store.ThreadDetail `json:"thread"`
	Sync   *syncInfo           `json:"sync,omitempty"`
}

func (s *Server) handleCreateThread(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in createThreadRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	t, err := s.st.CreateThread(in.WorkspaceID, in.Title)
	if err != nil {
		return err
	}
	d, err := s.st.LoadThread(t.ID)
	if err != nil {
		return err
	}
	state, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"thread": d, "state": state})
	return nil
}

func (s *Server) handleGetThread(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	d, err := s.st.LoadThread(p["id"])
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, d)
	return nil
}

type threadPatchRequest struct {
	Title      *string `json:"title"`
	Note       *string `json:"note"`
	Archived   *bool   `json:"archived"`
	ExportDir  *string `json:"exportDir"`
	ExportFile *string `json:"exportFile"`
	AutoExport *bool   `json:"autoExport"`
}

func (s *Server) handlePatchThread(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in threadPatchRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.st.UpdateThread(p["id"], store.ThreadPatch{
		Title: in.Title, Note: in.Note, Archived: in.Archived,
		ExportDir: in.ExportDir, ExportFile: in.ExportFile, AutoExport: in.AutoExport,
	}); err != nil {
		return err
	}
	sync := s.syncThread(p["id"])
	state, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"state": state, "sync": sync})
	return nil
}

func (s *Server) handleDeleteThread(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	if err := s.st.DeleteThread(p["id"]); err != nil {
		return err
	}
	s.st.ClearUndo(p["id"])
	state, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"state": state})
	return nil
}

// ---------------- items ----------------

type createItemsRequest struct {
	Bodies    []string `json:"bodies"`
	BatchID   string   `json:"batchId"`
	SectionID string   `json:"sectionId"`
}

func (s *Server) handleCreateItems(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in createItemsRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	var place *store.Placement
	if in.BatchID != "" {
		place = &store.Placement{BatchID: in.BatchID, SectionID: in.SectionID}
	}
	if _, err := s.st.CreateItems(p["id"], in.Bodies, place); err != nil {
		return err
	}
	d, err := s.st.LoadThread(p["id"])
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(p["id"])})
	return nil
}

func (s *Server) handleLayout(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in store.Layout
	if err := decode(r, &in); err != nil {
		return err
	}
	if err := s.st.ApplyLayout(p["id"], in); err != nil {
		return err
	}
	d, err := s.st.LoadThread(p["id"])
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(p["id"])})
	return nil
}

func (s *Server) handleUndo(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	d, ok, err := s.st.Undo(p["id"])
	if err != nil {
		return err
	}
	if !ok {
		return store.ErrConflict
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"thread": d, "undone": true, "sync": s.syncThread(p["id"])})
	return nil
}

type itemPatchRequest struct {
	Body     *string `json:"body"`
	Progress *string `json:"progress"`
}

func (s *Server) handlePatchItem(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in itemPatchRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	it, err := s.st.UpdateItem(p["id"], in.Body, in.Progress)
	if err != nil {
		return err
	}
	d, err := s.st.LoadThread(it.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(it.ThreadID)})
	return nil
}

func (s *Server) handleDeleteItem(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	it, err := s.st.GetItem(p["id"])
	if err != nil {
		return err
	}
	if err := s.st.DeleteItem(p["id"]); err != nil {
		return err
	}
	d, err := s.st.LoadThread(it.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(it.ThreadID)})
	return nil
}

type pullRequest struct {
	Reason string `json:"reason"`
}

func (s *Server) handlePullItem(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in pullRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	created, err := s.st.PullItem(p["id"], in.Reason)
	if err != nil {
		return err
	}
	d, err := s.st.LoadThread(created.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"thread": d, "item": created, "sync": s.syncThread(created.ThreadID)})
	return nil
}

type bulkStatusRequest struct {
	IDs      []string `json:"ids"`
	Progress string   `json:"progress"`
	BatchID  string   `json:"batchId"`
	All      bool     `json:"all"`
}

func (s *Server) handleBulkStatus(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in bulkStatusRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	threadID := ""
	ids := in.IDs
	if in.All && in.BatchID != "" {
		d, err := s.batchThread(in.BatchID)
		if err != nil {
			return err
		}
		threadID = d.ID
		detail, err := s.st.LoadThread(d.ID)
		if err != nil {
			return err
		}
		ids = nil
		for _, bd := range detail.Batches {
			if bd.ID != in.BatchID {
				continue
			}
			for _, it := range bd.Items {
				ids = append(ids, it.ID)
			}
			for _, sec := range bd.Sections {
				for _, it := range sec.Items {
					ids = append(ids, it.ID)
				}
			}
		}
	} else if len(ids) > 0 {
		it, err := s.st.GetItem(ids[0])
		if err != nil {
			return err
		}
		threadID = it.ThreadID
	}
	if err := s.st.SetProgress(ids, in.Progress); err != nil {
		return err
	}
	d, err := s.st.LoadThread(threadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(threadID)})
	return nil
}

func (s *Server) batchThread(batchID string) (*store.Thread, error) {
	b, err := s.st.GetBatch(batchID)
	if err != nil {
		return nil, err
	}
	t, err := s.st.GetThread(b.ThreadID)
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// ---------------- batches and sections ----------------

type createBatchRequest struct {
	Title string `json:"title"`
}

func (s *Server) handleCreateBatch(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in createBatchRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.st.CreateBatch(p["id"], in.Title); err != nil {
		return err
	}
	d, err := s.st.LoadThread(p["id"])
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(p["id"])})
	return nil
}

type batchPatchRequest struct {
	Title *string `json:"title"`
	Intro *string `json:"intro"`
}

func (s *Server) handlePatchBatch(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in batchPatchRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	b, err := s.st.UpdateBatch(p["id"], in.Title, in.Intro)
	if err != nil {
		return err
	}
	d, err := s.st.LoadThread(b.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(b.ThreadID)})
	return nil
}

func (s *Server) handleDeleteBatch(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	b, err := s.st.GetBatch(p["id"])
	if err != nil {
		return err
	}
	if err := s.st.DeleteBatch(p["id"]); err != nil {
		return err
	}
	d, err := s.st.LoadThread(b.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(b.ThreadID)})
	return nil
}

func (s *Server) handleSendBatch(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	b, created, err := s.st.SendBatch(p["id"])
	if err != nil {
		return err
	}
	d, err := s.st.LoadThread(b.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"thread": d, "batch": b, "createdDraft": created, "sync": s.syncThread(b.ThreadID),
	})
	return nil
}

type promptResponse struct {
	Text      string `json:"text"`
	ItemCount int    `json:"itemCount"`
	CharCount int    `json:"charCount"`
	Long      bool   `json:"long"`
}

func (s *Server) handlePrompt(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	bd, err := s.loadBatch(p["id"])
	if err != nil {
		return err
	}
	text := promptText(bd)
	writeJSON(w, http.StatusOK, promptResponse{
		Text: text, ItemCount: batchItemCount(bd), CharCount: runeCount(text), Long: runeCount(text) > 12000,
	})
	return nil
}

type sectionRequest struct {
	Title string `json:"title"`
}

func (s *Server) handleCreateSection(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in sectionRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.st.CreateSection(p["id"], in.Title); err != nil {
		return err
	}
	d, err := s.batchAndThread(p["id"])
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(d.Thread.ID)})
	return nil
}

func (s *Server) handleRenameSection(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in sectionRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if _, err := s.st.RenameSection(p["id"], in.Title); err != nil {
		return err
	}
	sec, err := s.st.GetSection(p["id"])
	if err != nil {
		return err
	}
	b, err := s.st.GetBatch(sec.BatchID)
	if err != nil {
		return err
	}
	d, err := s.st.LoadThread(b.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(b.ThreadID)})
	return nil
}

func (s *Server) handleDeleteSection(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	sec, err := s.st.GetSection(p["id"])
	if err != nil {
		return err
	}
	b, err := s.st.GetBatch(sec.BatchID)
	if err != nil {
		return err
	}
	if err := s.st.DeleteSection(p["id"]); err != nil {
		return err
	}
	d, err := s.st.LoadThread(b.ThreadID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, threadResponse{Thread: d, Sync: s.syncThread(b.ThreadID)})
	return nil
}

func (s *Server) batchAndThread(batchID string) (*store.ThreadDetail, error) {
	b, err := s.st.GetBatch(batchID)
	if err != nil {
		return nil, err
	}
	return s.st.LoadThread(b.ThreadID)
}

// ---------------- trash ----------------

func (s *Server) handleTrash(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	list, err := s.st.ListTrash()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"items": list})
	return nil
}

func (s *Server) handleRestoreTrash(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	if _, err := s.st.RestoreThread(p["id"]); err != nil {
		return err
	}
	data, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, data)
	return nil
}

func (s *Server) handlePurgeTrash(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	if err := s.st.PurgeThread(p["id"]); err != nil {
		return err
	}
	data, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, data)
	return nil
}

// ---------------- search ----------------

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	q := r.URL.Query().Get("q")
	if len([]rune(q)) < 1 {
		writeJSON(w, http.StatusOK, map[string]interface{}{"items": []store.Item{}})
		return nil
	}
	items, err := s.st.SearchItems(q, r.URL.Query().Get("threadId"), r.URL.Query().Get("workspaceId"))
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"items": items})
	return nil
}
