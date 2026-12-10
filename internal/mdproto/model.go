// Package mdproto implements the PromptForge Markdown file protocol.
//
// The format is defined in docs/04-Markdown文件协议.md. The parser is written by
// hand line by line instead of using a generic Markdown library because the
// format keeps meaning in HTML comments, indented continuation lines and
// per-item status markers.
package mdproto

import "fmt"

// ProtocolVersion is the only protocol version this build understands.
const ProtocolVersion = 1

// Document types.
const (
	TypeThread = "thread"
	TypeBatch  = "batch"
)

// Batch statuses.
const (
	StatusDraft = "draft"
	StatusSent  = "sent"
)

// Item progress states. An empty progress means "not sent yet".
const (
	ProgressPending    = "pending"
	ProgressInProgress = "in_progress"
	ProgressDone       = "done"
)

// Pull reasons.
const (
	ReasonNotImplemented = "not-implemented"
	ReasonBugfix         = "bugfix"
	ReasonRelated        = "related"
)

// Origin records that an item was pulled out of a sent batch.
type Origin struct {
	BatchID string `json:"batchId"`
	Index   int    `json:"index"`
	Reason  string `json:"reason"`
}

// Item is one numbered entry of a batch.
type Item struct {
	Number   int     `json:"number"`
	Body     string  `json:"body"`
	Progress string  `json:"progress,omitempty"`
	Origin   *Origin `json:"origin,omitempty"`
	// RefID is the database id, filled in when a stored item is converted. It
	// never appears in the file format.
	RefID string `json:"-"`
}

// Section groups items inside a batch.
type Section struct {
	Title string  `json:"title"`
	Items []*Item `json:"items"`
}

// Batch is one message sent (or about to be sent) to the AI.
type Batch struct {
	ID       string     `json:"id"`
	Title    string     `json:"title"`
	Status   string     `json:"status"`
	SentAt   string     `json:"sentAt,omitempty"`
	ThreadID string     `json:"threadId,omitempty"`
	Intro    string     `json:"intro,omitempty"`
	Items    []*Item    `json:"items"`
	Sections []*Section `json:"sections"`
	Line     int        `json:"-"`
}

// Thread is one document: a sequence of batches.
type Thread struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Batches []*Batch `json:"batches"`
	Line    int      `json:"-"`
}

// Warning reports a line that was ignored during import.
type Warning struct {
	Line    int    `json:"line"`
	Message string `json:"message"`
}

// Document is the parsed result of one file.
type Document struct {
	Type     string    `json:"type"`
	Version  int       `json:"version"`
	Threads  []*Thread `json:"threads"`
	Warnings []Warning `json:"warnings"`
}

// ParseError carries the line number of a fatal format error.
type ParseError struct {
	Line    int
	Message string
}

func (e *ParseError) Error() string {
	return fmt.Sprintf("第 %d 行：%s", e.Line, e.Message)
}

func parseErrorf(line int, format string, args ...interface{}) error {
	return &ParseError{Line: line, Message: fmt.Sprintf(format, args...)}
}

// CountItems returns the number of items in the batch, including sections.
func (b *Batch) CountItems() int {
	n := len(b.Items)
	for _, s := range b.Sections {
		n += len(s.Items)
	}
	return n
}

// AllItems returns ungrouped items followed by items of every section, in
// document order. This is the order used by origin indexes and by merging.
func (b *Batch) AllItems() []*Item {
	out := make([]*Item, 0, b.CountItems())
	out = append(out, b.Items...)
	for _, s := range b.Sections {
		out = append(out, s.Items...)
	}
	return out
}
