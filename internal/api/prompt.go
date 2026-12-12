package api

import (
	"net/http"
	"unicode/utf8"

	"promptforge/internal/docbuild"
	"promptforge/internal/mdproto"
	"promptforge/internal/optimize"
	"promptforge/internal/store"
)

func (s *Server) loadBatch(id string) (*store.BatchDetail, error) {
	b, err := s.st.GetBatch(id)
	if err != nil {
		return nil, err
	}
	d, err := s.st.LoadThread(b.ThreadID)
	if err != nil {
		return nil, err
	}
	for i := range d.Batches {
		if d.Batches[i].ID == id {
			return &d.Batches[i], nil
		}
	}
	return nil, store.ErrNotFound
}

func batchItemCount(bd *store.BatchDetail) int {
	n := len(bd.Items)
	for _, sec := range bd.Sections {
		n += len(sec.Items)
	}
	return n
}

func promptText(bd *store.BatchDetail) string {
	return mdproto.RenderPrompt(docbuild.Batch(*bd))
}

func runeCount(s string) int { return utf8.RuneCountInString(s) }

type optimizeRequest struct {
	Modes   []string `json:"modes"`
	ItemIDs []string `json:"itemIds"`
}

func (s *Server) handleOptimizeBatch(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in optimizeRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	bd, err := s.loadBatch(p["id"])
	if err != nil {
		return err
	}
	md := docbuild.Batch(*bd)
	if len(in.ItemIDs) > 0 {
		md = filterBatch(md, in.ItemIDs)
	}
	text, err := optimize.BuildPrompt(md, in.Modes)
	if err != nil {
		return store.ErrInvalid
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"text": text, "itemCount": md.CountItems(), "charCount": runeCount(text),
	})
	return nil
}

func filterBatch(b *mdproto.Batch, ids []string) *mdproto.Batch {
	keep := map[string]bool{}
	for _, id := range ids {
		keep[id] = true
	}
	out := &mdproto.Batch{ID: b.ID, Title: b.Title, Status: b.Status, Intro: b.Intro}
	for _, it := range b.Items {
		if keep[it.RefID] {
			out.Items = append(out.Items, it)
		}
	}
	for _, sec := range b.Sections {
		ns := &mdproto.Section{Title: sec.Title}
		for _, it := range sec.Items {
			if keep[it.RefID] {
				ns.Items = append(ns.Items, it)
			}
		}
		if len(ns.Items) > 0 {
			out.Sections = append(out.Sections, ns)
		}
	}
	return out
}

type selectionOptimizeRequest struct {
	ThreadID string   `json:"threadId"`
	ItemIDs  []string `json:"itemIds"`
	Modes    []string `json:"modes"`
}

func (s *Server) handleOptimizeSelection(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in selectionOptimizeRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if len(in.ItemIDs) == 0 {
		return store.ErrInvalid
	}
	d, err := s.st.LoadThread(in.ThreadID)
	if err != nil {
		return err
	}
	index := map[string]store.Item{}
	for _, it := range d.Inbox {
		index[it.ID] = it
	}
	for _, bd := range d.Batches {
		for _, it := range bd.Items {
			index[it.ID] = it
		}
		for _, sec := range bd.Sections {
			for _, it := range sec.Items {
				index[it.ID] = it
			}
		}
	}
	var items []store.Item
	for _, id := range in.ItemIDs {
		if it, ok := index[id]; ok {
			items = append(items, it)
		}
	}
	if len(items) == 0 {
		return store.ErrInvalid
	}
	text, err := optimize.BuildPrompt(docbuild.InboxAsBatch(in.ThreadID, items), in.Modes)
	if err != nil {
		return store.ErrInvalid
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"text": text, "itemCount": len(items), "charCount": runeCount(text),
	})
	return nil
}

type textOptimizeRequest struct {
	Text  string   `json:"text"`
	Modes []string `json:"modes"`
}

// handleOptimizeText builds an optimisation prompt for free-form text that is
// still being written in the inbox composer; nothing is persisted.
func (s *Server) handleOptimizeText(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	var in textOptimizeRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	text, err := optimize.BuildTextPrompt(in.Text, in.Modes)
	if err != nil {
		return store.ErrInvalid
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"text": text, "charCount": runeCount(text),
	})
	return nil
}

type diffRequest struct {
	Text string `json:"text"`
}

func (s *Server) handleOptimizeDiff(w http.ResponseWriter, r *http.Request, p map[string]string) error {
	var in diffRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	bd, err := s.loadBatch(p["id"])
	if err != nil {
		return err
	}
	var current []*mdproto.Item
	var ids []string
	for _, it := range bd.Items {
		current = append(current, docbuild.Item(it))
		ids = append(ids, it.ID)
	}
	for _, sec := range bd.Sections {
		for _, it := range sec.Items {
			current = append(current, docbuild.Item(it))
			ids = append(ids, it.ID)
		}
	}
	res, err := optimize.Parse(in.Text, current)
	if err != nil {
		return &parseFailure{msg: err.Error()}
	}
	for i := range res.Entries {
		if res.Entries[i].Number-1 < len(ids) {
			res.Entries[i].ItemID = ids[res.Entries[i].Number-1]
		}
	}
	writeJSON(w, http.StatusOK, res)
	return nil
}

// parseFailure is reported to the user as a 400 with a readable message.
type parseFailure struct{ msg string }

func (e *parseFailure) Error() string { return e.msg }

func (e *parseFailure) Unwrap() error { return store.ErrInvalid }
