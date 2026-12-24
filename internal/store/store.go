package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/base32"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

// ErrNotFound is returned when a row does not exist.
var ErrNotFound = errors.New("not found")

// ErrConflict is returned for duplicate or limit violations.
var ErrConflict = errors.New("conflict")

// ErrInvalid marks invalid input that the API should report as 400.
var ErrInvalid = errors.New("invalid input")

// Store owns the SQLite database.
type Store struct {
	db   *sql.DB
	path string

	mu   sync.Mutex
	undo map[string][]snapshot
}

const timeLayout = "2006-01-02T15:04:05"
const sentLayout = "2006-01-02T15:04"

// Now returns the current local time in the storage format.
func Now() string { return time.Now().Format(timeLayout) }

// NowSent returns the current local time in the sent-at format.
func NowSent() string { return time.Now().Format(sentLayout) }

// Open prepares the database file, schema and pragmas.
func Open(path string) (*Store, error) {
	db, err := openDB(path)
	if err != nil {
		return nil, err
	}
	s := &Store{db: db, path: path, undo: make(map[string][]snapshot)}
	if err := s.migrate(); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func openDB(path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	// This is a single user local tool: one connection keeps the per-connection
	// pragmas (foreign keys, busy timeout) in effect and removes lock races.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)
	for _, p := range []string{
		"PRAGMA journal_mode=WAL",
		"PRAGMA foreign_keys=ON",
		"PRAGMA busy_timeout=5000",
		"PRAGMA synchronous=NORMAL",
	} {
		if _, err := db.Exec(p); err != nil {
			db.Close()
			return nil, fmt.Errorf("%s: %w", p, err)
		}
	}
	return db, nil
}

// Close releases the database.
func (s *Store) Close() error { return s.db.Close() }

// Path returns the database file path.
func (s *Store) Path() string { return s.path }

func (s *Store) migrate() error {
	var version int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version >= 1 {
		return nil
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS workspaces (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			sort_order INTEGER NOT NULL DEFAULT 0,
			is_default INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS threads (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
			title TEXT NOT NULL DEFAULT '',
			note TEXT NOT NULL DEFAULT '',
			archived INTEGER NOT NULL DEFAULT 0,
			export_dir TEXT NOT NULL DEFAULT '',
			export_file TEXT NOT NULL DEFAULT '',
			auto_export INTEGER NOT NULL DEFAULT 0,
			deleted_at TEXT,
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS batches (
			id TEXT PRIMARY KEY,
			thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
			title TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'draft',
			sent_at TEXT NOT NULL DEFAULT '',
			intro TEXT NOT NULL DEFAULT '',
			sort_order INTEGER NOT NULL DEFAULT 0
		)`,
		`CREATE TABLE IF NOT EXISTS sections (
			id TEXT PRIMARY KEY,
			batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
			title TEXT NOT NULL DEFAULT '',
			sort_order INTEGER NOT NULL DEFAULT 0
		)`,
		`CREATE TABLE IF NOT EXISTS items (
			id TEXT PRIMARY KEY,
			thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
			batch_id TEXT,
			section_id TEXT,
			sort_order INTEGER NOT NULL DEFAULT 0,
			body TEXT NOT NULL DEFAULT '',
			progress TEXT NOT NULL DEFAULT '',
			origin_item_id TEXT NOT NULL DEFAULT '',
			origin_batch_id TEXT NOT NULL DEFAULT '',
			origin_index INTEGER NOT NULL DEFAULT 0,
			pull_reason TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS exports (
			thread_id TEXT PRIMARY KEY,
			path TEXT NOT NULL,
			hash TEXT NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_threads_workspace ON threads(workspace_id)`,
		`CREATE INDEX IF NOT EXISTS idx_batches_thread ON batches(thread_id)`,
		`CREATE INDEX IF NOT EXISTS idx_sections_batch ON sections(batch_id)`,
		`CREATE INDEX IF NOT EXISTS idx_items_thread ON items(thread_id)`,
		`CREATE INDEX IF NOT EXISTS idx_items_batch ON items(batch_id)`,
	}
	for _, q := range stmts {
		if _, err := tx.Exec(q); err != nil {
			return fmt.Errorf("migrate: %w", err)
		}
	}
	if _, err := tx.Exec("PRAGMA user_version = 1"); err != nil {
		return err
	}
	return tx.Commit()
}

var idEncoding = base32.NewEncoding("abcdefghijklmnopqrstuvwxyz234567").WithPadding(base32.NoPadding)

// NewID returns a short random identifier with the given prefix.
func NewID(prefix string) string {
	b := make([]byte, 5)
	if _, err := rand.Read(b); err != nil {
		// crypto/rand never fails on supported platforms; fall back to time.
		return prefix + strconv.FormatInt(time.Now().UnixNano()%1e10, 36)
	}
	return prefix + idEncoding.EncodeToString(b)
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// Transaction runs fn inside a database transaction.
func (s *Store) Transaction(fn func(tx *sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		tx.Rollback()
		return err
	}
	return tx.Commit()
}

// ---------------- settings ----------------

// currentSettingsVersion 标记配置结构/默认值的迁移版本。
const currentSettingsVersion = 3

// legacyDraftLimit 是 v1 时代的草稿批次默认上限，用于识别"没改过"的老配置。
const legacyDraftLimit = 3

// legacyDefaultRadius 是 v2 及以前的默认圆角；其他自定义半径不参与迁移。
const legacyDefaultRadius = 10

// GetSettings loads settings, filling defaults for missing keys.
func (s *Store) GetSettings() (Settings, error) {
	out := DefaultSettings()
	version := 0
	rows, err := s.db.Query("SELECT key, value FROM settings")
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return out, err
		}
		switch k {
		case "themeMode":
			if v == "system" || v == "light" || v == "dark" {
				out.ThemeMode = v
			}
		case "themeColor":
			// Empty meant "use the built-in theme" in older versions.
			// #2563eb was the legacy built-in blue; follow the higher-saturation default.
			if v == "" || strings.EqualFold(v, "#2563eb") {
				out.ThemeColor = DefaultSettings().ThemeColor
			} else {
				out.ThemeColor = v
			}
		case "colorScheme":
			if validColorSchemes[v] {
				out.ColorScheme = v
			}
		case "radius":
			if n, err := strconv.Atoi(v); err == nil {
				out.Radius = clampInt(n, 4, 24)
			}
		case "bgGradient":
			if n, err := strconv.Atoi(v); err == nil {
				out.BgGradient = clampInt(n, 0, 100)
			}
		case "bgGradientSpread":
			if n, err := strconv.Atoi(v); err == nil {
				out.BgGradientSpread = clampInt(n, 0, 100)
			}
		case "bgGradientPosition":
			if validBgGradientPositions[v] {
				out.BgGradientPosition = v
			}
		case "bgSecondaryColor":
			if isHexColor(v) {
				out.BgSecondaryColor = strings.ToLower(v)
			}
		case "shadowScale":
			if n, err := strconv.Atoi(v); err == nil {
				out.ShadowScale = clampInt(n, 0, 200)
			}
		case "draftLimit":
			if n, err := strconv.Atoi(v); err == nil {
				out.DraftLimit = clampInt(n, 1, 10)
			}
		case "sidebarWidth":
			if n, err := strconv.Atoi(v); err == nil {
				out.SidebarWidth = clampInt(n, 200, 520)
			}
		case "splitRatio":
			if f, err := strconv.ParseFloat(v, 64); err == nil {
				out.SplitRatio = clampFloat(f, 0.15, 0.85)
			}
		case "lastWorkspaceId":
			out.LastWorkspaceID = v
		case "lastThreadId":
			out.LastThreadID = v
		case "autoNameThread":
			out.AutoNameThread = v == "1" || v == "true"
		case "nameFormat":
			if v == "increment" || v == "timestamp" {
				out.NameFormat = v
			}
		case "uiScale":
			if n, err := strconv.Atoi(v); err == nil && validUiScales[n] {
				out.UiScale = n
			}
		case "language":
			if v == "zh" || v == "en" {
				out.Language = v
			}
		case "paneOrder":
			if validPaneOrders[v] {
				out.PaneOrder = v
			}
		case "showThreadAddButton":
			out.ShowThreadAddButton = v == "1" || v == "true"
		case "settingsVersion":
			if n, err := strconv.Atoi(v); err == nil {
				version = n
			}
		}
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	// v2：草稿批次默认上限从 3 调到 4。只对 v2 之前的配置执行一次；
	// v2 用户后来主动设回 3 时，不能在 v3 迁移中再次覆盖。
	if version < 2 && out.DraftLimit == legacyDraftLimit {
		out.DraftLimit = DefaultSettings().DraftLimit
	}
	// v3：默认圆角从 10px 小幅提高到 12px。只迁移旧默认值，保留用户选择的其他半径。
	if version < currentSettingsVersion && out.Radius == legacyDefaultRadius {
		out.Radius = DefaultSettings().Radius
	}
	if !isHexColor(out.BgSecondaryColor) || sameHexColor(out.BgSecondaryColor, out.ThemeColor) {
		out.BgSecondaryColor = fallbackBgSecondary(out.ThemeColor)
	}
	return out, nil
}

// validColorSchemes 与前端 theme.ts 的 schemePresets 保持一致。
// github-dark / github-light 已合并为 github（随深浅模式自适应），旧值加载时回落 default。
var validColorSchemes = map[string]bool{
	"default":  true,
	"aurora":   true,
	"one-dark": true,
	"github":   true,
	"nord":     true,
	"vscode":   true,
}

// validBgGradientPositions 与前端设置页的背景高亮位置九宫格一致。
var validBgGradientPositions = map[string]bool{
	"top-left": true, "top-center": true, "top-right": true,
	"middle-left": true, "center": true, "middle-right": true,
	"bottom-left": true, "bottom-center": true, "bottom-right": true,
}

// validUiScales 与前端设置页的字体大小档位一致。
var validUiScales = map[int]bool{90: true, 100: true, 110: true, 125: true}

// validNameFormats 与前端 naming.ts 的命名格式一致。
var validNameFormats = map[string]bool{"increment": true, "timestamp": true}

// validLanguages 与前端 i18n.ts 支持的语言一致。
var validLanguages = map[string]bool{"zh": true, "en": true}

// validPaneOrders 与前端 ThreadView 的分栏顺序一致：batch 在左，或待编排区在左。
var validPaneOrders = map[string]bool{"batch-left": true, "inbox-left": true}

// SaveSettings validates and persists settings.
func (s *Store) SaveSettings(in Settings) (Settings, error) {
	if strings.TrimSpace(in.ThemeColor) == "" {
		in.ThemeColor = DefaultSettings().ThemeColor
	}
	if in.ThemeMode != "system" && in.ThemeMode != "light" && in.ThemeMode != "dark" {
		return in, fmt.Errorf("%w: themeMode", ErrInvalid)
	}
	if !validColorSchemes[in.ColorScheme] {
		return in, fmt.Errorf("%w: colorScheme", ErrInvalid)
	}
	if in.ThemeColor != "" && !isHexColor(in.ThemeColor) {
		return in, fmt.Errorf("%w: themeColor", ErrInvalid)
	}
	in.Radius = clampInt(in.Radius, 4, 24)
	in.DraftLimit = clampInt(in.DraftLimit, 1, 10)
	in.SidebarWidth = clampInt(in.SidebarWidth, 200, 520)
	in.SplitRatio = clampFloat(in.SplitRatio, 0.15, 0.85)
	if !validNameFormats[in.NameFormat] {
		in.NameFormat = DefaultSettings().NameFormat
	}
	if !validUiScales[in.UiScale] {
		in.UiScale = DefaultSettings().UiScale
	}
	if !validLanguages[in.Language] {
		in.Language = DefaultSettings().Language
	}
	if !validPaneOrders[in.PaneOrder] {
		in.PaneOrder = DefaultSettings().PaneOrder
	}
	if in.DraftLimit == 0 {
		in.DraftLimit = DefaultSettings().DraftLimit
	}
	in.BgGradient = clampInt(in.BgGradient, 0, 100)
	in.BgGradientSpread = clampInt(in.BgGradientSpread, 0, 100)
	if !validBgGradientPositions[in.BgGradientPosition] {
		in.BgGradientPosition = DefaultSettings().BgGradientPosition
	}
	if strings.TrimSpace(in.BgSecondaryColor) == "" {
		in.BgSecondaryColor = DefaultSettings().BgSecondaryColor
	}
	if !isHexColor(in.BgSecondaryColor) {
		return in, fmt.Errorf("%w: bgSecondaryColor", ErrInvalid)
	}
	in.BgSecondaryColor = strings.ToLower(in.BgSecondaryColor)
	// 辅色禁止与主题色相同（含 #fff 与 #ffffff 等价写法）：重合时回退到安全辅色，不阻断其他设置的保存。
	if sameHexColor(in.BgSecondaryColor, in.ThemeColor) {
		in.BgSecondaryColor = fallbackBgSecondary(in.ThemeColor)
	}
	in.ShadowScale = clampInt(in.ShadowScale, 0, 200)
	pairs := map[string]string{
		"themeMode":           in.ThemeMode,
		"themeColor":          in.ThemeColor,
		"colorScheme":         in.ColorScheme,
		"bgGradient":          strconv.Itoa(in.BgGradient),
		"bgGradientSpread":    strconv.Itoa(in.BgGradientSpread),
		"bgGradientPosition":  in.BgGradientPosition,
		"bgSecondaryColor":    in.BgSecondaryColor,
		"shadowScale":         strconv.Itoa(in.ShadowScale),
		"radius":              strconv.Itoa(in.Radius),
		"draftLimit":          strconv.Itoa(in.DraftLimit),
		"sidebarWidth":        strconv.Itoa(in.SidebarWidth),
		"splitRatio":          strconv.FormatFloat(in.SplitRatio, 'f', 3, 64),
		"lastWorkspaceId":     in.LastWorkspaceID,
		"lastThreadId":        in.LastThreadID,
		"autoNameThread":      strconv.Itoa(boolToInt(in.AutoNameThread)),
		"nameFormat":          in.NameFormat,
		"uiScale":             strconv.Itoa(in.UiScale),
		"language":            in.Language,
		"paneOrder":           in.PaneOrder,
		"showThreadAddButton": strconv.Itoa(boolToInt(in.ShowThreadAddButton)),
		"settingsVersion":     strconv.Itoa(currentSettingsVersion),
	}
	err := s.Transaction(func(tx *sql.Tx) error {
		for k, v := range pairs {
			if _, err := tx.Exec("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, v); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return in, err
	}
	return in, nil
}

func isHexColor(s string) bool {
	if len(s) != 7 && len(s) != 4 {
		return false
	}
	if !strings.HasPrefix(s, "#") {
		return false
	}
	for _, r := range s[1:] {
		if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F')) {
			return false
		}
	}
	return true
}

func expandHexColor(s string) string {
	s = strings.ToLower(s)
	if len(s) == 4 {
		return "#" + string([]byte{s[1], s[1], s[2], s[2], s[3], s[3]})
	}
	return s
}

func sameHexColor(a, b string) bool {
	return expandHexColor(a) == expandHexColor(b)
}

func fallbackBgSecondary(themeColor string) string {
	if sameHexColor(themeColor, "#ffffff") || sameHexColor(themeColor, "#fff") {
		return "#f1f5f9"
	}
	return "#ffffff"
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampFloat(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func isNoRows(err error) bool { return errors.Is(err, sql.ErrNoRows) }
