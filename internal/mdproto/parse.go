package mdproto

import (
	"regexp"
	"strconv"
	"strings"
)

var (
	versionRe = regexp.MustCompile(`^<!--\s*promptforge\s+v(\d+)(?:\s+(.*?))?\s*-->$`)
	itemRe    = regexp.MustCompile(`^(\d{1,3})(?:\.\s+|、\s*|\)\s*)(.*)$`)
	statusRe  = regexp.MustCompile(`^\[([ x~])\](?:\s+(.*))?$`)
	originRe  = regexp.MustCompile(`\s*<!--\s*promptforge\s+v\d+\s+type=item\b(.*?)-->\s*$`)
)

// knownHeaderKeys are used to find where a `title=` value ends when the title
// is not the last field of a comment.
var knownHeaderKeys = []string{"type", "id", "thread-id", "status", "sent", "origin", "reason", "title"}

type headerInfo struct {
	Version  int
	Type     string
	ID       string
	Title    string
	ThreadID string
	Status   string
	SentAt   string
	Fields   map[string]string
}

// looksPromptforge reports whether the line starts like a protocol comment.
func looksPromptforge(line string) bool {
	return strings.HasPrefix(strings.TrimSpace(line), "<!-- promptforge")
}

// parseComment parses one protocol comment line.
func parseComment(line string) (*headerInfo, error) {
	s := strings.TrimSpace(line)
	if !strings.HasPrefix(s, "<!--") || !strings.HasSuffix(s, "-->") {
		return nil, parseErrorf(0, "注释格式不完整，缺少 <!-- 或 -->")
	}
	inner := strings.TrimSpace(s[4 : len(s)-3])
	m := versionRe.FindStringSubmatch(s)
	if m == nil {
		return nil, parseErrorf(0, "无法解析的 promptforge 注释")
	}
	ver, err := strconv.Atoi(m[1])
	if err != nil {
		return nil, parseErrorf(0, "无法解析的协议版本 %q", m[1])
	}
	fields := parsePairs(m[2])
	info := &headerInfo{
		Version:  ver,
		Type:     fields["type"],
		ID:       fields["id"],
		Title:    fields["title"],
		ThreadID: fields["thread-id"],
		Status:   fields["status"],
		SentAt:   fields["sent"],
		Fields:   fields,
	}
	if info.Type == "" {
		return nil, parseErrorf(0, "注释中缺少 type 字段")
	}
	_ = inner
	return info, nil
}

// parsePairs splits `key=value` pairs. `title` may contain spaces, so the value
// of title ends at the next known key, or at the end of the line.
func parsePairs(rest string) map[string]string {
	out := make(map[string]string)
	s := strings.TrimSpace(rest)
	for s != "" {
		eq := strings.Index(s, "=")
		if eq <= 0 {
			break
		}
		key := strings.TrimSpace(s[:eq])
		after := s[eq+1:]
		if key == "title" {
			cut := -1
			for _, k := range knownHeaderKeys {
				if p := strings.Index(after, " "+k+"="); p >= 0 {
					if cut == -1 || p < cut {
						cut = p
					}
				}
			}
			if cut == -1 {
				out["title"] = strings.TrimSpace(after)
				return out
			}
			out["title"] = strings.TrimSpace(after[:cut])
			s = strings.TrimSpace(after[cut:])
			continue
		}
		if sp := strings.IndexByte(after, ' '); sp >= 0 {
			out[key] = strings.TrimSpace(after[:sp])
			s = strings.TrimSpace(after[sp:])
		} else {
			out[key] = strings.TrimSpace(after)
			s = ""
		}
	}
	return out
}

// splitLines normalises a document into lines: no BOM, no CR, no trailing
// spaces, and no phantom last line when the file ends with a newline.
func splitLines(content string) []string {
	content = strings.TrimPrefix(content, "\ufeff")
	content = strings.ReplaceAll(content, "\r\n", "\n")
	content = strings.ReplaceAll(content, "\r", "\n")
	raw := strings.Split(content, "\n")
	if len(raw) > 0 && raw[len(raw)-1] == "" {
		raw = raw[:len(raw)-1]
	}
	for i := range raw {
		raw[i] = strings.TrimRight(raw[i], " \t")
	}
	return raw
}

type parser struct {
	doc      *Document
	thread   *Thread
	batch    *Batch
	section  *Section
	item     *Item
	lastNew  bool // previous line started a new item
	inFence  bool
	fenceCh  byte
	fenceLen int
	// pendingIntro keeps text seen before the first batch comment of a document;
	// it becomes the intro of that batch (old documents start with a sentence).
	pendingIntro string
	// awaitingBatch is true right after a `---` separator was seen and no
	// batch comment followed yet.
	awaitingBatch bool
}

// Parse reads a document. fallbackType is used when the file has no header;
// callers pass "thread" or "batch" depending on the import entry point.
func Parse(content, fallbackType string) (*Document, error) {
	lines := splitLines(content)
	p := &parser{doc: &Document{Version: ProtocolVersion}}

	first := ""
	if len(lines) > 0 {
		first = lines[0]
	}
	if looksPromptforge(first) {
		info, err := parseComment(first)
		if err != nil {
			return nil, parseErrorf(1, "%s", err.Error())
		}
		if info.Version > ProtocolVersion {
			return nil, parseErrorf(1, "协议版本 v%d 高于当前支持的 v%d，拒绝导入", info.Version, ProtocolVersion)
		}
		switch info.Type {
		case TypeThread, TypeBatch:
			p.doc.Type = info.Type
		default:
			return nil, parseErrorf(1, "未知的文档类型 %q", info.Type)
		}
	} else {
		if fallbackType != TypeThread && fallbackType != TypeBatch {
			fallbackType = TypeThread
		}
		p.doc.Type = fallbackType
	}

	for i, line := range lines {
		lineNo := i + 1
		if err := p.line(line, lineNo); err != nil {
			return nil, err
		}
	}
	p.finishBatch()
	return p.doc, nil
}

func (p *parser) warn(line int, msg string) {
	p.doc.Warnings = append(p.doc.Warnings, Warning{Line: line, Message: msg})
}

func (p *parser) ensureThread(line int, id, title string) {
	if p.thread != nil {
		return
	}
	p.thread = &Thread{ID: id, Title: title, Line: line}
	p.doc.Threads = append(p.doc.Threads, p.thread)
}

func (p *parser) finishBatch() {
	if p.batch != nil {
		p.batch.Intro = trimBlankLines(p.batch.Intro)
		for _, it := range p.batch.AllItems() {
			it.Body = trimTrailingBlank(it.Body)
		}
	}
	p.batch = nil
	p.section = nil
	p.item = nil
	p.lastNew = false
}

func (p *parser) startThread(info *headerInfo, line int) error {
	if p.doc.Type == TypeBatch {
		return parseErrorf(line, "Batch 文档中不能出现文档头信息")
	}
	p.finishBatch()
	t := &Thread{ID: info.ID, Title: info.Title, Line: line}
	p.doc.Threads = append(p.doc.Threads, t)
	p.thread = t
	return nil
}

func (p *parser) startBatch(info *headerInfo, line int) error {
	if p.doc.Type == TypeBatch {
		if p.batch != nil {
			return parseErrorf(line, "Batch 文档中只能包含一个批次，请改按 Thread 导入")
		}
	} else {
		p.finishBatch()
	}
	if p.thread == nil {
		p.ensureThread(line, "", "")
	}
	status := info.Status
	if status != StatusDraft && status != StatusSent {
		if p.doc.Type == TypeBatch {
			status = StatusDraft
		} else {
			status = StatusSent
		}
	}
	b := &Batch{
		ID:       info.ID,
		Title:    info.Title,
		Status:   status,
		SentAt:   info.SentAt,
		ThreadID: info.ThreadID,
		Line:     line,
		Intro:    trimBlankLines(p.pendingIntro),
	}
	p.pendingIntro = ""
	p.thread.Batches = append(p.thread.Batches, b)
	p.batch = b
	p.section = nil
	p.item = nil
	p.awaitingBatch = false
	return nil
}

// implicitBatch creates a batch for content that has no batch comment, as old
// documents do. Such batches count as already sent.
func (p *parser) implicitBatch(line int) {
	if p.thread == nil {
		p.ensureThread(line, "", "")
	}
	b := &Batch{Status: StatusSent, Line: line, Intro: trimBlankLines(p.pendingIntro)}
	p.pendingIntro = ""
	p.thread.Batches = append(p.thread.Batches, b)
	p.batch = b
}

func (p *parser) addContent(line string, lineNo int) {
	if p.item != nil {
		cont := line
		if strings.HasPrefix(cont, "   ") {
			cont = cont[3:]
		} else if strings.HasPrefix(cont, "\t") {
			cont = cont[1:]
		}
		if p.item.Body == "" {
			p.item.Body = cont
		} else {
			p.item.Body += "\n" + cont
		}
		p.lastNew = false
		return
	}
	if p.section != nil {
		if strings.TrimSpace(line) != "" {
			p.warn(lineNo, "Section 标题后、条目之前的内容已忽略")
		}
		return
	}
	if p.batch != nil {
		p.batch.Intro = appendLine(p.batch.Intro, line)
		return
	}
	// Text before the first batch comment belongs to that batch's intro.
	p.pendingIntro = appendLine(p.pendingIntro, line)
}

func (p *parser) line(line string, lineNo int) error {
	// 1. code fence
	if p.inFence {
		if isFenceClose(line, p.fenceCh, p.fenceLen) {
			p.inFence = false
		}
		p.addContent(line, lineNo)
		return nil
	}
	if ch, n, ok := fenceOpen(line); ok {
		p.inFence = true
		p.fenceCh = ch
		p.fenceLen = n
		p.addContent(line, lineNo)
		return nil
	}

	trimmed := strings.TrimSpace(line)

	// 2/3. protocol comments
	if looksPromptforge(line) {
		info, err := parseComment(line)
		if err != nil {
			return parseErrorf(lineNo, "%s", err.Error())
		}
		if info.Version > ProtocolVersion {
			return parseErrorf(lineNo, "协议版本 v%d 高于当前支持的 v%d，拒绝导入", info.Version, ProtocolVersion)
		}
		switch info.Type {
		case TypeThread:
			return p.startThread(info, lineNo)
		case TypeBatch:
			return p.startBatch(info, lineNo)
		case "item":
			if p.lastNew && p.item != nil {
				if origin, ok := parseOriginComment(trimmed); ok {
					p.item.Origin = origin
					p.lastNew = false
					return nil
				}
			}
			p.warn(lineNo, "返工信息未识别，已忽略")
			p.lastNew = false
			return nil
		default:
			return parseErrorf(lineNo, "未知的注释类型 %q", info.Type)
		}
	}

	// 4. batch separator
	if trimmed == "---" {
		if p.doc.Type == TypeBatch {
			return parseErrorf(lineNo, "Batch 文档中不能包含批次分隔线，请改按 Thread 导入")
		}
		p.finishBatch()
		p.awaitingBatch = true
		return nil
	}

	if p.awaitingBatch {
		if trimmed == "" {
			return nil
		}
		p.awaitingBatch = false
		p.implicitBatch(lineNo)
	}

	// 5. section title
	if strings.HasPrefix(line, "# ") {
		title := strings.TrimSpace(line[2:])
		if p.batch == nil {
			p.implicitBatch(lineNo)
		}
		s := &Section{Title: title}
		p.batch.Sections = append(p.batch.Sections, s)
		p.section = s
		p.item = nil
		p.lastNew = false
		return nil
	}

	// 6. item
	if m := itemRe.FindStringSubmatch(line); m != nil {
		it, err := parseItemText(m[2])
		if err != nil {
			return err
		}
		if p.batch == nil {
			p.implicitBatch(lineNo)
		}
		if p.section != nil {
			p.section.Items = append(p.section.Items, it)
		} else {
			p.batch.Items = append(p.batch.Items, it)
		}
		p.item = it
		p.lastNew = true
		return nil
	}

	// 7. other comments
	if strings.HasPrefix(trimmed, "<!--") {
		if p.lastNew && p.item != nil {
			if origin, ok := parseOriginComment(trimmed); ok {
				p.item.Origin = origin
				p.lastNew = false
				return nil
			}
		}
		p.warn(lineNo, "注释未识别，已忽略")
		p.lastNew = false
		return nil
	}

	// 8. everything else
	if strings.TrimSpace(line) == "" {
		if p.item != nil {
			p.addContent("", lineNo)
		}
		return nil
	}
	p.addContent(line, lineNo)
	p.lastNew = false
	return nil
}

// parseItemText parses the remainder of an item line: optional status marker,
// body and optional trailing origin comment.
func parseItemText(rest string) (*Item, error) {
	it := &Item{}
	s := strings.TrimLeft(rest, " ")
	if strings.HasPrefix(s, "[") {
		if m := statusRe.FindStringSubmatch(s); m != nil {
			switch m[1] {
			case "x":
				it.Progress = ProgressDone
			case "~":
				it.Progress = ProgressInProgress
			default:
				it.Progress = ProgressPending
			}
			s = ""
			if len(m) > 2 {
				s = m[2]
			}
		}
	}
	if m := originRe.FindStringSubmatch(s); m != nil {
		if origin, ok := parseOriginComment(strings.TrimSpace(m[0])); ok {
			it.Origin = origin
		}
		s = s[:len(s)-len(m[0])]
	}
	it.Body = strings.TrimRight(s, " ")
	return it, nil
}

// parseOriginComment parses `<!-- promptforge v1 type=item origin=b_x#2 reason=bugfix -->`.
func parseOriginComment(s string) (*Origin, bool) {
	m := originRe.FindStringSubmatch(s)
	if m == nil {
		return nil, false
	}
	fields := parsePairs(m[1])
	raw := fields["origin"]
	if raw == "" {
		return nil, false
	}
	origin := &Origin{Reason: fields["reason"]}
	hash := strings.LastIndex(raw, "#")
	if hash <= 0 {
		return nil, false
	}
	origin.BatchID = raw[:hash]
	idx, err := strconv.Atoi(raw[hash+1:])
	if err != nil || idx <= 0 {
		return nil, false
	}
	origin.Index = idx
	if origin.Reason == "" {
		origin.Reason = ReasonNotImplemented
	}
	return origin, true
}

// fenceOpen reports whether the line opens a code fence.
func fenceOpen(line string) (byte, int, bool) {
	s := strings.TrimLeft(line, " \t")
	if len(s) < 3 {
		return 0, 0, false
	}
	ch := s[0]
	if ch != '`' && ch != '~' {
		return 0, 0, false
	}
	n := 0
	for n < len(s) && s[n] == ch {
		n++
	}
	if n < 3 {
		return 0, 0, false
	}
	return ch, n, true
}

func isFenceClose(line string, ch byte, min int) bool {
	s := strings.TrimLeft(line, " \t")
	if len(s) < min {
		return false
	}
	n := 0
	for n < len(s) && s[n] == ch {
		n++
	}
	if n < min {
		return false
	}
	return strings.TrimSpace(s[n:]) == ""
}

func appendLine(body, line string) string {
	if body == "" {
		return line
	}
	return body + "\n" + line
}

func trimBlankLines(s string) string {
	lines := strings.Split(s, "\n")
	start := 0
	for start < len(lines) && strings.TrimSpace(lines[start]) == "" {
		start++
	}
	end := len(lines)
	for end > start && strings.TrimSpace(lines[end-1]) == "" {
		end--
	}
	return strings.Join(lines[start:end], "\n")
}

func trimTrailingBlank(s string) string {
	return trimBlankLines(s)
}
