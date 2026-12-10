package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestResolveDataDirDefaultsToLocalData(t *testing.T) {
	oldWD, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	temp := t.TempDir()
	if err := os.Chdir(temp); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chdir(oldWD) })

	got, err := resolveDataDir("")
	if err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(temp, "data")
	if got != want {
		t.Fatalf("default data dir = %q, want %q", got, want)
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
