package mdproto

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func loadSample(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatalf("read %s: %v", name, err)
	}
	return string(b)
}

func countSections(doc *Document) int {
	n := 0
	for _, th := range doc.Threads {
		for _, b := range th.Batches {
			n += len(b.Sections)
		}
	}
	return n
}

func countItems(doc *Document) int {
	n := 0
	for _, th := range doc.Threads {
		for _, b := range th.Batches {
			n += b.CountItems()
		}
	}
	return n
}

func countBatches(doc *Document) int {
	n := 0
	for _, th := range doc.Threads {
		n += len(th.Batches)
	}
	return n
}

// TestSamplesMatchProtocolTable checks the structure of the five sample
// documents shipped in testdata (copies of design/prompt-examples).
//
// Note: the table in docs/04-Markdown文件协议.md section 7.1 no longer matches
// the sample files themselves — it lists example1 as one batch and example2 as
// two batches of seven items, while the files contain the opposite. The files
// are treated as the source of truth here; the counts below were verified by
// reading them line by line.
func TestSamplesMatchProtocolTable(t *testing.T) {
	cases := []struct {
		file     string
		batches  int
		sections int
		items    int
	}{
		{"example1.md", 2, 0, 7},
		{"example2.md", 1, 0, 5},
		{"example3.md", 8, 8, 35},
		{"example4.md", 1, 3, 9},
		{"example5.md", 1, 0, 6},
	}
	for _, c := range cases {
		doc, err := Parse(loadSample(t, c.file), TypeThread)
		if err != nil {
			t.Fatalf("%s: parse error: %v", c.file, err)
		}
		if got := countBatches(doc); got != c.batches {
			t.Errorf("%s: batches = %d, want %d", c.file, got, c.batches)
		}
		if got := countSections(doc); got != c.sections {
			t.Errorf("%s: sections = %d, want %d", c.file, got, c.sections)
		}
		if got := countItems(doc); got != c.items {
			t.Errorf("%s: items = %d, want %d", c.file, got, c.items)
		}
		if len(doc.Warnings) != 0 {
			t.Errorf("%s: unexpected warnings: %+v", c.file, doc.Warnings)
		}
	}
}

// TestSamplesRoundTrip checks that rendering a parsed document and parsing the
// result again yields the same thread content.
func TestSamplesRoundTrip(t *testing.T) {
	for _, name := range []string{"example1.md", "example2.md", "example3.md", "example4.md", "example5.md"} {
		doc, err := Parse(loadSample(t, name), TypeThread)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if len(doc.Threads) != 1 {
			t.Fatalf("%s: threads = %d", name, len(doc.Threads))
		}
		first := RenderThread(doc.Threads[0])
		again, err := Parse(first, TypeThread)
		if err != nil {
			t.Fatalf("%s: reparse: %v\n%s", name, err, first)
		}
		second := RenderThread(again.Threads[0])
		if first != second {
			t.Fatalf("%s: render is not stable\n--- first ---\n%s\n--- second ---\n%s", name, first, second)
		}
	}
}

// TestSampleBodyPreserved checks that the plain text of every item survives a
// round trip, independent of ordering.
func TestSampleBodyPreserved(t *testing.T) {
	for _, name := range []string{"example1.md", "example2.md", "example3.md", "example4.md", "example5.md"} {
		doc, _ := Parse(loadSample(t, name), TypeThread)
		first := allBodies(doc)
		again, err := Parse(RenderThread(doc.Threads[0]), TypeThread)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		second := allBodies(again)
		if strings.Join(first, "\x00") != strings.Join(second, "\x00") {
			t.Fatalf("%s: bodies changed on round trip", name)
		}
	}
}

func allBodies(doc *Document) []string {
	var out []string
	for _, th := range doc.Threads {
		for _, b := range th.Batches {
			for _, it := range b.AllItems() {
				out = append(out, it.Body)
			}
		}
	}
	return out
}

// TestT1StatusAndOriginRoundTrip covers T1.
func TestT1StatusAndOriginRoundTrip(t *testing.T) {
	src := `<!-- promptforge v1 type=thread id=t_abc123 title=样例 -->
<!-- promptforge v1 type=batch id=b_a1 title=batch_12-04_21:30 status=sent sent=2026-12-04T21:30 -->
1. [x] 查看头像开关，默认开
2. [~] 版权提示文字后面的图标高度偏高

# 查看界面

1. [ ] 气泡长度需要动态变化 <!-- promptforge v1 type=item origin=b_a1#2 reason=bugfix -->

---

<!-- promptforge v1 type=batch id=b_b2 title=batch_12-05_09:00 status=draft -->
1. 新增同步按钮
`
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	th := doc.Threads[0]
	if th.ID != "t_abc123" || th.Title != "样例" {
		t.Fatalf("thread header lost: %+v", th)
	}
	if len(th.Batches) != 2 {
		t.Fatalf("batches = %d", len(th.Batches))
	}
	sec := th.Batches[0].Sections[0]
	if sec.Items[0].Origin == nil || sec.Items[0].Origin.BatchID != "b_a1" || sec.Items[0].Origin.Index != 2 || sec.Items[0].Origin.Reason != ReasonBugfix {
		t.Fatalf("origin lost: %+v", sec.Items[0].Origin)
	}
	if th.Batches[0].Items[1].Progress != ProgressInProgress {
		t.Fatalf("progress lost: %+v", th.Batches[0].Items[1])
	}
	out := RenderThread(th)
	// The export sorts done items first; this file is already ordered that way.
	if out != src {
		t.Fatalf("round trip differs\n--- got ---\n%s\n--- want ---\n%s", out, src)
	}
}

// TestT2DuplicateSections covers T2.
func TestT2DuplicateSections(t *testing.T) {
	src := "<!-- promptforge v1 type=batch title=b status=sent -->\n# 同名\n\n1. [ ] 甲\n\n# 同名\n\n1. [ ] 乙\n"
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	b := doc.Threads[0].Batches[0]
	if len(b.Sections) != 2 {
		t.Fatalf("sections = %d, want 2", len(b.Sections))
	}
	if b.CountItems() != 2 {
		t.Fatalf("items = %d", b.CountItems())
	}
}

// TestT3CodeBlockIgnoresMarkup covers T3.
func TestT3CodeBlockIgnoresMarkup(t *testing.T) {
	src := "<!-- promptforge v1 type=batch title=b status=sent -->\n1. [ ] 修改脚本：\n\n   ```bash\n   ---\n   # 标题\n   1. 条目\n   ```\n2. [ ] 第二条\n"
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	b := doc.Threads[0].Batches[0]
	if b.CountItems() != 2 {
		t.Fatalf("items = %d, want 2", b.CountItems())
	}
	body := b.Items[0].Body
	for _, want := range []string{"```bash", "---", "# 标题", "1. 条目"} {
		if !strings.Contains(body, want) {
			t.Fatalf("body missing %q:\n%s", want, body)
		}
	}
}

// TestT4IndentedNumberIsContinuation covers T4.
func TestT4IndentedNumberIsContinuation(t *testing.T) {
	src := "1. 第一行\n   1. 这是续行\n2. 第二条\n"
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	b := doc.Threads[0].Batches[0]
	if b.CountItems() != 2 {
		t.Fatalf("items = %d, want 2", b.CountItems())
	}
	if b.Items[0].Body != "第一行\n1. 这是续行" {
		t.Fatalf("body = %q", b.Items[0].Body)
	}
}

// TestT5AlternativeDelimiters covers T5.
func TestT5AlternativeDelimiters(t *testing.T) {
	src := "1、第一条\n2) 第二条\n3. 第三条\n"
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	b := doc.Threads[0].Batches[0]
	if b.CountItems() != 3 {
		t.Fatalf("items = %d, want 3", b.CountItems())
	}
}

// TestT6CRLFAndTrailingSpaces covers T6.
func TestT6CRLFAndTrailingSpaces(t *testing.T) {
	src := "1. 第一条   \r\n2. 第二条\t\r\n"
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	b := doc.Threads[0].Batches[0]
	for _, it := range b.Items {
		if strings.ContainsAny(it.Body, "\r \t") {
			t.Fatalf("body not normalised: %q", it.Body)
		}
	}
}

// TestT7VersionRejected covers T7.
func TestT7VersionRejected(t *testing.T) {
	_, err := Parse("<!-- promptforge v2 type=thread id=t_1 title=x -->\n1. 甲\n", TypeThread)
	if err == nil {
		t.Fatal("expected version error")
	}
	pe, ok := err.(*ParseError)
	if !ok || pe.Line != 1 || !strings.Contains(pe.Message, "v2") {
		t.Fatalf("unexpected error: %v", err)
	}
}

// TestT8BrokenHeader covers T8.
func TestT8BrokenHeader(t *testing.T) {
	cases := []string{
		"<!-- promptforge type=thread title=x -->\n1. 甲\n",
		"<!-- promptforge v1 title=x -->\n1. 甲\n",
		"<!-- promptforge v1 type=thread id=t_1 title=x\n1. 甲\n",
	}
	for _, src := range cases {
		if _, err := Parse(src, TypeThread); err == nil {
			t.Fatalf("expected error for %q", src)
		} else if pe, ok := err.(*ParseError); !ok || pe.Line != 1 {
			t.Fatalf("expected line 1 error, got %v", err)
		}
	}
}

// TestT9BatchDocWithTwoBatches covers T9.
func TestT9BatchDocWithTwoBatches(t *testing.T) {
	cases := []string{
		"<!-- promptforge v1 type=batch id=b1 title=x status=draft -->\n1. 甲\n---\n1. 乙\n",
		"<!-- promptforge v1 type=batch id=b1 title=x status=draft -->\n1. 甲\n<!-- promptforge v1 type=batch id=b2 title=y status=draft -->\n1. 乙\n",
	}
	for _, src := range cases {
		if _, err := Parse(src, TypeBatch); err == nil {
			t.Fatalf("expected error for %q", src)
		}
	}
}

// TestT10FallbackType covers T10.
func TestT10FallbackType(t *testing.T) {
	src := "1. 甲\n2. 乙\n"
	doc, err := Parse(src, TypeBatch)
	if err != nil {
		t.Fatalf("parse batch: %v", err)
	}
	if doc.Type != TypeBatch {
		t.Fatalf("type = %s", doc.Type)
	}
	doc, err = Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse thread: %v", err)
	}
	if doc.Type != TypeThread || countBatches(doc) != 1 {
		t.Fatalf("unexpected: %+v", doc)
	}
}

// TestT11StatusUpdate covers T11 at parser level: status markers are read back.
func TestT11StatusUpdate(t *testing.T) {
	src := "<!-- promptforge v1 type=batch id=b1 title=x status=sent sent=2026-12-04T21:30 -->\n1. [x] 甲\n2. [ ] 乙\n"
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	b := doc.Threads[0].Batches[0]
	if b.Items[0].Progress != ProgressDone || b.Items[1].Progress != ProgressPending {
		t.Fatalf("status read wrong: %+v", b.Items)
	}
}

// TestT6MultiLineAndBlankPreserved covers multi-line bodies with blank lines.
func TestMultiLineBodyPreserved(t *testing.T) {
	src := "1. 第一行\n\n   第二段\n\n   第三段\n2. 第二条\n"
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	body := doc.Threads[0].Batches[0].Items[0].Body
	want := "第一行\n\n第二段\n\n第三段"
	if body != want {
		t.Fatalf("body = %q, want %q", body, want)
	}
}

// TestPromptText checks the text pasted into the AI chat.
func TestPromptText(t *testing.T) {
	src := `<!-- promptforge v1 type=batch id=b1 title=x status=sent sent=2026-12-04T21:30 -->
系统中存在两个问题需要修复：

1. [x] 版权说明文本中，后面的 tooltip 图标高度位置比左侧文字要高，请降低它的高度
2. [ ] 查看页的设置弹窗中，下拉菜单的样式过于普通，请添加跟系统一致的样式

# 全局

1. [ ] 这个网页工具的名称需要统一为“政务微信消息备份工具”
`
	doc, err := Parse(src, TypeThread)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	got := RenderPrompt(doc.Threads[0].Batches[0])
	want := `系统中存在两个问题需要修复：

1. 版权说明文本中，后面的 tooltip 图标高度位置比左侧文字要高，请降低它的高度
2. 查看页的设置弹窗中，下拉菜单的样式过于普通，请添加跟系统一致的样式

# 全局

1. 这个网页工具的名称需要统一为“政务微信消息备份工具”`
	if got != want {
		t.Fatalf("prompt mismatch\n--- got ---\n%s\n--- want ---\n%s", got, want)
	}
}

// TestExportSorting checks batch and item ordering used by archive files.
func TestExportSorting(t *testing.T) {
	th := &Thread{ID: "t1", Title: "x", Batches: []*Batch{
		{ID: "draft", Status: StatusDraft, Items: []*Item{{Body: "草稿"}}},
		{ID: "sent2", Status: StatusSent, SentAt: "2026-12-05T10:00", Items: []*Item{
			{Body: "未完成", Progress: ProgressPending},
			{Body: "完成", Progress: ProgressDone},
		}},
		{ID: "sent1", Status: StatusSent, SentAt: "2026-12-04T10:00", Items: []*Item{
			{Body: "完成", Progress: ProgressDone},
		}},
	}}
	out := SortThreadForExport(th)
	ids := []string{}
	for _, b := range out.Batches {
		ids = append(ids, b.ID)
	}
	want := []string{"sent1", "sent2", "draft"}
	if fmt.Sprint(ids) != fmt.Sprint(want) {
		t.Fatalf("batch order = %v, want %v", ids, want)
	}
	if out.Batches[1].Items[0].Body != "完成" {
		t.Fatalf("items not sorted: %+v", out.Batches[1].Items)
	}
	if th.Batches[0].ID != "draft" {
		t.Fatal("original thread was mutated")
	}
}
