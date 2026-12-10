// Package docbuild converts stored rows into protocol documents.
package docbuild

import (
	"promptforge/internal/mdproto"
	"promptforge/internal/store"
)

// Item converts one stored item.
func Item(it store.Item) *mdproto.Item {
	m := &mdproto.Item{Body: it.Body, Progress: it.Progress, RefID: it.ID}
	if it.OriginBatchID != "" {
		m.Origin = &mdproto.Origin{BatchID: it.OriginBatchID, Index: it.OriginIndex, Reason: it.PullReason}
	}
	return m
}

// Batch converts a batch detail.
func Batch(bd store.BatchDetail) *mdproto.Batch {
	b := &mdproto.Batch{
		ID:       bd.ID,
		Title:    bd.Title,
		Status:   bd.Status,
		SentAt:   bd.SentAt,
		ThreadID: bd.ThreadID,
		Intro:    bd.Intro,
	}
	for _, it := range bd.Items {
		b.Items = append(b.Items, Item(it))
	}
	for _, sd := range bd.Sections {
		sec := &mdproto.Section{Title: sd.Title}
		for _, it := range sd.Items {
			sec.Items = append(sec.Items, Item(it))
		}
		b.Sections = append(b.Sections, sec)
	}
	return b
}

// Thread converts a thread detail (without the inbox).
func Thread(d *store.ThreadDetail) *mdproto.Thread {
	th := &mdproto.Thread{ID: d.Thread.ID, Title: d.Thread.Title}
	for _, bd := range d.Batches {
		th.Batches = append(th.Batches, Batch(bd))
	}
	return th
}

// InboxAsBatch builds a pseudo batch from inbox items, used for optimisation.
func InboxAsBatch(threadID string, items []store.Item) *mdproto.Batch {
	b := &mdproto.Batch{ID: "inbox", ThreadID: threadID, Status: mdproto.StatusDraft, Title: "Inbox"}
	for _, it := range items {
		b.Items = append(b.Items, Item(it))
	}
	return b
}
