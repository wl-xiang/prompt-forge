// Package optimize builds the prompt that asks an AI to improve a batch, and
// parses the answer back into item bodies.
package optimize

import (
	"fmt"
	"strings"

	"promptforge/internal/mdproto"
)

// Mode identifiers.
const (
	ModeProfessional = "professional"
	ModeConcise      = "concise"
	ModeGrill        = "grill"
	ModeDedupe       = "dedupe"
	ModeOrder        = "order"
)

// Modes lists every supported mode with its user facing label.
var Modes = []struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Hint  string `json:"hint"`
}{
	{ModeProfessional, "专业化", "规范表述，补全上下文"},
	{ModeConcise, "精简化", "去掉重复和冗余表达"},
	{ModeGrill, "Grill-me", "对需求逐条追问，暴露模糊之处"},
	{ModeDedupe, "重复需求整合", "合并内容重叠的条目"},
	{ModeOrder, "顺序建议", "给出条目推荐顺序和理由"},
}

func validMode(m string) bool {
	for _, x := range Modes {
		if x.ID == m {
			return true
		}
	}
	return false
}

const outputFormat = `输出格式（必须严格遵守）：
- 先输出一行 "## 优化后需求"，下面只放优化后的需求列表。
- 未分组条目从 1 开始连续编号；分组用 "# 标题" 单独一行开头，组内条目从 1 重新编号。
- 每条需求写成 "序号. 内容"；需要多行说明时，续行缩进三个空格。
- 不要使用代码块包裹，不要输出 JSON，不要添加解释性开头。`

// BuildPrompt builds the optimisation prompt for a batch.
func BuildPrompt(b *mdproto.Batch, modes []string) (string, error) {
	if len(modes) == 0 {
		return "", fmt.Errorf("请至少选择一种优化模式")
	}
	for _, m := range modes {
		if !validMode(m) {
			return "", fmt.Errorf("未知的优化模式：%s", m)
		}
	}
	var sb strings.Builder
	sb.WriteString("你是一名资深软件工程需求编辑。下面是一批准备发给 AI 编码助手的开发需求，")
	sb.WriteString("请在不丢失任何可验证要求的前提下优化它。\n\n")
	sb.WriteString("<需求批次>\n")
	sb.WriteString(mdproto.RenderPrompt(b))
	sb.WriteString("\n</需求批次>\n\n")
	sb.WriteString("优化要求：\n")
	n := 0
	for _, m := range modes {
		n++
		switch m {
		case ModeProfessional:
			fmt.Fprintf(&sb, "%d. 专业化：把口语化、含糊的表述改成清晰、可执行的工程需求，补全必要的上下文，不要臆造与原文冲突的事实。\n", n)
		case ModeConcise:
			fmt.Fprintf(&sb, "%d. 精简化：删除重复、无信息量的修饰，保留全部可验证的要求。\n", n)
		case ModeGrill:
			fmt.Fprintf(&sb, "%d. Grill-me：在输出优化后的需求之前，先逐条指出模糊、缺失或互相冲突的地方，用编号问题列出，并给出你的假定。\n", n)
		case ModeDedupe:
			fmt.Fprintf(&sb, "%d. 重复需求整合：把指向同一处改动、内容重叠的条目合并为一条，合并后仍需保留原来的每一条要求。\n", n)
		case ModeOrder:
			fmt.Fprintf(&sb, "%d. 顺序建议：调整条目顺序，让同一模块、有依赖关系的条目相邻，先做基础改动；并在最后用 \"## 顺序说明\" 一节用几句话说明理由。\n", n)
		}
	}
	sb.WriteString("\n")
	sb.WriteString(outputFormat)
	return sb.String(), nil
}

// BuildTextPrompt builds the optimisation prompt for one free-form prompt
// draft, such as the text being written in the inbox composer. Unlike
// BuildPrompt it rewrites a single block instead of a list of requirement
// items, so the answer can be pasted straight back.
func BuildTextPrompt(text string, modes []string) (string, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return "", fmt.Errorf("请先写下要优化的提示词")
	}
	if len(modes) == 0 {
		return "", fmt.Errorf("请至少选择一种优化模式")
	}
	for _, m := range modes {
		if !validMode(m) {
			return "", fmt.Errorf("未知的优化模式：%s", m)
		}
	}
	var sb strings.Builder
	sb.WriteString("你是一名资深提示词工程师。下面是一段准备发给 AI 的提示词草稿，")
	sb.WriteString("请在不丢失原意、约束和事实的前提下，把它改写得更清晰、更可执行。\n\n")
	sb.WriteString("<提示词草稿>\n")
	sb.WriteString(text)
	sb.WriteString("\n</提示词草稿>\n\n")
	sb.WriteString("优化要求：\n")
	n := 0
	for _, m := range modes {
		n++
		switch m {
		case ModeProfessional:
			fmt.Fprintf(&sb, "%d. 专业化：补齐角色、目标、输入输出和验收标准，把含糊的表述改成可执行的指令，不要臆造与原文冲突的事实。\n", n)
		case ModeConcise:
			fmt.Fprintf(&sb, "%d. 精简化：删掉重复和没有信息量的修饰，保留全部约束。\n", n)
		case ModeGrill:
			fmt.Fprintf(&sb, "%d. Grill-me：先指出草稿中模糊、缺失或互相冲突的地方，再给出补全后的版本。\n", n)
		case ModeDedupe:
			fmt.Fprintf(&sb, "%d. 去重：合并指向同一处改动的重复要求，合并后不能丢任何一条约束。\n", n)
		case ModeOrder:
			fmt.Fprintf(&sb, "%d. 结构：按「背景 - 任务 - 约束 - 输出格式」重排内容，让模型更容易执行。\n", n)
		}
	}
	sb.WriteString(`
输出格式（必须严格遵守）：
- 只输出优化后的提示词正文，保持原来的语言。
- 保留 Markdown 结构，必要时用标题或列表分节。
- 不要解释优化过程，不要输出“以下是优化后的版本”这类开场白，不要用代码块包裹。`)
	return sb.String(), nil
}

// Entry is one item before and after optimisation.
type Entry struct {
	ItemID string `json:"itemId"`
	Number int    `json:"number"`
	Before string `json:"before"`
	After  string `json:"after"`
}

// Result is the parsed answer of the AI.
type Result struct {
	Entries  []Entry  `json:"entries"`
	Extra    []string `json:"extra"`
	Missing  []int    `json:"missing"`
	Ordering string   `json:"ordering,omitempty"`
}

const demandMarker = "## 优化后需求"

// Parse reads the answer, matching items by their order in the batch.
func Parse(text string, current []*mdproto.Item) (*Result, error) {
	body := text
	if idx := strings.Index(text, demandMarker); idx >= 0 {
		body = text[idx+len(demandMarker):]
	}
	ordering := ""
	if idx := strings.Index(body, "## 顺序说明"); idx >= 0 {
		ordering = strings.TrimSpace(body[idx+len("## 顺序说明"):])
		body = body[:idx]
	}
	// Drop a trailing bullet list that describes ordering, if the cue was missed.
	body = strings.TrimSpace(body)
	if body == "" {
		return nil, fmt.Errorf("没有找到优化后的需求内容")
	}
	doc, err := mdproto.Parse(body, mdproto.TypeBatch)
	if err != nil {
		// Tolerate separators or several batches in the answer.
		doc, err = mdproto.Parse(body, mdproto.TypeThread)
		if err != nil {
			return nil, fmt.Errorf("无法解析优化结果：%v", err)
		}
	}
	var parsed []*mdproto.Item
	for _, th := range doc.Threads {
		for _, b := range th.Batches {
			parsed = append(parsed, b.AllItems()...)
		}
	}
	if len(parsed) == 0 {
		return nil, fmt.Errorf("优化结果中没有识别到条目")
	}
	res := &Result{Ordering: ordering, Entries: []Entry{}, Extra: []string{}, Missing: []int{}}
	for i, it := range current {
		if i >= len(parsed) {
			res.Missing = append(res.Missing, i+1)
			continue
		}
		res.Entries = append(res.Entries, Entry{
			Number: i + 1,
			Before: it.Body,
			After:  parsed[i].Body,
		})
	}
	for i := len(current); i < len(parsed); i++ {
		res.Extra = append(res.Extra, parsed[i].Body)
	}
	return res, nil
}
