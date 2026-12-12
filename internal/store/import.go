package store

import (
	"database/sql"
	"fmt"
	"strings"

	"promptforge/internal/mdproto"
)

// ImportRequest describes one import operation.
type ImportRequest struct {
	Doc            *mdproto.Document
	// TargetThreadID is used for batch documents.
	TargetThreadID string
	// WorkspaceID is where new threads are created.
	WorkspaceID string
	// BatchStatus is "draft" or "sent" when importing a batch document.
	BatchStatus string
	// FallbackTitle is used when the document has no title (file name).
	FallbackTitle string
}

// ImportResult reports what an import changed.
type ImportResult struct {
	CreatedThreads int               `json:"createdThreads"`
	CreatedBatches int               `json:"createdBatches"`
	AppendedItems  int               `json:"appendedItems"`
	UpdatedItems   int               `json:"updatedItems"`
	UnchangedItems int               `json:"unchangedItems"`
	ChangedItems   []string          `json:"changedItems"`
	MissingItems   []string          `json:"missingItems"`
	Warnings       []mdproto.Warning `json:"warnings"`
	Notes          []string          `json:"notes"`
	ThreadID       string            `json:"threadId"`
}

// ImportDocument applies a parsed document. Everything happens inside a single
// transaction: a failure leaves the database untouched.
func (s *Store) ImportDocument(req ImportRequest) (*ImportResult, error) {
	if req.Doc == nil {
		return nil, fmt.Errorf("%w: 没有可导入的内容", ErrInvalid)
	}
	res := &ImportResult{ChangedItems: []string{}, MissingItems: []string{}, Warnings: req.Doc.Warnings, Notes: []string{}}
	if res.Warnings == nil {
		res.Warnings = []mdproto.Warning{}
	}

	if req.Doc.Type == mdproto.TypeBatch {
		if len(req.Doc.Threads) != 1 || len(req.Doc.Threads[0].Batches) == 0 {
			return nil, fmt.Errorf("%w: 文档中没有批次", ErrInvalid)
		}
		if req.TargetThreadID == "" {
			return nil, fmt.Errorf("%w: 需要指定目标 Thread", ErrInvalid)
		}
	} else {
		if req.WorkspaceID == "" {
			ws, err := s.ListWorkspaces()
			if err != nil {
				return nil, err
			}
			if len(ws) == 0 {
				return nil, fmt.Errorf("%w: 没有可用的 Workspace", ErrInvalid)
			}
			req.WorkspaceID = ws[0].ID
		}
	}

	err := s.Transaction(func(tx *sql.Tx) error {
		if req.Doc.Type == mdproto.TypeBatch {
			pb := req.Doc.Threads[0].Batches[0]
			if pb.ThreadID != "" && pb.ThreadID != req.TargetThreadID {
				res.Notes = append(res.Notes, "批次信息中的 thread-id 与目标 Thread 不同，已按目标 Thread 导入")
			}
			if err := s.importBatchDoc(tx, req, pb, res); err != nil {
				return err
			}
			return nil
		}
		for _, pt := range req.Doc.Threads {
			if err := s.importThread(tx, req, pt, res); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if req.Doc.Type == mdproto.TypeThread && res.ThreadID != "" {
		_ = s.TouchThread(res.ThreadID)
	}
	return res, nil
}

func (s *Store) importThread(tx *sql.Tx, req ImportRequest, pt *mdproto.Thread, res *ImportResult) error {
	var existingID, deleted string
	if pt.ID != "" {
		err := tx.QueryRow("SELECT id, COALESCE(deleted_at,'') FROM threads WHERE id=?", pt.ID).Scan(&existingID, &deleted)
		if err != nil && !isNoRows(err) {
			return err
		}
	}
	if existingID != "" && deleted == "" {
		res.ThreadID = existingID
		for _, pb := range pt.Batches {
			if err := s.importBatchIntoThread(tx, existingID, pb, "", res, false); err != nil {
				return err
			}
		}
		return nil
	}

	title := strings.TrimSpace(pt.Title)
	if title == "" {
		title = strings.TrimSpace(req.FallbackTitle)
	}
	if title == "" {
		title = "Imported Thread"
	}
	now := Now()
	id := pt.ID
	if id == "" || existingID != "" {
		id = NewID("t_")
	}
	var maxOrder sql.NullInt64
	if err := tx.QueryRow("SELECT MAX(sort_order) FROM threads WHERE workspace_id=?", req.WorkspaceID).Scan(&maxOrder); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO threads(id, workspace_id, title, note, archived, export_dir, export_file, auto_export, sort_order, created_at, updated_at)
		VALUES(?, ?, ?, '', 0, '', '', 0, ?, ?, ?)`, id, req.WorkspaceID, title, int(maxOrder.Int64)+1, now, now); err != nil {
		return err
	}
	res.CreatedThreads++
	res.ThreadID = id
	if deleted != "" {
		res.Notes = append(res.Notes, "同 ID 的 Thread 已在回收站中，已另建新的 Thread")
	}
	for _, pb := range pt.Batches {
		if err := s.importBatchIntoThread(tx, id, pb, "", res, true); err != nil {
			return err
		}
	}
	return nil
}

// importBatchIntoThread merges a parsed batch into a thread. When forcedStatus
// is set the batch is created with that status (batch import flow).
func (s *Store) importBatchIntoThread(tx *sql.Tx, threadID string, pb *mdproto.Batch, forcedStatus string, res *ImportResult, newThread bool) error {
	if pb.ID != "" {
		var existingThread string
		err := tx.QueryRow("SELECT thread_id FROM batches WHERE id=?", pb.ID).Scan(&existingThread)
		if err != nil && !isNoRows(err) {
			return err
		}
		if existingThread == threadID {
			return s.mergeBatch(tx, threadID, pb, res)
		}
		if existingThread != "" && existingThread != threadID {
			// The same batch id lives in another thread: create a fresh one.
			pb.ID = ""
			res.Notes = append(res.Notes, fmt.Sprintf("批次 %s 已存在于其他 Thread，已新建批次", pb.ID))
		}
	}
	status := pb.Status
	if forcedStatus != "" {
		status = forcedStatus
	}
	if status == "" {
		status = mdproto.StatusSent
	}
	sentAt := pb.SentAt
	if status == mdproto.StatusSent && sentAt == "" && !newThread {
		sentAt = NowSent()
	}
	title := strings.TrimSpace(pb.Title)
	if title == "" {
		var err error
		if title, err = batchTitle(tx, threadID, nameFormatTx(tx)); err != nil {
			return err
		}
	}
	var maxOrder sql.NullInt64
	if err := tx.QueryRow("SELECT MAX(sort_order) FROM batches WHERE thread_id=?", threadID).Scan(&maxOrder); err != nil {
		return err
	}
	id := pb.ID
	if id == "" {
		id = NewID("b_")
	}
	intro := pb.Intro
	if _, err := tx.Exec("INSERT INTO batches(id, thread_id, title, status, sent_at, intro, sort_order) VALUES(?, ?, ?, ?, ?, ?, ?)",
		id, threadID, title, status, sentAt, intro, int(maxOrder.Int64)+1); err != nil {
		return err
	}
	res.CreatedBatches++

	inserted := []string{}
	order := 10
	for _, it := range pb.Items {
		nid, err := insertParsedItem(tx, threadID, id, "", order, it, status)
		if err != nil {
			return err
		}
		inserted = append(inserted, nid)
		order += 10
		res.AppendedItems++
	}
	secOrder := 10
	for _, sec := range pb.Sections {
		if len(sec.Items) == 0 {
			continue
		}
		secID := NewID("s_")
		if _, err := tx.Exec("INSERT INTO sections(id, batch_id, title, sort_order) VALUES(?, ?, ?, ?)", secID, id, sec.Title, secOrder); err != nil {
			return err
		}
		secOrder += 10
		order = 10
		for _, it := range sec.Items {
			nid, err := insertParsedItem(tx, threadID, id, secID, order, it, status)
			if err != nil {
				return err
			}
			inserted = append(inserted, nid)
			order += 10
			res.AppendedItems++
		}
	}
	return resolveOrigins(tx, threadID, inserted)
}

func insertParsedItem(tx *sql.Tx, threadID, batchID, sectionID string, order int, it *mdproto.Item, status string) (string, error) {
	progress := ""
	originBatch := ""
	originIndex := 0
	reason := ""
	if status == mdproto.StatusSent {
		progress = it.Progress
		if progress == "" {
			progress = mdproto.ProgressPending
		}
		if it.Origin != nil {
			originBatch = it.Origin.BatchID
			originIndex = it.Origin.Index
			reason = it.Origin.Reason
		}
	}
	id := NewID("i_")
	now := Now()
	_, err := tx.Exec(`INSERT INTO items(id, thread_id, batch_id, section_id, sort_order, body, progress,
		origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
		id, threadID, nullIfEmpty(batchID), nullIfEmpty(sectionID), order, it.Body, progress, originBatch, originIndex, reason, now, now)
	return id, err
}

// resolveOrigins links pulled items back to the item they came from.
func resolveOrigins(tx *sql.Tx, threadID string, itemIDs []string) error {
	for _, id := range itemIDs {
		var originBatch string
		var originIndex int
		if err := tx.QueryRow("SELECT origin_batch_id, origin_index FROM items WHERE id=?", id).Scan(&originBatch, &originIndex); err != nil {
			return err
		}
		if originBatch == "" || originIndex <= 0 {
			continue
		}
		var target string
		err := tx.QueryRow(`SELECT id FROM items WHERE batch_id=? ORDER BY
			CASE WHEN section_id IS NULL OR section_id='' THEN 0 ELSE 1 END,
			(SELECT sort_order FROM sections se WHERE se.id = items.section_id), sort_order, rowid
			LIMIT 1 OFFSET ?`, originBatch, originIndex-1).Scan(&target)
		if err != nil && !isNoRows(err) {
			return err
		}
		if target != "" {
			if _, err := tx.Exec("UPDATE items SET origin_item_id=? WHERE id=?", target, id); err != nil {
				return err
			}
		}
	}
	return nil
}

type parsedItemRef struct {
	it      *mdproto.Item
	section string
}

func flattenParsed(pb *mdproto.Batch) []parsedItemRef {
	out := make([]parsedItemRef, 0, pb.CountItems())
	for _, it := range pb.Items {
		out = append(out, parsedItemRef{it: it})
	}
	for _, sec := range pb.Sections {
		for _, it := range sec.Items {
			out = append(out, parsedItemRef{it: it, section: sec.Title})
		}
	}
	return out
}

// mergeBatch applies the file onto an existing batch: items pair up by order,
// extra items are appended, missing items are reported but kept.
func (s *Store) mergeBatch(tx *sql.Tx, threadID string, pb *mdproto.Batch, res *ImportResult) error {
	var batchID, status string
	var existingThread string
	if err := tx.QueryRow("SELECT id, thread_id, status FROM batches WHERE id=?", pb.ID).Scan(&batchID, &existingThread, &status); err != nil {
		return err
	}
	if existingThread != threadID {
		return fmt.Errorf("%w: 批次不属于该 Thread", ErrInvalid)
	}
	rows, err := tx.Query(`SELECT id, body, progress FROM items WHERE batch_id=? ORDER BY
		CASE WHEN section_id IS NULL OR section_id='' THEN 0 ELSE 1 END,
		(SELECT sort_order FROM sections se WHERE se.id = items.section_id), sort_order, rowid`, batchID)
	if err != nil {
		return err
	}
	type existing struct {
		id       string
		body     string
		progress string
	}
	var current []existing
	for rows.Next() {
		var e existing
		if err := rows.Scan(&e.id, &e.body, &e.progress); err != nil {
			rows.Close()
			return err
		}
		current = append(current, e)
	}
	rows.Close()

	parsed := flattenParsed(pb)
	n := len(parsed)
	if len(current) < n {
		n = len(current)
	}
	for i := 0; i < n; i++ {
		cur := current[i]
		p := parsed[i].it
		newProgress := cur.progress
		if status == mdproto.StatusSent {
			newProgress = p.Progress
			if newProgress == "" {
				newProgress = mdproto.ProgressPending
			}
		}
		if cur.body == p.Body && cur.progress == newProgress {
			res.UnchangedItems++
			continue
		}
		res.UpdatedItems++
		if cur.body != p.Body {
			res.ChangedItems = append(res.ChangedItems, fmt.Sprintf("%s#%d", pb.Title, i+1))
		}
		if _, err := tx.Exec("UPDATE items SET body=?, progress=?, updated_at=? WHERE id=?", p.Body, newProgress, Now(), cur.id); err != nil {
			return err
		}
	}

	// Extra items in the file are appended to their container.
	var inserted []string
	sectionOrder := 0.0
	for i := n; i < len(parsed); i++ {
		ref := parsed[i]
		sectionID := ""
		if ref.section != "" {
			var sid string
			err := tx.QueryRow("SELECT id FROM sections WHERE batch_id=? AND title=? ORDER BY sort_order LIMIT 1", batchID, ref.section).Scan(&sid)
			if err != nil && !isNoRows(err) {
				return err
			}
			if sid == "" {
				sid = NewID("s_")
				sectionOrder++
				if _, err := tx.Exec("INSERT INTO sections(id, batch_id, title, sort_order) VALUES(?, ?, ?, ?)",
					sid, batchID, ref.section, int(sectionOrder)*10+1000); err != nil {
					return err
				}
			}
			sectionID = sid
		}
		var maxOrder sql.NullInt64
		var q string
		if sectionID == "" {
			q = "SELECT MAX(sort_order) FROM items WHERE batch_id=? AND (section_id IS NULL OR section_id='')"
		} else {
			q = "SELECT MAX(sort_order) FROM items WHERE section_id=?"
		}
		arg := batchID
		if sectionID != "" {
			arg = sectionID
		}
		if err := tx.QueryRow(q, arg).Scan(&maxOrder); err != nil {
			return err
		}
		nid, err := insertParsedItem(tx, threadID, batchID, sectionID, int(maxOrder.Int64)+10, ref.it, status)
		if err != nil {
			return err
		}
		inserted = append(inserted, nid)
		res.AppendedItems++
	}
	if len(current) > len(parsed) {
		for i := len(parsed); i < len(current); i++ {
			res.MissingItems = append(res.MissingItems, fmt.Sprintf("%s#%d", pb.Title, i+1))
		}
	}
	return resolveOrigins(tx, threadID, inserted)
}

func (s *Store) importBatchDoc(tx *sql.Tx, req ImportRequest, pb *mdproto.Batch, res *ImportResult) error {
	var exists string
	if pb.ID != "" {
		if err := tx.QueryRow("SELECT thread_id FROM batches WHERE id=?", pb.ID).Scan(&exists); err != nil && !isNoRows(err) {
			return err
		}
	}
	if exists == req.TargetThreadID {
		res.Notes = append(res.Notes, "批次 ID 已存在，已合并到已有批次")
		if err := s.mergeBatch(tx, req.TargetThreadID, pb, res); err != nil {
			return err
		}
		res.ThreadID = req.TargetThreadID
		return nil
	}
	status := req.BatchStatus
	if status == "" {
		status = mdproto.StatusDraft
	}
	copyBatch := *pb
	if err := s.importBatchIntoThread(tx, req.TargetThreadID, &copyBatch, status, res, true); err != nil {
		return err
	}
	res.ThreadID = req.TargetThreadID
	return nil
}
