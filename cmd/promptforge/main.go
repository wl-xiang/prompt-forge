package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"promptforge/internal/api"
	"promptforge/internal/store"
	"promptforge/web"
)

var (
	version = "dev"
	commit  = "none"
	builtAt = "unknown"
)

func main() {
	var (
		remote   = flag.Bool("remote", false, "允许局域网内的其他设备访问（需要密码或访问令牌）")
		password = flag.String("password", os.Getenv("PROMPTFORGE_PASSWORD"), "访问密码：设置了就必须登录鉴权（本地/远程均生效；也可用 PROMPTFORGE_PASSWORD）。Remote 模式下不设置则使用随机访问令牌")
		noOpen   = flag.Bool("no-open", false, "启动后不自动打开浏览器")
		dataDir  = flag.String("data", "", "指定数据目录（默认与可执行文件同级的 ./data）")
		port     = flag.Int("port", 9901, "监听端口")
		showVer  = flag.Bool("version", false, "显示版本信息")
	)
	flag.Parse()

	if *showVer {
		fmt.Printf("promptforge %s (%s, %s)\n", version, commit, builtAt)
		return
	}

	dir, err := resolveDataDir(*dataDir)
	if err != nil {
		log.Fatalf("无法确定数据目录: %v", err)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		log.Fatalf("无法创建数据目录 %s: %v", dir, err)
	}
	dbPath := filepath.Join(dir, "promptforge.db")
	st, err := store.Open(dbPath)
	if err != nil {
		log.Fatalf("无法打开数据库 %s: %v", dbPath, err)
	}
	defer st.Close()
	if err := st.EnsureDefaultWorkspace(); err != nil {
		log.Fatalf("无法初始化数据: %v", err)
	}
	if seeded, err := st.SeedExampleData(); err != nil {
		log.Printf("无法写入示例 Workspace: %v", err)
	} else if seeded {
		log.Printf("首次启动：已创建 %s 示例 Workspace", store.ExampleWorkspaceName)
	}
	if n, err := st.PurgeExpiredTrash(); err == nil && n > 0 {
		log.Printf("已清理 %d 个超过保留期的回收站 Thread", n)
	}

	token := ""
	remotePassword := ""
	// 设置了密码就启用鉴权（--password 或环境变量），本地/远程模式都生效；
	// 只开 --remote 且没给密码时退回随机访问令牌。
	if strings.TrimSpace(*password) != "" {
		remotePassword = *password
	} else if *remote {
		token = newToken()
	}

	// 导出的 Markdown 默认落在数据目录下的 export 文件夹：
	// 数据库、备份和导出物都跟着 --data 一起走，换机器时整目录拷走即可。
	exportDir := filepath.Join(dir, "export")
	if err := os.MkdirAll(exportDir, 0o755); err != nil {
		log.Printf("无法创建默认导出目录 %s: %v", exportDir, err)
	}

	srv := api.New(api.Options{
		Store:      st,
		Token:      token,
		Password:   remotePassword,
		Version:    version,
		DataDir:    dir,
		IndexHTML:  web.IndexHTML,
		DefaultDir: exportDir,
	})

	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	if *remote {
		addr = fmt.Sprintf("0.0.0.0:%d", *port)
	}
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatalf("端口 %d 无法监听（可能已被占用）：%v", *port, err)
	}

	url := fmt.Sprintf("http://127.0.0.1:%d", *port)
	if *remote {
		if token != "" {
			url = fmt.Sprintf("http://%s:%d/?token=%s", localIP(), *port, token)
		} else {
			url = fmt.Sprintf("http://%s:%d/", localIP(), *port)
		}
	}

	httpSrv := &http.Server{
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
	}

	fmt.Printf("PromptForge %s\n", version)
	fmt.Printf("数据目录: %s\n", dir)
	fmt.Printf("访问地址: %s\n", url)
	if remotePassword != "" {
		fmt.Println("已启用密码鉴权：首次访问请输入启动时设置的 Password。")
	}
	if *remote {
		if token != "" {
			fmt.Println("远程模式已开启：局域网内的设备需要使用完整访问地址中的令牌。")
		} else {
			fmt.Println("远程模式已开启。")
		}
	}
	if !*noOpen {
		openBrowser(url)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		httpSrv.Shutdown(shutdownCtx)
	}()
	if err := httpSrv.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatalf("服务异常退出: %v", err)
	}
	fmt.Println("已停止")
}

// resolveDataDir defaults to ./data next to the executable, so a copied
// portable build keeps its own database. An explicit --data path wins; the
// older prompt-forge-data folder keeps working as a portable layout.
func resolveDataDir(flagDir string) (string, error) {
	if strings.TrimSpace(flagDir) != "" {
		return filepath.Abs(flagDir)
	}
	exeDir := exeDirectory()
	portable := filepath.Join(exeDir, "prompt-forge-data")
	if fi, err := os.Stat(portable); err == nil && fi.IsDir() {
		return portable, nil
	}
	return filepath.Join(exeDir, "data"), nil
}

func exeDirectory() string {
	exe, err := os.Executable()
	if err != nil {
		wd, _ := os.Getwd()
		return wd
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return filepath.Dir(exe)
}

func newToken() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

func localIP() string {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return "127.0.0.1"
	}
	for _, a := range addrs {
		if ipnet, ok := a.(*net.IPNet); ok && !ipnet.IP.IsLoopback() && ipnet.IP.To4() != nil {
			return ipnet.IP.String()
		}
	}
	return "127.0.0.1"
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err == nil {
		go cmd.Wait()
	}
}
