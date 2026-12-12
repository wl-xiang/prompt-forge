package store

import (
	"database/sql"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// trashRetentionDays is how long deleted threads stay in the trash.
const trashRetentionDays = 30

// DefaultBatchTitle builds the timestamp-style title for a new draft batch.
func DefaultBatchTitle() string {
	return "batch_" + time.Now().Format("01-02_15:04")
}

// queryer covers both *sql.DB and *sql.Tx.
type queryer interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

var batchNumRe = regexp.MustCompile(`^batch_(\d+)$`)

// nameFormatTx 在已打开的事务内读取命名格式。事务里不能用 s.db 另开连接查询
//（SQLite 单写锁会让新查询永远等待），必须复用 tx。
func nameFormatTx(tx *sql.Tx) string {
	rows, err := tx.Query("SELECT value FROM settings WHERE key='nameFormat'")
	if err != nil {
		return DefaultSettings().NameFormat
	}
	defer rows.Close()
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err == nil && (v == "increment" || v == "timestamp") {
			return v
		}
	}
	return DefaultSettings().NameFormat
}

// batchTitle computes the auto title for a new batch in the given thread,
// following the configured naming format（nameFormat）：
// increment 取线程内 batch_N 的最大序号 +1（重名自然自增），timestamp 沿用 batch_12-13_14:30。
func batchTitle(q queryer, threadID, format string) (string, error) {
	if format != "increment" {
		return DefaultBatchTitle(), nil
	}
	rows, err := q.Query("SELECT title FROM batches WHERE thread_id=?", threadID)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	max := 0
	for rows.Next() {
		var title string
		if err := rows.Scan(&title); err != nil {
			return "", err
		}
		if m := batchNumRe.FindStringSubmatch(title); m != nil {
			if n, err := strconv.Atoi(m[1]); err == nil && n > max {
				max = n
			}
		}
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	return fmt.Sprintf("batch_%d", max+1), nil
}

func daysLeft(deletedAt string, retention int) int {
	t, err := time.ParseInLocation(timeLayout, deletedAt, time.Local)
	if err != nil {
		t, err = time.ParseInLocation("2006-01-02T15:04", deletedAt, time.Local)
		if err != nil {
			return retention
		}
	}
	deadline := t.AddDate(0, 0, retention)
	left := int(time.Until(deadline).Hours() / 24)
	if left < 0 {
		return 0
	}
	return left
}

// LoadThread assembles a thread with its inbox and batches.
func (s *Store) LoadThread(id string) (*ThreadDetail, error) {
	t, err := s.GetThread(id)
	if err != nil {
		return nil, err
	}
	settings, err := s.GetSettings()
	if err != nil {
		return nil, err
	}
	d := &ThreadDetail{Thread: t, Inbox: []Item{}, Batches: []BatchDetail{}, DraftLimit: settings.DraftLimit}

	rows, err := s.db.Query(`SELECT id, thread_id, title, status, sent_at, intro, sort_order FROM batches WHERE thread_id=? ORDER BY sort_order, rowid`, id)
	if err != nil {
		return nil, err
	}
	var batches []*BatchDetail
	byID := map[string]*BatchDetail{}
	for rows.Next() {
		var b Batch
		if err := rows.Scan(&b.ID, &b.ThreadID, &b.Title, &b.Status, &b.SentAt, &b.Intro, &b.SortOrder); err != nil {
			rows.Close()
			return nil, err
		}
		bd := &BatchDetail{Batch: b, Sections: []SectionDetail{}, Items: []Item{}}
		batches = append(batches, bd)
		byID[b.ID] = bd
		if b.Status == "draft" {
			d.DraftCount++
		}
	}
	rows.Close()

	sectionRows, err := s.db.Query(`SELECT s.id, s.batch_id, s.title, s.sort_order FROM sections s
		JOIN batches b ON s.batch_id=b.id WHERE b.thread_id=? ORDER BY s.batch_id, s.sort_order, s.rowid`, id)
	if err != nil {
		return nil, err
	}
	sectionIndex := map[string]int{}
	for sectionRows.Next() {
		var sec Section
		if err := sectionRows.Scan(&sec.ID, &sec.BatchID, &sec.Title, &sec.SortOrder); err != nil {
			sectionRows.Close()
			return nil, err
		}
		bd := byID[sec.BatchID]
		if bd == nil {
			continue
		}
		bd.Sections = append(bd.Sections, SectionDetail{Section: sec, Items: []Item{}})
		sectionIndex[sec.ID] = len(bd.Sections) - 1
	}
	sectionRows.Close()

	itemRows, err := s.db.Query(`SELECT id, thread_id, batch_id, section_id, sort_order, body, progress,
		origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at
		FROM items WHERE thread_id=? ORDER BY sort_order, rowid`, id)
	if err != nil {
		return nil, err
	}
	for itemRows.Next() {
		it, err := scanItem(itemRows)
		if err != nil {
			itemRows.Close()
			return nil, err
		}
		switch {
		case it.BatchID == "":
			d.Inbox = append(d.Inbox, it)
		case it.SectionID != "":
			bd := byID[it.BatchID]
			if bd == nil {
				continue
			}
			idx, ok := sectionIndex[it.SectionID]
			if !ok {
				continue
			}
			bd.Sections[idx].Items = append(bd.Sections[idx].Items, it)
		default:
			if bd := byID[it.BatchID]; bd != nil {
				bd.Items = append(bd.Items, it)
			}
		}
	}
	itemRows.Close()

	for _, bd := range batches {
		total, done := 0, 0
		if bd.Status == "sent" {
			for _, it := range bd.Items {
				total++
				if it.Progress == "done" {
					done++
				}
			}
			for _, sec := range bd.Sections {
				for _, it := range sec.Items {
					total++
					if it.Progress == "done" {
						done++
					}
				}
			}
		}
		bd.Progress = Progress{Total: total, Done: done}
		d.Batches = append(d.Batches, *bd)
	}
	s.mu.Lock()
	d.UndoDepth = len(s.undo[id])
	s.mu.Unlock()
	return d, nil
}

type itemScanner interface {
	Scan(dest ...interface{}) error
}

func scanItem(r itemScanner) (Item, error) {
	var it Item
	var batchID, sectionID sql.NullString
	err := r.Scan(&it.ID, &it.ThreadID, &batchID, &sectionID, &it.SortOrder, &it.Body, &it.Progress,
		&it.OriginItemID, &it.OriginBatchID, &it.OriginIndex, &it.PullReason, &it.CreatedAt, &it.UpdatedAt)
	it.BatchID = batchID.String
	it.SectionID = sectionID.String
	return it, err
}

// GetBatch loads one batch row.
func (s *Store) GetBatch(id string) (Batch, error) {
	var b Batch
	err := s.db.QueryRow(`SELECT id, thread_id, title, status, sent_at, intro, sort_order FROM batches WHERE id=?`, id).
		Scan(&b.ID, &b.ThreadID, &b.Title, &b.Status, &b.SentAt, &b.Intro, &b.SortOrder)
	if isNoRows(err) {
		return b, ErrNotFound
	}
	return b, err
}

// DraftLimit returns the configured number of drafts per thread.
func (s *Store) DraftLimit() int {
	st, err := s.GetSettings()
	if err != nil {
		return 3
	}
	return st.DraftLimit
}

// CreateBatch appends a draft batch, respecting the draft limit.
func (s *Store) CreateBatch(threadID, title string) (Batch, error) {
	t, err := s.GetThread(threadID)
	if err != nil {
		return Batch{}, err
	}
	var drafts int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM batches WHERE thread_id=? AND status='draft'", threadID).Scan(&drafts); err != nil {
		return Batch{}, err
	}
	if drafts >= s.DraftLimit() {
		return Batch{}, fmt.Errorf("%w: 草稿批次已达上限（%d），请先发送或删除一个草稿", ErrConflict, s.DraftLimit())
	}
	if strings.TrimSpace(title) == "" {
		settings, err := s.GetSettings()
		if err != nil {
			return Batch{}, err
		}
		if title, err = batchTitle(s.db, threadID, settings.NameFormat); err != nil {
			return Batch{}, err
		}
	}
	var maxOrder sql.NullInt64
	if err := s.db.QueryRow("SELECT MAX(sort_order) FROM batches WHERE thread_id=?", threadID).Scan(&maxOrder); err != nil {
		return Batch{}, err
	}
	b := Batch{ID: NewID("b_"), ThreadID: threadID, Title: title, Status: "draft", SortOrder: int(maxOrder.Int64) + 1}
	err = s.Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec("INSERT INTO batches(id, thread_id, title, status, sent_at, intro, sort_order) VALUES(?, ?, ?, 'draft', '', '', ?)",
			b.ID, b.ThreadID, b.Title, b.SortOrder); err != nil {
			return err
		}
		return touchTx(tx, t.ID)
	})
	return b, err
}

func touchTx(tx *sql.Tx, threadID string) error {
	_, err := tx.Exec("UPDATE threads SET updated_at=? WHERE id=?", Now(), threadID)
	return err
}

// UpdateBatch patches title or intro.
func (s *Store) UpdateBatch(id string, title, intro *string) (Batch, error) {
	b, err := s.GetBatch(id)
	if err != nil {
		return b, err
	}
	if b.Status == "sent" && title == nil && intro == nil {
		return b, nil
	}
	if title != nil {
		name := strings.TrimSpace(*title)
		if name == "" {
			return b, fmt.Errorf("%w: 批次标题不能为空", ErrInvalid)
		}
		b.Title = name
	}
	if intro != nil {
		b.Intro = strings.TrimRight(*intro, "\n")
		s.pushSnapshot(b.ThreadID)
	}
	if _, err := s.db.Exec("UPDATE batches SET title=?, intro=? WHERE id=?", b.Title, b.Intro, b.ID); err != nil {
		return b, err
	}
	_ = s.TouchThread(b.ThreadID)
	return b, nil
}

// DeleteBatch removes a batch and its items.
func (s *Store) DeleteBatch(id string) error {
	b, err := s.GetBatch(id)
	if err != nil {
		return err
	}
	s.pushSnapshot(b.ThreadID)
	err = s.Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM items WHERE batch_id=?", id); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM sections WHERE batch_id=?", id); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM batches WHERE id=?", id); err != nil {
			return err
		}
		return touchTx(tx, b.ThreadID)
	})
	return err
}

// SendBatch marks a draft as sent and creates the next draft when allowed.
func (s *Store) SendBatch(id string) (Batch, *Batch, error) {
	b, err := s.GetBatch(id)
	if err != nil {
		return b, nil, err
	}
	if b.Status == "sent" {
		return b, nil, fmt.Errorf("%w: 批次已发送", ErrConflict)
	}
	b.Status = "sent"
	b.SentAt = NowSent()
	err = s.Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec("UPDATE batches SET status='sent', sent_at=? WHERE id=?", b.SentAt, b.ID); err != nil {
			return err
		}
		if _, err := tx.Exec("UPDATE items SET progress='pending', updated_at=? WHERE batch_id=? AND (progress='' OR progress IS NULL)", Now(), b.ID); err != nil {
			return err
		}
		return touchTx(tx, b.ThreadID)
	})
	if err != nil {
		return b, nil, err
	}
	var drafts int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM batches WHERE thread_id=? AND status='draft'", b.ThreadID).Scan(&drafts); err != nil {
		return b, nil, err
	}
	var created *Batch
	if drafts < s.DraftLimit() {
		nb, err := s.CreateBatch(b.ThreadID, "")
		if err != nil {
			return b, nil, err
		}
		created = &nb
	}
	return b, created, nil
}

// CreateSection appends a section to a draft batch.
func (s *Store) CreateSection(batchID, title string) (Section, error) {
	b, err := s.GetBatch(batchID)
	if err != nil {
		return Section{}, err
	}
	if b.Status != "draft" {
		return Section{}, fmt.Errorf("%w: 已发送的批次不能修改", ErrConflict)
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = "Section"
	}
	var maxOrder sql.NullInt64
	if err := s.db.QueryRow("SELECT MAX(sort_order) FROM sections WHERE batch_id=?", batchID).Scan(&maxOrder); err != nil {
		return Section{}, err
	}
	sec := Section{ID: NewID("s_"), BatchID: batchID, Title: title, SortOrder: int(maxOrder.Int64) + 1}
	s.pushSnapshot(b.ThreadID)
	if _, err := s.db.Exec("INSERT INTO sections(id, batch_id, title, sort_order) VALUES(?, ?, ?, ?)", sec.ID, sec.BatchID, sec.Title, sec.SortOrder); err != nil {
		return sec, err
	}
	_ = s.TouchThread(b.ThreadID)
	return sec, nil
}

// GetSection loads one section row.
func (s *Store) GetSection(id string) (Section, error) {
	var sec Section
	err := s.db.QueryRow("SELECT id, batch_id, title, sort_order FROM sections WHERE id=?", id).
		Scan(&sec.ID, &sec.BatchID, &sec.Title, &sec.SortOrder)
	if isNoRows(err) {
		return sec, ErrNotFound
	}
	return sec, err
}

// RenameSection updates a section title.
func (s *Store) RenameSection(id, title string) (Section, error) {
	var sec Section
	err := s.db.QueryRow("SELECT id, batch_id, title, sort_order FROM sections WHERE id=?", id).
		Scan(&sec.ID, &sec.BatchID, &sec.Title, &sec.SortOrder)
	if isNoRows(err) {
		return sec, ErrNotFound
	}
	if err != nil {
		return sec, err
	}
	b, err := s.GetBatch(sec.BatchID)
	if err != nil {
		return sec, err
	}
	if b.Status != "draft" {
		return sec, fmt.Errorf("%w: 已发送的批次不能修改", ErrConflict)
	}
	title = strings.TrimSpace(title)
	if title == "" {
		return sec, fmt.Errorf("%w: Section 标题不能为空", ErrInvalid)
	}
	s.pushSnapshot(b.ThreadID)
	sec.Title = title
	if _, err := s.db.Exec("UPDATE sections SET title=? WHERE id=?", title, id); err != nil {
		return sec, err
	}
	_ = s.TouchThread(b.ThreadID)
	return sec, nil
}

// DeleteSection removes a section; its items fall back to ungrouped.
func (s *Store) DeleteSection(id string) error {
	var batchID string
	if err := s.db.QueryRow("SELECT batch_id FROM sections WHERE id=?", id).Scan(&batchID); isNoRows(err) {
		return ErrNotFound
	} else if err != nil {
		return err
	}
	b, err := s.GetBatch(batchID)
	if err != nil {
		return err
	}
	if b.Status != "draft" {
		return fmt.Errorf("%w: 已发送的批次不能修改", ErrConflict)
	}
	s.pushSnapshot(b.ThreadID)
	err = s.Transaction(func(tx *sql.Tx) error {
		var maxOrder sql.NullInt64
		if err := tx.QueryRow("SELECT MAX(sort_order) FROM items WHERE batch_id=? AND (section_id IS NULL OR section_id='')", batchID).Scan(&maxOrder); err != nil {
			return err
		}
		next := int(maxOrder.Int64) + 10
		rows, err := tx.Query("SELECT id FROM items WHERE section_id=? ORDER BY sort_order", id)
		if err != nil {
			return err
		}
		var ids []string
		for rows.Next() {
			var iid string
			if err := rows.Scan(&iid); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, iid)
		}
		rows.Close()
		for _, iid := range ids {
			if _, err := tx.Exec("UPDATE items SET section_id=NULL, sort_order=? WHERE id=?", next, iid); err != nil {
				return err
			}
			next += 10
		}
		if _, err := tx.Exec("DELETE FROM sections WHERE id=?", id); err != nil {
			return err
		}
		return touchTx(tx, b.ThreadID)
	})
	return err
}

// Placement describes where a new item should live.
type Placement struct {
	BatchID   string `json:"batchId"`
	SectionID string `json:"sectionId"`
}

// CreateItems appends items to the inbox or to a draft batch.
func (s *Store) CreateItems(threadID string, bodies []string, place *Placement) ([]Item, error) {
	thread, err := s.GetThread(threadID)
	if err != nil {
		return nil, err
	}
	if place != nil && place.BatchID != "" {
		b, err := s.GetBatch(place.BatchID)
		if err != nil {
			return nil, err
		}
		if b.Status != "draft" {
			return nil, fmt.Errorf("%w: 已发送的批次不能修改", ErrConflict)
		}
		if b.ThreadID != threadID {
			return nil, fmt.Errorf("%w: 批次不属于该线程", ErrInvalid)
		}
	}
	now := Now()
	var out []Item
	s.pushSnapshot(threadID)
	err = s.Transaction(func(tx *sql.Tx) error {
		var maxOrder sql.NullInt64
		q := "SELECT MAX(sort_order) FROM items WHERE thread_id=? AND (batch_id IS NULL OR batch_id='')"
		if place != nil && place.BatchID != "" {
			if place.SectionID != "" {
				q = "SELECT MAX(sort_order) FROM items WHERE section_id=?"
				if err := tx.QueryRow(q, place.SectionID).Scan(&maxOrder); err != nil {
					return err
				}
			} else {
				q = "SELECT MAX(sort_order) FROM items WHERE batch_id=? AND (section_id IS NULL OR section_id='')"
				if err := tx.QueryRow(q, place.BatchID).Scan(&maxOrder); err != nil {
					return err
				}
			}
		} else if err := tx.QueryRow(q, threadID).Scan(&maxOrder); err != nil {
			return err
		}
		next := int(maxOrder.Int64) + 10
		for _, body := range bodies {
			body = strings.TrimRight(body, "\n")
			if strings.TrimSpace(body) == "" {
				continue
			}
			it := Item{ID: NewID("i_"), ThreadID: threadID, Body: body, CreatedAt: now, UpdatedAt: now, SortOrder: next}
			if place != nil && place.BatchID != "" {
				it.BatchID = place.BatchID
				it.SectionID = place.SectionID
			}
			if _, err := tx.Exec(`INSERT INTO items(id, thread_id, batch_id, section_id, sort_order, body, progress,
				origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at)
				VALUES(?, ?, ?, ?, ?, ?, '', '', '', 0, '', ?, ?)`,
				it.ID, it.ThreadID, nullIfEmpty(it.BatchID), nullIfEmpty(it.SectionID), it.SortOrder, it.Body, it.CreatedAt, it.UpdatedAt); err != nil {
				return err
			}
			out = append(out, it)
			next += 10
		}
		return touchTx(tx, thread.ID)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func nullIfEmpty(s string) interface{} {
	if s == "" {
		return nil
	}
	return s
}

// GetItem loads one item.
func (s *Store) GetItem(id string) (Item, error) {
	row := s.db.QueryRow(`SELECT id, thread_id, batch_id, section_id, sort_order, body, progress,
		origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at FROM items WHERE id=?`, id)
	it, err := scanItem(row)
	if isNoRows(err) {
		return it, ErrNotFound
	}
	return it, err
}

// UpdateItem changes the body or progress of an item.
func (s *Store) UpdateItem(id string, body, progress *string) (Item, error) {
	it, err := s.GetItem(id)
	if err != nil {
		return it, err
	}
	if it.BatchID != "" {
		b, err := s.GetBatch(it.BatchID)
		if err != nil {
			return it, err
		}
		if b.Status != "draft" && body != nil {
			return it, fmt.Errorf("%w: 已发送批次的条目不能修改正文", ErrConflict)
		}
	}
	if body != nil {
		it.Body = strings.TrimRight(*body, "\n")
		if strings.TrimSpace(it.Body) == "" {
			return it, fmt.Errorf("%w: 条目内容不能为空", ErrInvalid)
		}
	}
	if progress != nil {
		switch *progress {
		case "pending", "in_progress", "done":
			it.Progress = *progress
		default:
			return it, fmt.Errorf("%w: 状态无效", ErrInvalid)
		}
	}
	it.UpdatedAt = Now()
	s.pushSnapshot(it.ThreadID)
	if _, err := s.db.Exec("UPDATE items SET body=?, progress=?, updated_at=? WHERE id=?", it.Body, it.Progress, it.UpdatedAt, it.ID); err != nil {
		return it, err
	}
	_ = s.TouchThread(it.ThreadID)
	return it, nil
}

// SetProgress updates several items at once.
func (s *Store) SetProgress(ids []string, progress string) error {
	switch progress {
	case "pending", "in_progress", "done":
	default:
		return fmt.Errorf("%w: 状态无效", ErrInvalid)
	}
	if len(ids) == 0 {
		return nil
	}
	threadID := ""
	if err := s.db.QueryRow("SELECT thread_id FROM items WHERE id=?", ids[0]).Scan(&threadID); err != nil {
		return err
	}
	s.pushSnapshot(threadID)
	err := s.Transaction(func(tx *sql.Tx) error {
		for _, id := range ids {
			var tid string
			if err := tx.QueryRow("SELECT thread_id FROM items WHERE id=?", id).Scan(&tid); err != nil {
				return err
			}
			threadID = tid
			if _, err := tx.Exec("UPDATE items SET progress=?, updated_at=? WHERE id=?", progress, Now(), id); err != nil {
				return err
			}
		}
		return touchTx(tx, threadID)
	})
	return err
}

// DeleteItem removes one item.
func (s *Store) DeleteItem(id string) error {
	it, err := s.GetItem(id)
	if err != nil {
		return err
	}
	if it.BatchID != "" {
		b, err := s.GetBatch(it.BatchID)
		if err != nil {
			return err
		}
		if b.Status != "draft" {
			return fmt.Errorf("%w: 已发送的条目不能删除", ErrConflict)
		}
	}
	s.pushSnapshot(it.ThreadID)
	err = s.Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM items WHERE id=?", id); err != nil {
			return err
		}
		return touchTx(tx, it.ThreadID)
	})
	return err
}

// PullItem copies a sent item into the inbox with a rework reason.
func (s *Store) PullItem(id, reason string) (Item, error) {
	src, err := s.GetItem(id)
	if err != nil {
		return Item{}, err
	}
	if src.BatchID == "" {
		return Item{}, fmt.Errorf("%w: 只能从已发送批次拖出条目", ErrInvalid)
	}
	b, err := s.GetBatch(src.BatchID)
	if err != nil {
		return Item{}, err
	}
	if b.Status != "sent" {
		return Item{}, fmt.Errorf("%w: 只能从已发送批次拖出条目", ErrInvalid)
	}
	switch reason {
	case "not-implemented", "bugfix", "related":
	default:
		return Item{}, fmt.Errorf("%w: 拖出原因无效", ErrInvalid)
	}
	// Position of the item inside the batch, counting ungrouped items first.
	var batchItems []string
	rows, err := s.db.Query(`SELECT id FROM items WHERE batch_id=? ORDER BY
		CASE WHEN section_id IS NULL OR section_id='' THEN 0 ELSE 1 END,
		(SELECT sort_order FROM sections se WHERE se.id = items.section_id) , sort_order, rowid`, b.ID)
	if err != nil {
		return Item{}, err
	}
	for rows.Next() {
		var iid string
		if err := rows.Scan(&iid); err != nil {
			rows.Close()
			return Item{}, err
		}
		batchItems = append(batchItems, iid)
	}
	rows.Close()
	index := 0
	for i, iid := range batchItems {
		if iid == src.ID {
			index = i + 1
			break
		}
	}
	now := Now()
	var created Item
	s.pushSnapshot(src.ThreadID)
	err = s.Transaction(func(tx *sql.Tx) error {
		var maxOrder sql.NullInt64
		if err := tx.QueryRow("SELECT MAX(sort_order) FROM items WHERE thread_id=? AND (batch_id IS NULL OR batch_id='')", src.ThreadID).Scan(&maxOrder); err != nil {
			return err
		}
		created = Item{
			ID: NewID("i_"), ThreadID: src.ThreadID, Body: src.Body, CreatedAt: now, UpdatedAt: now,
			SortOrder: int(maxOrder.Int64) + 10, OriginItemID: src.ID, OriginBatchID: b.ID,
			OriginIndex: index, PullReason: reason,
		}
		if _, err := tx.Exec(`INSERT INTO items(id, thread_id, batch_id, section_id, sort_order, body, progress,
			origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at)
			VALUES(?, ?, NULL, NULL, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`,
			created.ID, created.ThreadID, created.SortOrder, created.Body, created.OriginItemID,
			created.OriginBatchID, created.OriginIndex, created.PullReason, created.CreatedAt, created.UpdatedAt); err != nil {
			return err
		}
		return touchTx(tx, src.ThreadID)
	})
	if err != nil {
		return Item{}, err
	}
	return created, nil
}

// Layout is the desired arrangement of a thread's inbox and draft batches.
type Layout struct {
	Inbox   []string        `json:"inbox"`
	Batches []LayoutBatch   `json:"batches"`
}

// LayoutBatch is one draft batch arrangement.
type LayoutBatch struct {
	ID       string          `json:"id"`
	Items    []string        `json:"items"`
	Sections []LayoutSection `json:"sections"`
}

// LayoutSection is one section arrangement.
type LayoutSection struct {
	ID    string   `json:"id"`
	Items []string `json:"items"`
}

// ApplyLayout moves and reorders items in one transaction.
func (s *Store) ApplyLayout(threadID string, l Layout) error {
	s.pushSnapshot(threadID)
	err := s.Transaction(func(tx *sql.Tx) error {
		order := 10
		for _, id := range l.Inbox {
			if err := moveItem(tx, threadID, id, "", "", order); err != nil {
				return err
			}
			order += 10
		}
		for _, lb := range l.Batches {
			var status string
			if err := tx.QueryRow("SELECT status FROM batches WHERE id=? AND thread_id=?", lb.ID, threadID).Scan(&status); err != nil {
				if isNoRows(err) {
					return fmt.Errorf("%w: 批次不存在", ErrInvalid)
				}
				return err
			}
			if status != "draft" {
				return fmt.Errorf("%w: 已发送的批次不能编排", ErrConflict)
			}
			order = 10
			for _, id := range lb.Items {
				if err := moveItem(tx, threadID, id, lb.ID, "", order); err != nil {
					return err
				}
				order += 10
			}
			for i, ls := range lb.Sections {
				var secBatch string
				if err := tx.QueryRow("SELECT batch_id FROM sections WHERE id=?", ls.ID).Scan(&secBatch); err != nil {
					if isNoRows(err) {
						return fmt.Errorf("%w: Section 不存在", ErrInvalid)
					}
					return err
				}
				if secBatch != lb.ID {
					return fmt.Errorf("%w: Section 不属于该批次", ErrInvalid)
				}
				if _, err := tx.Exec("UPDATE sections SET sort_order=? WHERE id=?", (i+1)*10, ls.ID); err != nil {
					return err
				}
				order = 10
				for _, id := range ls.Items {
					if err := moveItem(tx, threadID, id, lb.ID, ls.ID, order); err != nil {
						return err
					}
					order += 10
				}
			}
		}
		return touchTx(tx, threadID)
	})
	return err
}

func moveItem(tx *sql.Tx, threadID, itemID, batchID, sectionID string, order int) error {
	res, err := tx.Exec("UPDATE items SET batch_id=?, section_id=?, sort_order=? WHERE id=? AND thread_id=?",
		nullIfEmpty(batchID), nullIfEmpty(sectionID), order, itemID, threadID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("%w: 条目不存在：%s", ErrInvalid, itemID)
	}
	return nil
}

// SearchItems looks for a keyword inside item bodies and returns each hit with
// its workspace / thread / batch context so the UI can navigate to it.
func (s *Store) SearchItems(query, threadID, workspaceID string) ([]SearchHit, error) {
	like := "%" + strings.ReplaceAll(strings.ReplaceAll(query, "%", "\\%"), "_", "\\_") + "%"
	q := `SELECT i.id, i.thread_id, i.batch_id, i.section_id, i.sort_order, i.body, i.progress,
		i.origin_item_id, i.origin_batch_id, i.origin_index, i.pull_reason, i.created_at, i.updated_at,
		t.title, t.workspace_id, w.name, COALESCE(b.title,''), COALESCE(b.status,'')
		FROM items i
		JOIN threads t ON i.thread_id=t.id
		JOIN workspaces w ON t.workspace_id=w.id
		LEFT JOIN batches b ON i.batch_id=b.id
		WHERE i.body LIKE ? ESCAPE '\' AND (t.deleted_at IS NULL OR t.deleted_at='')`
	args := []interface{}{like}
	if threadID != "" {
		q += " AND i.thread_id=?"
		args = append(args, threadID)
	} else if workspaceID != "" {
		q += " AND t.workspace_id=?"
		args = append(args, workspaceID)
	}
	q += " ORDER BY t.updated_at DESC, b.sort_order, i.sort_order LIMIT 100"
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SearchHit{}
	for rows.Next() {
		var hit SearchHit
		var batchID, sectionID sql.NullString
		err := rows.Scan(&hit.ID, &hit.ThreadID, &batchID, &sectionID, &hit.SortOrder, &hit.Body, &hit.Progress,
			&hit.OriginItemID, &hit.OriginBatchID, &hit.OriginIndex, &hit.PullReason, &hit.CreatedAt, &hit.UpdatedAt,
			&hit.ThreadTitle, &hit.WorkspaceID, &hit.WorkspaceName, &hit.BatchTitle, &hit.BatchStatus)
		if err != nil {
			return nil, err
		}
		hit.BatchID = batchID.String
		hit.SectionID = sectionID.String
		out = append(out, hit)
	}
	return out, rows.Err()
}
