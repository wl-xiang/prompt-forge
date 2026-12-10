package store

import (
	"database/sql"
	"fmt"
)

// maxUndoSteps is how many operations can be undone per thread.
const maxUndoSteps = 30

type snapshot struct {
	batches  []Batch
	sections []Section
	items    []Item
}

func (s *Store) readSnapshot(threadID string) (snapshot, error) {
	var snap snapshot
	rows, err := s.db.Query("SELECT id, thread_id, title, status, sent_at, intro, sort_order FROM batches WHERE thread_id=?", threadID)
	if err != nil {
		return snap, err
	}
	for rows.Next() {
		var b Batch
		if err := rows.Scan(&b.ID, &b.ThreadID, &b.Title, &b.Status, &b.SentAt, &b.Intro, &b.SortOrder); err != nil {
			rows.Close()
			return snap, err
		}
		snap.batches = append(snap.batches, b)
	}
	rows.Close()

	rows, err = s.db.Query(`SELECT s.id, s.batch_id, s.title, s.sort_order FROM sections s
		JOIN batches b ON s.batch_id=b.id WHERE b.thread_id=?`, threadID)
	if err != nil {
		return snap, err
	}
	for rows.Next() {
		var sec Section
		if err := rows.Scan(&sec.ID, &sec.BatchID, &sec.Title, &sec.SortOrder); err != nil {
			rows.Close()
			return snap, err
		}
		snap.sections = append(snap.sections, sec)
	}
	rows.Close()

	rows, err = s.db.Query(`SELECT id, thread_id, batch_id, section_id, sort_order, body, progress,
		origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at FROM items WHERE thread_id=?`, threadID)
	if err != nil {
		return snap, err
	}
	for rows.Next() {
		it, err := scanItem(rows)
		if err != nil {
			rows.Close()
			return snap, err
		}
		snap.items = append(snap.items, it)
	}
	rows.Close()
	return snap, rows.Err()
}

// pushSnapshot remembers the current state of a thread so the last change can
// be undone from the browser.
func (s *Store) pushSnapshot(threadID string) {
	if threadID == "" {
		return
	}
	snap, err := s.readSnapshot(threadID)
	if err != nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	stack := append(s.undo[threadID], snap)
	if len(stack) > maxUndoSteps {
		stack = stack[len(stack)-maxUndoSteps:]
	}
	s.undo[threadID] = stack
}

// Undo restores the state before the last change of a thread.
func (s *Store) Undo(threadID string) (*ThreadDetail, bool, error) {
	s.mu.Lock()
	stack := s.undo[threadID]
	if len(stack) == 0 {
		s.mu.Unlock()
		return nil, false, nil
	}
	snap := stack[len(stack)-1]
	s.undo[threadID] = stack[:len(stack)-1]
	s.mu.Unlock()

	err := s.Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM items WHERE thread_id=?", threadID); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM sections WHERE batch_id IN (SELECT id FROM batches WHERE thread_id=?)", threadID); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM batches WHERE thread_id=?", threadID); err != nil {
			return err
		}
		for _, b := range snap.batches {
			if _, err := tx.Exec("INSERT INTO batches(id, thread_id, title, status, sent_at, intro, sort_order) VALUES(?, ?, ?, ?, ?, ?, ?)",
				b.ID, b.ThreadID, b.Title, b.Status, b.SentAt, b.Intro, b.SortOrder); err != nil {
				return err
			}
		}
		for _, sec := range snap.sections {
			if _, err := tx.Exec("INSERT INTO sections(id, batch_id, title, sort_order) VALUES(?, ?, ?, ?)",
				sec.ID, sec.BatchID, sec.Title, sec.SortOrder); err != nil {
				return err
			}
		}
		for _, it := range snap.items {
			if _, err := tx.Exec(`INSERT INTO items(id, thread_id, batch_id, section_id, sort_order, body, progress,
				origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at)
				VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				it.ID, it.ThreadID, nullIfEmpty(it.BatchID), nullIfEmpty(it.SectionID), it.SortOrder, it.Body, it.Progress,
				it.OriginItemID, it.OriginBatchID, it.OriginIndex, it.PullReason, it.CreatedAt, it.UpdatedAt); err != nil {
				return err
			}
		}
		return touchTx(tx, threadID)
	})
	if err != nil {
		return nil, false, fmt.Errorf("撤销失败: %w", err)
	}
	d, err := s.LoadThread(threadID)
	return d, true, err
}

// UndoDepth returns how many steps can still be undone.
func (s *Store) UndoDepth(threadID string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.undo[threadID])
}

// ClearUndo forgets the undo history of a thread.
func (s *Store) ClearUndo(threadID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.undo, threadID)
}
