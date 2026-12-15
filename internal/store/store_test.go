package store

import (
	"path/filepath"
	"testing"
)

func TestAutoNameThreadSetting(t *testing.T) {
	st, err := Open(filepath.Join(t.TempDir(), "autoname.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })

	got, err := st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if !got.AutoNameThread {
		t.Fatalf("fresh install should auto name threads")
	}

	got.AutoNameThread = false
	if _, err := st.SaveSettings(got); err != nil {
		t.Fatal(err)
	}
	again, err := st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if again.AutoNameThread {
		t.Fatalf("auto name = true after saving false")
	}

	// 老数据库没有这个键，读出来要走新默认值（开启）。
	if _, err := st.db.Exec("DELETE FROM settings WHERE key = 'autoNameThread'"); err != nil {
		t.Fatal(err)
	}
	legacy, err := st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if !legacy.AutoNameThread {
		t.Fatalf("missing key should fall back to the default (on)")
	}
}

func TestRadiusDefaultMigration(t *testing.T) {
	if DefaultSettings().Radius != 16 {
		t.Fatalf("default radius = %d, want 16", DefaultSettings().Radius)
	}
	st, err := Open(filepath.Join(t.TempDir(), "settings.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })

	settings := DefaultSettings()
	settings.Radius = legacyDefaultRadius
	if _, err := st.SaveSettings(settings); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("UPDATE settings SET value = '2' WHERE key = 'settingsVersion'"); err != nil {
		t.Fatal(err)
	}

	got, err := st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if got.Radius != DefaultSettings().Radius {
		t.Fatalf("legacy default radius = %d, want %d", got.Radius, DefaultSettings().Radius)
	}

	if _, err := st.db.Exec("UPDATE settings SET value = '8' WHERE key = 'radius'"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("INSERT INTO settings(key, value) VALUES('draftLimit', '3') ON CONFLICT(key) DO UPDATE SET value = '3'"); err != nil {
		t.Fatal(err)
	}
	got, err = st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if got.Radius != 8 {
		t.Fatalf("custom radius = %d, want 8", got.Radius)
	}
	if got.DraftLimit != 3 {
		t.Fatalf("v2 custom draft limit = %d, want 3", got.DraftLimit)
	}

	// v3 的默认 12px 同样属于"没改过"，v4 要把它抬到新的基数。
	if _, err := st.db.Exec("UPDATE settings SET value = '12' WHERE key = 'radius'"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("UPDATE settings SET value = '3' WHERE key = 'settingsVersion'"); err != nil {
		t.Fatal(err)
	}
	got, err = st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if got.Radius != DefaultSettings().Radius {
		t.Fatalf("v3 default radius = %d, want %d", got.Radius, DefaultSettings().Radius)
	}

	if _, err := st.db.Exec("UPDATE settings SET value = '1' WHERE key = 'settingsVersion'"); err != nil {
		t.Fatal(err)
	}
	got, err = st.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if got.DraftLimit != 4 {
		t.Fatalf("v1 default draft limit = %d, want 4", got.DraftLimit)
	}
}
