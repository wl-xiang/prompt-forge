package main

import (
	"os"
	"path/filepath"
	"testing"
)

// 默认数据目录跟随可执行文件，而不是当前工作目录，拷贝绿色版时数据不会散落。
func TestResolveDataDirDefaultsNextToExecutable(t *testing.T) {
	got, err := resolveDataDir("")
	if err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(exeDirectory(), "data")
	if got != want {
		t.Fatalf("default data dir = %q, want %q", got, want)
	}
}

// 老版本的 prompt-forge-data 便携目录仍然优先，避免升级后读不到旧数据。
func TestResolveDataDirPrefersPortableFolder(t *testing.T) {
	portable := filepath.Join(exeDirectory(), "prompt-forge-data")
	if err := os.MkdirAll(portable, 0o755); err != nil {
		if os.IsPermission(err) {
			t.Skipf("executable directory is read-only: %v", err)
		}
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(portable) })

	got, err := resolveDataDir("")
	if err != nil {
		t.Fatal(err)
	}
	if got != portable {
		t.Fatalf("portable data dir = %q, want %q", got, portable)
	}
}

func TestResolveDataDirExplicitFlag(t *testing.T) {
	temp := t.TempDir()
	explicit := filepath.Join(temp, "custom")
	got, err := resolveDataDir(explicit)
	if err != nil || got != explicit {
		t.Fatalf("explicit dir = %q, err=%v", got, err)
	}
}
