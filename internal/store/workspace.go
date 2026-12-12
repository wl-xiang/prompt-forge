package store

import (
	"database/sql"
	"fmt"
	"strings"
)

// DefaultWorkspaceName is the built-in workspace that cannot be deleted.
const DefaultWorkspaceName = "Default"

// EnsureDefaultWorkspace creates the built-in workspace on a fresh database.
func (s *Store) EnsureDefaultWorkspace() error {
	var n int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM workspaces").Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	_, err := s.db.Exec("INSERT INTO workspaces(id, name, sort_order, is_default, created_at) VALUES(?, ?, 0, 1, ?)",
		NewID("w_"), DefaultWorkspaceName, Now())
	return err
}

// ListWorkspaces returns workspaces ordered by sort_order.
func (s *Store) ListWorkspaces() ([]Workspace, error) {
	rows, err := s.db.Query("SELECT id, name, sort_order, is_default, created_at FROM workspaces ORDER BY sort_order, created_at")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Workspace{}
	for rows.Next() {
		var w Workspace
		var def int
		if err := rows.Scan(&w.ID, &w.Name, &w.SortOrder, &def, &w.CreatedAt); err != nil {
			return nil, err
		}
		w.IsDefault = def == 1
		out = append(out, w)
	}
	return out, rows.Err()
}

// GetWorkspace loads one workspace.
func (s *Store) GetWorkspace(id string) (Workspace, error) {
	var w Workspace
	var def int
	err := s.db.QueryRow("SELECT id, name, sort_order, is_default, created_at FROM workspaces WHERE id=?", id).
		Scan(&w.ID, &w.Name, &w.SortOrder, &def, &w.CreatedAt)
	if isNoRows(err) {
		return w, ErrNotFound
	}
	w.IsDefault = def == 1
	return w, err
}

// CreateWorkspace adds a workspace at the end of the list.
func (s *Store) CreateWorkspace(name string) (Workspace, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return Workspace{}, fmt.Errorf("%w: 名称不能为空", ErrInvalid)
	}
	var maxOrder sql.NullInt64
	if err := s.db.QueryRow("SELECT MAX(sort_order) FROM workspaces").Scan(&maxOrder); err != nil {
		return Workspace{}, err
	}
	w := Workspace{ID: NewID("w_"), Name: name, SortOrder: int(maxOrder.Int64) + 1, CreatedAt: Now()}
	_, err := s.db.Exec("INSERT INTO workspaces(id, name, sort_order, is_default, created_at) VALUES(?, ?, ?, 0, ?)",
		w.ID, w.Name, w.SortOrder, w.CreatedAt)
	return w, err
}

// RenameWorkspace updates the workspace name.
func (s *Store) RenameWorkspace(id, name string) (Workspace, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return Workspace{}, fmt.Errorf("%w: 名称不能为空", ErrInvalid)
	}
	res, err := s.db.Exec("UPDATE workspaces SET name=? WHERE id=?", name, id)
	if err != nil {
		return Workspace{}, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return Workspace{}, ErrNotFound
	}
	return s.GetWorkspace(id)
}

// DeleteWorkspace removes a workspace and everything inside it.
func (s *Store) DeleteWorkspace(id string) error {
	w, err := s.GetWorkspace(id)
	if err != nil {
		return err
	}
	if w.IsDefault {
		return fmt.Errorf("%w: 默认 Workspace 不能删除", ErrConflict)
	}
	res, err := s.db.Exec("DELETE FROM workspaces WHERE id=?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// ProgressOfThread counts done and total items in sent batches.
func (s *Store) progressMap() (map[string]Progress, error) {
	rows, err := s.db.Query(`
		SELECT i.thread_id, COUNT(*), SUM(CASE WHEN i.progress='done' THEN 1 ELSE 0 END)
		FROM items i JOIN batches b ON i.batch_id = b.id
		WHERE b.status='sent'
		GROUP BY i.thread_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]Progress{}
	for rows.Next() {
		var id string
		var total, done int
		if err := rows.Scan(&id, &total, &done); err != nil {
			return nil, err
		}
		out[id] = Progress{Total: total, Done: done}
	}
	return out, rows.Err()
}

// sentBatchMap counts sent (history) batches per thread.
func (s *Store) sentBatchMap() (map[string]int, error) {
	rows, err := s.db.Query(`SELECT thread_id, COUNT(*) FROM batches WHERE status='sent' GROUP BY thread_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}

// ListState returns the sidebar tree.
func (s *Store) ListState() ([]WorkspaceSummary, error) {
	workspaces, err := s.ListWorkspaces()
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`
		SELECT id, workspace_id, title, note, archived, export_dir, export_file, auto_export, deleted_at, created_at, updated_at, sort_order
		FROM threads WHERE deleted_at IS NULL OR deleted_at=''
		ORDER BY sort_order, created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byWorkspace := map[string][]ThreadSummary{}
	for rows.Next() {
		t, err := scanThread(rows)
		if err != nil {
			return nil, err
		}
		byWorkspace[t.WorkspaceID] = append(byWorkspace[t.WorkspaceID], ThreadSummary{Thread: t})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	progress, err := s.progressMap()
	if err != nil {
		return nil, err
	}
	sent, err := s.sentBatchMap()
	if err != nil {
		return nil, err
	}
	out := make([]WorkspaceSummary, 0, len(workspaces))
	for _, w := range workspaces {
		threads := byWorkspace[w.ID]
		if threads == nil {
			threads = []ThreadSummary{}
		}
		for i := range threads {
			threads[i].Progress = progress[threads[i].ID]
			threads[i].SentBatches = sent[threads[i].ID]
		}
		out = append(out, WorkspaceSummary{Workspace: w, Threads: threads})
	}
	return out, nil
}

type rowScanner interface {
	Scan(dest ...interface{}) error
}

func scanThread(r rowScanner) (Thread, error) {
	var t Thread
	var archived, autoExport int
	var deleted sql.NullString
	err := r.Scan(&t.ID, &t.WorkspaceID, &t.Title, &t.Note, &archived, &t.ExportDir, &t.ExportFile,
		&autoExport, &deleted, &t.CreatedAt, &t.UpdatedAt, &t.SortOrder)
	t.Archived = archived == 1
	t.AutoExport = autoExport == 1
	if deleted.Valid {
		t.DeletedAt = deleted.String
	}
	return t, err
}

// GetThread loads one thread row.
func (s *Store) GetThread(id string) (Thread, error) {
	row := s.db.QueryRow(`SELECT id, workspace_id, title, note, archived, export_dir, export_file, auto_export,
		deleted_at, created_at, updated_at, sort_order FROM threads WHERE id=?`, id)
	t, err := scanThread(row)
	if isNoRows(err) {
		return t, ErrNotFound
	}
	return t, err
}

// CreateThread adds a thread and its first empty draft batch.
func (s *Store) CreateThread(workspaceID, title string) (Thread, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		title = "Untitled Thread"
	}
	if _, err := s.GetWorkspace(workspaceID); err != nil {
		return Thread{}, fmt.Errorf("%w: workspace 不存在", ErrInvalid)
	}
	var maxOrder sql.NullInt64
	if err := s.db.QueryRow("SELECT MAX(sort_order) FROM threads WHERE workspace_id=?", workspaceID).Scan(&maxOrder); err != nil {
		return Thread{}, err
	}
	now := Now()
	t := Thread{
		ID: NewID("t_"), WorkspaceID: workspaceID, Title: title,
		SortOrder: int(maxOrder.Int64) + 1, CreatedAt: now, UpdatedAt: now,
	}
	// 新 Thread 的首个批次按命名格式取默认标题；此时线程内还没有批次。
	format := DefaultSettings().NameFormat
	if settings, err := s.GetSettings(); err == nil {
		format = settings.NameFormat
	}
	batchTitleText, err := batchTitle(s.db, t.ID, format)
	if err != nil {
		return Thread{}, err
	}
	err = s.Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT INTO threads(id, workspace_id, title, note, archived, export_dir, export_file, auto_export, sort_order, created_at, updated_at)
			VALUES(?, ?, ?, '', 0, '', '', 0, ?, ?, ?)`, t.ID, t.WorkspaceID, t.Title, t.SortOrder, t.CreatedAt, t.UpdatedAt); err != nil {
			return err
		}
		_, err := tx.Exec("INSERT INTO batches(id, thread_id, title, status, sent_at, intro, sort_order) VALUES(?, ?, ?, 'draft', '', '', 0)",
			NewID("b_"), t.ID, batchTitleText)
		return err
	})
	return t, err
}

// ThreadPatch carries optional thread updates.
type ThreadPatch struct {
	Title      *string
	Note       *string
	Archived   *bool
	ExportDir  *string
	ExportFile *string
	AutoExport *bool
}

// UpdateThread applies a patch and bumps updated_at.
func (s *Store) UpdateThread(id string, p ThreadPatch) (Thread, error) {
	t, err := s.GetThread(id)
	if err != nil {
		return t, err
	}
	if p.Title != nil {
		title := strings.TrimSpace(*p.Title)
		if title == "" {
			return t, fmt.Errorf("%w: 标题不能为空", ErrInvalid)
		}
		t.Title = title
	}
	if p.Note != nil {
		t.Note = *p.Note
	}
	if p.Archived != nil {
		t.Archived = *p.Archived
	}
	if p.ExportDir != nil {
		t.ExportDir = strings.TrimSpace(*p.ExportDir)
	}
	if p.ExportFile != nil {
		name := strings.TrimSpace(*p.ExportFile)
		if name == "" {
			name = "Prompt.md"
		}
		t.ExportFile = name
	}
	if p.AutoExport != nil {
		t.AutoExport = *p.AutoExport
	}
	t.UpdatedAt = Now()
	_, err = s.db.Exec(`UPDATE threads SET title=?, note=?, archived=?, export_dir=?, export_file=?, auto_export=?, updated_at=? WHERE id=?`,
		t.Title, t.Note, boolToInt(t.Archived), t.ExportDir, t.ExportFile, boolToInt(t.AutoExport), t.UpdatedAt, t.ID)
	return t, err
}

// TouchThread updates updated_at (and drops the export cache entry).
func (s *Store) TouchThread(id string) error {
	_, err := s.db.Exec("UPDATE threads SET updated_at=? WHERE id=?", Now(), id)
	return err
}

// DeleteThread moves a thread to the trash.
func (s *Store) DeleteThread(id string) error {
	res, err := s.db.Exec("UPDATE threads SET deleted_at=? WHERE id=? AND (deleted_at IS NULL OR deleted_at='')", Now(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// RestoreThread brings a thread back from the trash.
func (s *Store) RestoreThread(id string) (Thread, error) {
	res, err := s.db.Exec("UPDATE threads SET deleted_at=NULL WHERE id=? AND deleted_at IS NOT NULL", id)
	if err != nil {
		return Thread{}, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return Thread{}, ErrNotFound
	}
	return s.GetThread(id)
}

// PurgeThread deletes a thread permanently.
func (s *Store) PurgeThread(id string) error {
	res, err := s.db.Exec("DELETE FROM threads WHERE id=?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	s.mu.Lock()
	delete(s.undo, id)
	s.mu.Unlock()
	return nil
}

// ListTrash returns deleted threads with the days they have left.
func (s *Store) ListTrash() ([]TrashEntry, error) {
	rows, err := s.db.Query(`
		SELECT t.id, t.workspace_id, t.title, t.note, t.archived, t.export_dir, t.export_file, t.auto_export,
		       t.deleted_at, t.created_at, t.updated_at, t.sort_order, w.name,
		       (SELECT COUNT(*) FROM items i WHERE i.thread_id = t.id)
		FROM threads t JOIN workspaces w ON t.workspace_id = w.id
		WHERE t.deleted_at IS NOT NULL AND t.deleted_at <> ''
		ORDER BY t.deleted_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TrashEntry{}
	for rows.Next() {
		var e TrashEntry
		var archived, autoExport int
		var deleted sql.NullString
		if err := rows.Scan(&e.ID, &e.WorkspaceID, &e.Title, &e.Note, &archived, &e.ExportDir, &e.ExportFile,
			&autoExport, &deleted, &e.CreatedAt, &e.UpdatedAt, &e.SortOrder, &e.WorkspaceName, &e.ItemCount); err != nil {
			return nil, err
		}
		e.Archived = archived == 1
		e.AutoExport = autoExport == 1
		if deleted.Valid {
			e.DeletedAt = deleted.String
		}
		e.DaysLeft = daysLeft(e.DeletedAt, trashRetentionDays)
		out = append(out, e)
	}
	return out, rows.Err()
}

// PurgeExpiredTrash removes threads deleted more than trashRetentionDays ago.
func (s *Store) PurgeExpiredTrash() (int64, error) {
	rows, err := s.db.Query("SELECT id, deleted_at FROM threads WHERE deleted_at IS NOT NULL AND deleted_at <> ''")
	if err != nil {
		return 0, err
	}
	var expired []string
	for rows.Next() {
		var id string
		var at sql.NullString
		if err := rows.Scan(&id, &at); err != nil {
			rows.Close()
			return 0, err
		}
		if at.Valid && daysLeft(at.String, trashRetentionDays) <= 0 {
			expired = append(expired, id)
		}
	}
	rows.Close()
	var n int64
	for _, id := range expired {
		res, err := s.db.Exec("DELETE FROM threads WHERE id=?", id)
		if err != nil {
			return n, err
		}
		c, _ := res.RowsAffected()
		n += c
	}
	return n, nil
}
