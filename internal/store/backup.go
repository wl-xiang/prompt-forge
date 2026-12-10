package store

import (
	"database/sql"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// BackupDir is the folder that holds database snapshots.
func (s *Store) BackupDir() string {
	return filepath.Join(filepath.Dir(s.path), "backups")
}

// CreateBackup writes a consistent snapshot of the database. VACUUM INTO works
// while the service is running, so no downtime is needed.
func (s *Store) CreateBackup(prefix string) (Backup, error) {
	dir := s.BackupDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return Backup{}, err
	}
	base := prefix
	if base == "" {
		base = "promptforge"
	}
	name := fmt.Sprintf("%s-%s.db", base, time.Now().Format("20060102-150405"))
	target := filepath.Join(dir, name)
	for i := 1; ; i++ {
		if _, err := os.Stat(target); os.IsNotExist(err) {
			break
		}
		name = fmt.Sprintf("%s-%s-%d.db", base, time.Now().Format("20060102-150405"), i)
		target = filepath.Join(dir, name)
	}
	if _, err := s.db.Exec("VACUUM INTO ?", target); err != nil {
		return Backup{}, err
	}
	info, err := os.Stat(target)
	if err != nil {
		return Backup{}, err
	}
	return Backup{Name: name, Size: info.Size(), Created: Now()}, nil
}

// ListBackups returns the snapshots in the backup folder, newest first.
func (s *Store) ListBackups() ([]Backup, error) {
	dir := s.BackupDir()
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []Backup{}, nil
		}
		return nil, err
	}
	out := []Backup{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".db") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		out = append(out, Backup{
			Name:    e.Name(),
			Size:    info.Size(),
			Created: info.ModTime().Format(timeLayout),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Created > out[j].Created })
	return out, nil
}

// BackupPath validates a backup file name and returns its full path.
func (s *Store) BackupPath(name string) (string, error) {
	clean := filepath.Base(strings.TrimSpace(name))
	if clean == "" || clean != name || !strings.HasSuffix(clean, ".db") {
		return "", fmt.Errorf("%w: 备份文件名无效", ErrInvalid)
	}
	full := filepath.Join(s.BackupDir(), clean)
	if _, err := os.Stat(full); err != nil {
		return "", ErrNotFound
	}
	return full, nil
}

// DeleteBackup removes one snapshot.
func (s *Store) DeleteBackup(name string) error {
	full, err := s.BackupPath(name)
	if err != nil {
		return err
	}
	return os.Remove(full)
}

// ValidateDBFile checks that a file is an openable PromptForge database.
func ValidateDBFile(path string) error {
	if _, err := os.Stat(path); err != nil {
		return fmt.Errorf("%w: 文件不存在", ErrInvalid)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return fmt.Errorf("%w: 无法打开数据库", ErrInvalid)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	rows, err := db.Query("SELECT name FROM sqlite_master WHERE type='table'")
	if err != nil {
		return fmt.Errorf("%w: 无法读取数据库", ErrInvalid)
	}
	defer rows.Close()
	found := map[string]bool{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return fmt.Errorf("%w: 无法读取数据库", ErrInvalid)
		}
		found[name] = true
	}
	for _, need := range []string{"workspaces", "threads", "batches", "sections", "items"} {
		if !found[need] {
			return fmt.Errorf("%w: 不是 PromptForge 的备份文件（缺少表 %s）", ErrInvalid, need)
		}
	}
	return nil
}

// RestoreFrom replaces the live database with a snapshot, after backing up the
// current data.
func (s *Store) RestoreFrom(src string) error {
	if err := ValidateDBFile(src); err != nil {
		return err
	}
	if _, err := s.CreateBackup("pre-restore"); err != nil {
		return err
	}
	if err := s.db.Close(); err != nil {
		return err
	}
	tmp := s.path + ".restore.tmp"
	if err := copyFile(src, tmp); err != nil {
		// Reopen the current database so the service keeps working.
		if db, e := openDB(s.path); e == nil {
			s.db = db
		}
		return err
	}
	os.Remove(s.path + "-wal")
	os.Remove(s.path + "-shm")
	if err := os.Rename(tmp, s.path); err != nil {
		if db, e := openDB(s.path); e == nil {
			s.db = db
		}
		return err
	}
	db, err := openDB(s.path)
	if err != nil {
		return err
	}
	s.db = db
	s.mu.Lock()
	s.undo = make(map[string][]snapshot)
	s.mu.Unlock()
	return s.migrate()
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	if err := out.Sync(); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

// SaveExportRecord remembers the file and content hash of the last export.
func (s *Store) SaveExportRecord(threadID, path, hash string) error {
	_, err := s.db.Exec(`INSERT INTO exports(thread_id, path, hash) VALUES(?, ?, ?)
		ON CONFLICT(thread_id) DO UPDATE SET path=excluded.path, hash=excluded.hash`, threadID, path, hash)
	return err
}

// ExportRecord returns the last exported path and hash for a thread.
func (s *Store) ExportRecord(threadID string) (path, hash string, err error) {
	err = s.db.QueryRow("SELECT path, hash FROM exports WHERE thread_id=?", threadID).Scan(&path, &hash)
	if isNoRows(err) {
		return "", "", nil
	}
	return path, hash, err
}

// ForgetExport removes the export record of a thread.
func (s *Store) ForgetExport(threadID string) error {
	_, err := s.db.Exec("DELETE FROM exports WHERE thread_id=?", threadID)
	return err
}

// ThreadsNeedingSync lists threads with auto export enabled.
func (s *Store) ThreadsNeedingSync() ([]Thread, error) {
	rows, err := s.db.Query(`SELECT id, workspace_id, title, note, archived, export_dir, export_file, auto_export,
		deleted_at, created_at, updated_at, sort_order FROM threads
		WHERE auto_export=1 AND export_dir<>'' AND (deleted_at IS NULL OR deleted_at='')`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Thread
	for rows.Next() {
		t, err := scanThread(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
