package store

import (
	"path/filepath"
	"testing"
)

func TestRadiusDefaultMigration(t *testing.T) {
	if DefaultSettings().Radius != 12 {
		t.Fatalf("default radius = %d, want 12", DefaultSettings().Radius)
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
