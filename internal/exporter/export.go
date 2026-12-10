// Package exporter writes Markdown files to disk and keeps auto sync safe.
package exporter

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"promptforge/internal/docbuild"
	"promptforge/internal/mdproto"
	"promptforge/internal/store"
)

// Service writes thread and batch documents.
type Service struct {
	st *store.Store
}

// New builds an exporter around a store.
func New(st *store.Store) *Service { return &Service{st: st} }

var unsafeName = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]+`)

// SafeName turns a title into a file or folder name.
func SafeName(name string) string {
	name = unsafeName.ReplaceAllString(name, "-")
	name = strings.Trim(name, " .-")
	if name == "" {
		name = "Prompt"
	}
	r := []rune(name)
	if len(r) > 60 {
		name = string(r[:60])
	}
	return name
}

func hashOf(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// Result describes one written file.
type Result struct {
	Path    string `json:"path"`
	Written bool   `json:"written"`
	Backup  string `json:"backup,omitempty"`
	Message string `json:"message,omitempty"`
}

// ExportThread writes the whole thread as Prompt.md style document.
func (s *Service) ExportThread(threadID, dir, fileName string) (*Result, error) {
	d, err := s.st.LoadThread(threadID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(dir) == "" {
		return nil, fmt.Errorf("%w: 导出目录不能为空", store.ErrInvalid)
	}
	if strings.TrimSpace(fileName) == "" {
		fileName = d.Thread.ExportFile
	}
	if strings.TrimSpace(fileName) == "" {
		fileName = "Prompt.md"
	}
	if !strings.HasSuffix(strings.ToLower(fileName), ".md") {
		fileName += ".md"
	}
	content := mdproto.RenderThread(docbuild.Thread(d))
	res, err := s.write(threadID, filepath.Join(dir, fileName), []byte(content))
	if err != nil {
		return nil, err
	}
	// Remember the target so auto sync uses the same file.
	if res.Path != d.Thread.ExportDir || fileName != d.Thread.ExportFile {
		dirPtr, filePtr := dir, fileName
		if _, err := s.st.UpdateThread(threadID, store.ThreadPatch{ExportDir: &dirPtr, ExportFile: &filePtr}); err != nil {
			return res, err
		}
	}
	return res, nil
}

// ExportBatch writes one batch as a standalone document.
func (s *Service) ExportBatch(batchID, dir, fileName string) (*Result, error) {
	bd, err := s.loadBatch(batchID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(dir) == "" {
		return nil, fmt.Errorf("%w: 导出目录不能为空", store.ErrInvalid)
	}
	if strings.TrimSpace(fileName) == "" {
		fileName = SafeName(bd.Title)
	}
	if !strings.HasSuffix(strings.ToLower(fileName), ".md") {
		fileName += ".md"
	}
	content := mdproto.RenderBatchDoc(docbuild.Batch(*bd))
	return s.write("batch:"+batchID, filepath.Join(dir, fileName), []byte(content))
}

func (s *Service) loadBatch(batchID string) (*store.BatchDetail, error) {
	b, err := s.st.GetBatch(batchID)
	if err != nil {
		return nil, err
	}
	d, err := s.st.LoadThread(b.ThreadID)
	if err != nil {
		return nil, err
	}
	for i := range d.Batches {
		if d.Batches[i].ID == batchID {
			return &d.Batches[i], nil
		}
	}
	return nil, store.ErrNotFound
}

// SyncThread regenerates the auto export file of a thread. It is a no-op when
// the thread has no export target or auto export disabled.
func (s *Service) SyncThread(threadID string) (*Result, error) {
	t, err := s.st.GetThread(threadID)
	if err != nil {
		return nil, err
	}
	if !t.AutoExport || strings.TrimSpace(t.ExportDir) == "" {
		return nil, nil
	}
	d, err := s.st.LoadThread(threadID)
	if err != nil {
		return nil, err
	}
	name := t.ExportFile
	if name == "" {
		name = "Prompt.md"
	}
	content := mdproto.RenderThread(docbuild.Thread(d))
	return s.write(threadID, filepath.Join(t.ExportDir, name), []byte(content))
}

// write stores content, skipping identical files and backing up files changed
// outside the tool.
func (s *Service) write(key, path string, content []byte) (*Result, error) {
	res := &Result{Path: path}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	newHash := hashOf(content)
	old, err := os.ReadFile(path)
	exists := err == nil
	oldHash := ""
	if exists {
		oldHash = hashOf(old)
	}
	if exists && string(old) == string(content) {
		_ = s.st.SaveExportRecord(key, path, newHash)
		return res, nil
	}
	recPath, recHash, _ := s.st.ExportRecord(key)
	if exists && recPath == path && recHash != "" && recHash != oldHash {
		backup := path + ".bak-" + time.Now().Format("20060102-150405")
		if err := os.Rename(path, backup); err != nil {
			return nil, fmt.Errorf("文件在外部被修改，备份失败: %w", err)
		}
		res.Backup = backup
		res.Message = "文件在程序外部被修改过，已保留备份：" + filepath.Base(backup)
	}
	if err := os.WriteFile(path, content, 0o644); err != nil {
		return nil, err
	}
	if err := s.st.SaveExportRecord(key, path, newHash); err != nil {
		return nil, err
	}
	res.Written = true
	return res, nil
}

// ExportThreadSplit writes one folder per batch.
func (s *Service) ExportThreadSplit(threadID, rootDir string) ([]Result, error) {
	d, err := s.st.LoadThread(threadID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(rootDir) == "" {
		return nil, fmt.Errorf("%w: 导出目录不能为空", store.ErrInvalid)
	}
	var out []Result
	for _, bd := range d.Batches {
		folder := filepath.Join(rootDir, SafeName(bd.Title))
		if bd.Title == "" {
			folder = filepath.Join(rootDir, SafeName(bd.ID))
		}
		content := mdproto.RenderBatchDoc(docbuild.Batch(bd))
		res, err := s.write("batch:"+bd.ID, filepath.Join(folder, "Prompt.md"), []byte(content))
		if err != nil {
			return out, err
		}
		out = append(out, *res)
	}
	return out, nil
}

// ExportWorkspaceSplit writes one folder per thread of a workspace.
func (s *Service) ExportWorkspaceSplit(workspaceID, rootDir string) ([]Result, error) {
	state, err := s.st.ListState()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(rootDir) == "" {
		return nil, fmt.Errorf("%w: 导出目录不能为空", store.ErrInvalid)
	}
	var out []Result
	for _, ws := range state {
		if ws.ID != workspaceID {
			continue
		}
		for _, t := range ws.Threads {
			res, err := s.ExportThread(t.ID, filepath.Join(rootDir, SafeName(t.Title)), "Prompt.md")
			if err != nil {
				return out, err
			}
			out = append(out, *res)
		}
	}
	return out, nil
}

// ExportWorkspaceMerged writes all threads of a workspace into one file.
func (s *Service) ExportWorkspaceMerged(workspaceID, dir, fileName string) (*Result, error) {
	state, err := s.st.ListState()
	if err != nil {
		return nil, err
	}
	var docs []*mdproto.Thread
	for _, ws := range state {
		if ws.ID != workspaceID {
			continue
		}
		for _, t := range ws.Threads {
			d, err := s.st.LoadThread(t.ID)
			if err != nil {
				return nil, err
			}
			docs = append(docs, docbuild.Thread(d))
		}
	}
	if strings.TrimSpace(fileName) == "" {
		fileName = "Prompt.md"
	}
	if !strings.HasSuffix(strings.ToLower(fileName), ".md") {
		fileName += ".md"
	}
	content := mdproto.RenderThreads(docs)
	return s.write("workspace:"+workspaceID, filepath.Join(dir, fileName), []byte(content))
}
