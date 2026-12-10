package api

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"promptforge/internal/mdproto"
	"promptforge/internal/store"
)

// ---------------- export ----------------

type exportRequest struct {
	Dir      string `json:"dir"`
	FileName string `json:"fileName"`
	Mode     string `json:"mode"`
}

func (s *Server) handleExportThread(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in exportRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	t, err := s.st.GetThread(p["id"])
	if err != nil {
		return err
	}
	if strings.TrimSpace(in.Dir) == "" {
		in.Dir = t.ExportDir
	}
	if strings.TrimSpace(in.Dir) == "" {
		in.Dir = s.defaultDir
	}
	res, err := s.exp.ExportThread(p["id"], in.Dir, in.FileName)
	if err != nil {
		return err
	}
	state, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"files": []interface{}{res}, "state": state})
	return nil
}

func (s *Server) handleExportBatch(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in exportRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if strings.TrimSpace(in.Dir) == "" {
		in.Dir = s.defaultDir
	}
	res, err := s.exp.ExportBatch(p["id"], in.Dir, in.FileName)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"files": []interface{}{res}})
	return nil
}

func (s *Server) handleExportThreadSplit(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in exportRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if strings.TrimSpace(in.Dir) == "" {
		in.Dir = s.defaultDir
	}
	files, err := s.exp.ExportThreadSplit(p["id"], in.Dir)
	if err != nil {
		return err
	}
	res := make([]interface{}, 0, len(files))
	for _, f := range files {
		res = append(res, f)
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"files": res})
	return nil
}

func (s *Server) handleExportWorkspace(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in exportRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if strings.TrimSpace(in.Dir) == "" {
		in.Dir = s.defaultDir
	}
	if in.Mode == "split" {
		files, err := s.exp.ExportWorkspaceSplit(p["id"], in.Dir)
		if err != nil {
			return err
		}
		res := make([]interface{}, 0, len(files))
		for _, f := range files {
			res = append(res, f)
		}
		writeJSON(w, http.StatusOK, map[string]interface{}{"files": res})
		return nil
	}
	res, err := s.exp.ExportWorkspaceMerged(p["id"], in.Dir, in.FileName)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"files": []interface{}{res}})
	return nil
}

// ---------------- import ----------------

type importRequest struct {
	Text           string `json:"text"`
	Path           string `json:"path"`
	FileName       string `json:"fileName"`
	AsType         string `json:"asType"`
	WorkspaceID    string `json:"workspaceId"`
	TargetThreadID string `json:"targetThreadId"`
	BatchStatus    string `json:"batchStatus"`
}

func (s *Server) readImportSource(in *importRequest) (string, string, error) {
	if strings.TrimSpace(in.Text) != "" {
		name := in.FileName
		if name == "" {
			name = "Pasted"
		}
		return in.Text, name, nil
	}
	path := strings.TrimSpace(in.Path)
	if path == "" {
		return "", "", fmt.Errorf("%w: 请粘贴内容或填写文件路径", store.ErrInvalid)
	}
	info, err := os.Stat(path)
	if err != nil {
		return "", "", fmt.Errorf("%w: 找不到文件 %s", store.ErrInvalid, path)
	}
	if info.IsDir() {
		return "", "", fmt.Errorf("%w: 路径是文件夹", store.ErrInvalid)
	}
	if info.Size() > 8<<20 {
		return "", "", fmt.Errorf("%w: 文件过大", store.ErrInvalid)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return "", "", err
	}
	name := filepath.Base(path)
	name = strings.TrimSuffix(name, filepath.Ext(name))
	return string(b), name, nil
}

// detectDocType follows the rules in section 5.1 of the protocol.
func detectDocType(text, entry string) string {
	if strings.HasPrefix(strings.TrimSpace(text), "<!-- promptforge") {
		// The header is authoritative; the parser reads the real type.
		return ""
	}
	normalized := strings.ReplaceAll(text, "\r\n", "\n")
	for _, line := range strings.Split(normalized, "\n") {
		if strings.TrimSpace(line) == "---" {
			return mdproto.TypeThread
		}
	}
	if entry == mdproto.TypeBatch {
		return mdproto.TypeBatch
	}
	return mdproto.TypeThread
}

type previewBatch struct {
	Title    string `json:"title"`
	Status   string `json:"status"`
	Sections int    `json:"sections"`
	Items    int    `json:"items"`
}

type previewThread struct {
	Title    string         `json:"title"`
	Batches  []previewBatch `json:"batches"`
	Items    int            `json:"items"`
	Sections int            `json:"sections"`
}

type previewResponse struct {
	OK       bool               `json:"ok"`
	Type     string             `json:"type"`
	Version  int                `json:"version"`
	Error    string             `json:"error,omitempty"`
	Line     int                `json:"line,omitempty"`
	Warnings []mdproto.Warning  `json:"warnings"`
	Threads  []previewThread    `json:"threads"`
}

func (s *Server) handlePreview(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in importRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	text, name, err := s.readImportSource(&in)
	if err != nil {
		return err
	}
	entry := in.AsType
	if entry != mdproto.TypeBatch {
		entry = mdproto.TypeThread
	}
	detected := detectDocType(text, entry)
	fallback := entry
	if detected != "" {
		fallback = detected
	}
	doc, perr := mdproto.Parse(text, fallback)
	resp := previewResponse{OK: true, Type: fallback, Version: mdproto.ProtocolVersion, Warnings: []mdproto.Warning{}, Threads: []previewThread{}}
	if perr != nil {
		resp.OK = false
		resp.Error = perr.Error()
		if pe, ok := perr.(*mdproto.ParseError); ok {
			resp.Line = pe.Line
		}
		writeJSON(w, http.StatusOK, resp)
		return nil
	}
	resp.Type = doc.Type
	resp.Warnings = doc.Warnings
	if resp.Warnings == nil {
		resp.Warnings = []mdproto.Warning{}
	}
	for _, th := range doc.Threads {
		pt := previewThread{Title: th.Title, Batches: []previewBatch{}}
		for _, b := range th.Batches {
			pt.Batches = append(pt.Batches, previewBatch{
				Title: b.Title, Status: b.Status, Sections: len(b.Sections), Items: b.CountItems(),
			})
			pt.Items += b.CountItems()
			pt.Sections += len(b.Sections)
		}
		if pt.Title == "" {
			pt.Title = name
		}
		resp.Threads = append(resp.Threads, pt)
	}
	writeJSON(w, http.StatusOK, resp)
	return nil
}

func (s *Server) handleImport(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in importRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	text, name, err := s.readImportSource(&in)
	if err != nil {
		return err
	}
	entry := in.AsType
	if entry != mdproto.TypeBatch {
		entry = mdproto.TypeThread
	}
	if detected := detectDocType(text, entry); detected != "" {
		entry = detected
	}
	doc, err := mdproto.Parse(text, entry)
	if err != nil {
		return err
	}
	if doc.Type == mdproto.TypeBatch && in.TargetThreadID == "" {
		return fmt.Errorf("%w: 导入 Batch 需要先指定目标 Thread", store.ErrInvalid)
	}
	if doc.Type == mdproto.TypeThread && in.WorkspaceID == "" {
		state, err := s.st.ListWorkspaces()
		if err != nil {
			return err
		}
		if len(state) > 0 {
			in.WorkspaceID = state[0].ID
		}
	}
	result, err := s.st.ImportDocument(store.ImportRequest{
		Doc:            doc,
		TargetThreadID: in.TargetThreadID,
		WorkspaceID:    in.WorkspaceID,
		BatchStatus:    in.BatchStatus,
		FallbackTitle:  name,
	})
	if err != nil {
		return err
	}
	state, err := s.stateData()
	if err != nil {
		return err
	}
	payload := map[string]interface{}{"result": result, "state": state}
	if result.ThreadID != "" {
		if d, err := s.st.LoadThread(result.ThreadID); err == nil {
			payload["thread"] = d
		}
	}
	writeJSON(w, http.StatusOK, payload)
	return nil
}

// ---------------- backups ----------------

func (s *Server) handleListBackups(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	list, err := s.st.ListBackups()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"backups": list, "dir": s.st.BackupDir()})
	return nil
}

func (s *Server) handleCreateBackup(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	b, err := s.st.CreateBackup("promptforge")
	if err != nil {
		return err
	}
	list, err := s.st.ListBackups()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"created": b, "backups": list, "dir": s.st.BackupDir()})
	return nil
}

func (s *Server) handleDeleteBackup(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	if err := s.st.DeleteBackup(p["name"]); err != nil {
		return err
	}
	list, err := s.st.ListBackups()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"backups": list})
	return nil
}

func (s *Server) handleDownloadBackup(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	full, err := s.st.BackupPath(p["name"])
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment; filename=\""+filepath.Base(full)+"\"")
	http.ServeFile(w, r, full)
	return nil
}

type restoreRequest struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

func (s *Server) handleRestore(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in restoreRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	full := in.Path
	if full == "" {
		p, err := s.st.BackupPath(in.Name)
		if err != nil {
			return err
		}
		full = p
	}
	if err := s.st.RestoreFrom(full); err != nil {
		return err
	}
	state, err := s.stateData()
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, state)
	return nil
}
