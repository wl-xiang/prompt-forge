// Package api exposes the local HTTP interface used by the web UI.
package api

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"promptforge/internal/exporter"
	"promptforge/internal/mdproto"
	"promptforge/internal/store"
)

// Server wires the HTTP handlers to the store.
type Server struct {
	st         *store.Store
	exp        *exporter.Service
	token      string
	password   string
	version    string
	dataDir    string
	ui         []byte
	routes     []route
	defaultDir string

	authMu   sync.RWMutex
	sessions map[string]time.Time
}

const sessionCookie = "pf_session"
const sessionTTL = 12 * time.Hour

// Options configures the server.
type Options struct {
	Store      *store.Store
	Token      string
	Password   string
	Version    string
	DataDir    string
	IndexHTML  []byte
	DefaultDir string
}

// New creates the server.
func New(o Options) *Server {
	s := &Server{
		st:         o.Store,
		exp:        exporter.New(o.Store),
		token:      o.Token,
		password:   o.Password,
		sessions:   make(map[string]time.Time),
		version:    o.Version,
		dataDir:    o.DataDir,
		ui:         o.IndexHTML,
		defaultDir: o.DefaultDir,
	}
	s.routes = s.buildRoutes()
	return s
}

type handlerFunc func(w http.ResponseWriter, r *http.Request, p map[string]string) error

type route struct {
	method  string
	pattern []string
	fn      handlerFunc
}

func (s *Server) add(method, pattern string, fn handlerFunc) {
	parts := strings.Split(strings.Trim(pattern, "/"), "/")
	s.routes = append(s.routes, route{method: method, pattern: parts, fn: fn})
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if rec := recover(); rec != nil {
			log.Printf("panic: %v", rec)
			writeError(w, http.StatusInternalServerError, "服务器内部错误", 0)
		}
	}()
	path := r.URL.Path
	if path == "/" || path == "/index.html" {
		s.serveUI(w, r)
		return
	}
	if path == "/favicon.ico" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if path == "/healthz" {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		fmt.Fprintln(w, "ok")
		return
	}
	if !strings.HasPrefix(path, "/api/") {
		http.NotFound(w, r)
		return
	}
	if !s.checkOrigin(r) {
		writeError(w, http.StatusForbidden, "拒绝跨站请求", 0)
		return
	}
	if path != "/api/auth/login" && !s.checkAuth(r) {
		if s.password != "" {
			w.Header().Set("X-PF-Auth-Mode", "password")
			writeError(w, http.StatusUnauthorized, "需要登录密码", 0)
		} else {
			w.Header().Set("X-PF-Auth-Mode", "token")
			writeError(w, http.StatusUnauthorized, "访问令牌无效，请使用终端中显示的完整地址打开页面", 0)
		}
		return
	}
	segments := strings.Split(strings.Trim(path, "/"), "/")
	params := map[string]string{}
	for _, rt := range s.routes {
		if rt.method != r.Method || len(rt.pattern) != len(segments) {
			continue
		}
		ok := true
		for i, seg := range rt.pattern {
			if strings.HasPrefix(seg, ":") {
				params[seg[1:]] = segments[i]
				continue
			}
			if seg != segments[i] {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		if err := rt.fn(w, r, params); err != nil {
			writeErr(w, err)
		}
		return
	}
	writeError(w, http.StatusNotFound, "接口不存在", 0)
}

func (s *Server) serveUI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(s.ui)
}

func (s *Server) checkAuth(r *http.Request) bool {
	if s.token == "" && s.password == "" {
		return true
	}
	if s.token != "" {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-PF-Token")), []byte(s.token)) == 1 {
			return true
		}
		if subtle.ConstantTimeCompare([]byte(r.URL.Query().Get("token")), []byte(s.token)) == 1 {
			return true
		}
	}
	if s.password != "" {
		if c, err := r.Cookie(sessionCookie); err == nil && s.validSession(c.Value) {
			return true
		}
	}
	return false
}

type loginRequest struct {
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	if s.password == "" {
		writeError(w, http.StatusBadRequest, "当前未启用密码登录", 0)
		return nil
	}
	var in loginRequest
	if err := decode(r, &in); err != nil {
		return err
	}
	if subtle.ConstantTimeCompare([]byte(in.Password), []byte(s.password)) != 1 {
		writeError(w, http.StatusUnauthorized, "Password 不正确，请重试", 0)
		return nil
	}
	value := randomSessionID()
	now := time.Now()
	s.authMu.Lock()
	for id, expires := range s.sessions {
		if expires.Before(now) {
			delete(s.sessions, id)
		}
	}
	s.sessions[value] = now.Add(sessionTTL)
	s.authMu.Unlock()

	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    value,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   int(sessionTTL / time.Second),
	})
	writeJSON(w, http.StatusOK, map[string]interface{}{"ok": true})
	return nil
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request, _ map[string]string) error {
	if c, err := r.Cookie(sessionCookie); err == nil {
		s.authMu.Lock()
		delete(s.sessions, c.Value)
		s.authMu.Unlock()
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   -1,
	})
	writeJSON(w, http.StatusOK, map[string]interface{}{"ok": true})
	return nil
}

func (s *Server) validSession(value string) bool {
	if value == "" {
		return false
	}
	s.authMu.RLock()
	expires, ok := s.sessions[value]
	s.authMu.RUnlock()
	if !ok {
		return false
	}
	if expires.Before(time.Now()) {
		s.authMu.Lock()
		delete(s.sessions, value)
		s.authMu.Unlock()
		return false
	}
	return true
}

func randomSessionID() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

// checkOrigin rejects requests that come from another site. This protects the
// local API from being called by a random web page.
func (s *Server) checkOrigin(r *http.Request) bool {
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		return true
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site == "cross-site" {
		return false
	}
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	u, err := parseOrigin(origin)
	if err != nil {
		return false
	}
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	oh := u
	if h, _, err := net.SplitHostPort(u); err == nil {
		oh = h
	}
	if oh == host {
		return true
	}
	return isLoopbackHost(oh) && isLoopbackHost(host)
}

func parseOrigin(origin string) (string, error) {
	trimmed := strings.TrimSuffix(strings.TrimPrefix(origin, "http://"), "/")
	trimmed = strings.TrimSuffix(strings.TrimPrefix(trimmed, "https://"), "/")
	if trimmed == "" {
		return "", errors.New("empty origin")
	}
	return trimmed, nil
}

func isLoopbackHost(h string) bool {
	return h == "localhost" || h == "127.0.0.1" || h == "::1"
}

// ---------------- json helpers ----------------

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string, line int) {
	body := map[string]interface{}{"error": msg}
	if line > 0 {
		body["line"] = line
	}
	writeJSON(w, status, body)
}

func writeErr(w http.ResponseWriter, err error) {
	var pe *mdproto.ParseError
	if errors.As(err, &pe) {
		writeError(w, http.StatusBadRequest, pe.Message, pe.Line)
		return
	}
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "内容不存在", 0)
	case errors.Is(err, store.ErrConflict):
		writeError(w, http.StatusConflict, err.Error(), 0)
	case errors.Is(err, store.ErrInvalid):
		writeError(w, http.StatusBadRequest, err.Error(), 0)
	default:
		log.Printf("api error: %v", err)
		writeError(w, http.StatusInternalServerError, err.Error(), 0)
	}
}

func decode(r *http.Request, v interface{}) error {
	defer r.Body.Close()
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 32<<20))
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("%w: 请求内容不是有效的 JSON", store.ErrInvalid)
	}
	return nil
}

// syncInfo reports what auto export did after a change.
type syncInfo struct {
	Written bool   `json:"written"`
	Path    string `json:"path,omitempty"`
	Message string `json:"message,omitempty"`
}

func (s *Server) syncThread(threadID string) *syncInfo {
	res, err := s.exp.SyncThread(threadID)
	if err != nil {
		return &syncInfo{Message: "自动同步失败：" + err.Error()}
	}
	if res == nil {
		return nil
	}
	return &syncInfo{Written: res.Written, Path: res.Path, Message: res.Message}
}

func nowStamp() string { return time.Now().Format("2006-01-02 15:04:05") }
