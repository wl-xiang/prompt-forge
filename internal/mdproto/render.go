package mdproto

import (
	"fmt"
	"sort"
	"strings"
)

const continuationIndent = "   "

func escapeTitle(s string) string {
	return strings.ReplaceAll(s, "-->", "-- >")
}

// HeaderLine renders the thread document header.
func HeaderLine(t *Thread) string {
	if t.ID == "" {
		return fmt.Sprintf("<!-- promptforge v%d type=thread title=%s -->", ProtocolVersion, escapeTitle(t.Title))
	}
	return fmt.Sprintf("<!-- promptforge v%d type=thread id=%s title=%s -->", ProtocolVersion, t.ID, escapeTitle(t.Title))
}

// BatchLine renders the batch comment. withThreadID adds the thread-id field
// used by standalone batch documents.
func BatchLine(b *Batch, withThreadID bool) string {
	id := ""
	if b.ID != "" {
		id = " id=" + b.ID
	}
	threadID := ""
	if withThreadID && b.ThreadID != "" {
		threadID = " thread-id=" + b.ThreadID
	}
	sent := ""
	if b.Status == StatusSent && b.SentAt != "" {
		sent = " sent=" + b.SentAt
	}
	return fmt.Sprintf("<!-- promptforge v%d type=batch%s%s title=%s status=%s%s -->",
		ProtocolVersion, id, threadID, escapeTitle(b.Title), b.Status, sent)
}

func progressMarker(p string) string {
	switch p {
	case ProgressDone:
		return "[x]"
	case ProgressInProgress:
		return "[~]"
	default:
		return "[ ]"
	}
}

func renderItem(it *Item, num int, withStatus bool) string {
	var sb strings.Builder
	fmt.Fprintf(&sb, "%d. ", num)
	if withStatus {
		sb.WriteString(progressMarker(it.Progress))
		sb.WriteString(" ")
	}
	body := it.Body
	if withStatus && it.Origin != nil && it.Origin.BatchID != "" {
		body += fmt.Sprintf(" <!-- promptforge v%d type=item origin=%s#%d reason=%s -->",
			ProtocolVersion, it.Origin.BatchID, it.Origin.Index, it.Origin.Reason)
	}
	lines := strings.Split(body, "\n")
	sb.WriteString(lines[0])
	for _, ln := range lines[1:] {
		sb.WriteString("\n")
		if ln != "" {
			sb.WriteString(continuationIndent)
			sb.WriteString(ln)
		}
	}
	return sb.String()
}

// RenderBatchContent renders intro, ungrouped items and sections of a batch.
// withStatus controls the per-item status markers.
func RenderBatchContent(b *Batch, withStatus bool) string {
	parts := make([]string, 0, len(b.Sections)+2)
	if s := strings.TrimRight(b.Intro, "\n"); strings.TrimSpace(s) != "" {
		parts = append(parts, s)
	}
	if len(b.Items) > 0 {
		lines := make([]string, 0, len(b.Items))
		for i, it := range b.Items {
			lines = append(lines, renderItem(it, i+1, withStatus))
		}
		parts = append(parts, strings.Join(lines, "\n"))
	}
	for _, sec := range b.Sections {
		if len(sec.Items) == 0 {
			continue
		}
		lines := make([]string, 0, len(sec.Items))
		for i, it := range sec.Items {
			lines = append(lines, renderItem(it, i+1, withStatus))
		}
		parts = append(parts, "# "+strings.TrimSpace(sec.Title), strings.Join(lines, "\n"))
	}
	return strings.Join(parts, "\n\n")
}

// RenderBatchBlock renders one batch inside a thread document.
func RenderBatchBlock(b *Batch) string {
	withStatus := b.Status == StatusSent
	content := RenderBatchContent(b, withStatus)
	var sb strings.Builder
	sb.WriteString(BatchLine(b, false))
	if content != "" {
		sb.WriteString("\n")
		sb.WriteString(content)
	}
	return sb.String()
}

// RenderThread renders a thread document, sorted for archive.
func RenderThread(t *Thread) string {
	sorted := SortThreadForExport(t)
	var sb strings.Builder
	sb.WriteString(HeaderLine(sorted))
	for i, b := range sorted.Batches {
		if i == 0 {
			sb.WriteString("\n")
		} else {
			sb.WriteString("\n\n---\n\n")
		}
		sb.WriteString(RenderBatchBlock(b))
	}
	sb.WriteString("\n")
	return sb.String()
}

// RenderThreads renders several threads into one file (summary export).
func RenderThreads(threads []*Thread) string {
	blocks := make([]string, 0, len(threads))
	for _, t := range threads {
		blocks = append(blocks, strings.TrimRight(RenderThread(t), "\n"))
	}
	return strings.Join(blocks, "\n\n") + "\n"
}

// RenderBatchDoc renders a standalone batch document.
func RenderBatchDoc(b *Batch) string {
	content := RenderBatchContent(b, b.Status == StatusSent)
	var sb strings.Builder
	sb.WriteString(BatchLine(b, true))
	if content != "" {
		sb.WriteString("\n")
		sb.WriteString(content)
	}
	sb.WriteString("\n")
	return sb.String()
}

// RenderPrompt renders the text that is pasted into the AI chat: intro,
// ungrouped items, sections and items, without comments or status markers.
func RenderPrompt(b *Batch) string {
	return RenderBatchContent(b, false)
}

// SortThreadForExport returns a copy of the thread whose batches and items are
// ordered the way archive files expect them: fully done batches first, then
// sent batches with work left, then drafts; inside a sent batch done items come
// first, then in progress, then pending.
func SortThreadForExport(t *Thread) *Thread {
	out := &Thread{ID: t.ID, Title: t.Title, Batches: make([]*Batch, len(t.Batches))}
	copy(out.Batches, t.Batches)

	rank := func(b *Batch) int {
		if b.Status == StatusDraft {
			return 2
		}
		if b.CountItems() == 0 {
			return 1
		}
		for _, it := range b.AllItems() {
			if it.Progress != ProgressDone {
				return 1
			}
		}
		return 0
	}

	type entry struct {
		b   *Batch
		pos int
	}
	entries := make([]entry, len(out.Batches))
	for i, b := range out.Batches {
		entries[i] = entry{b: b, pos: i}
	}
	sort.SliceStable(entries, func(i, j int) bool {
		ri, rj := rank(entries[i].b), rank(entries[j].b)
		if ri != rj {
			return ri < rj
		}
		si, sj := entries[i].b.SentAt, entries[j].b.SentAt
		if si != sj && si != "" && sj != "" {
			return si < sj
		}
		return false
	})
	for i, e := range entries {
		out.Batches[i] = sortBatchItems(e.b)
	}
	return out
}

func itemRank(p string) int {
	switch p {
	case ProgressDone:
		return 0
	case ProgressInProgress:
		return 1
	default:
		return 2
	}
}

func sortItems(items []*Item, active bool) []*Item {
	out := make([]*Item, len(items))
	copy(out, items)
	if !active {
		return out
	}
	sort.SliceStable(out, func(i, j int) bool {
		return itemRank(out[i].Progress) < itemRank(out[j].Progress)
	})
	return out
}

func sortBatchItems(b *Batch) *Batch {
	nb := &Batch{
		ID: b.ID, Title: b.Title, Status: b.Status, SentAt: b.SentAt,
		ThreadID: b.ThreadID, Intro: b.Intro, Line: b.Line,
	}
	active := b.Status == StatusSent
	nb.Items = sortItems(b.Items, active)
	nb.Sections = make([]*Section, len(b.Sections))
	for i, s := range b.Sections {
		nb.Sections[i] = &Section{Title: s.Title, Items: sortItems(s.Items, active)}
	}
	return nb
}
