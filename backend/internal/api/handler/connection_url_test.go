package handler

import (
	"strings"
	"testing"

	"github.com/datadeck/datadeck/backend/internal/model"
)

func TestParseConnectionURL_Postgres(t *testing.T) {
	cases := []struct {
		name string
		url  string
		want parsedConnection
	}{
		{
			name: "username only",
			url:  "postgresql://alfiannuha@localhost:5432/nuha_portfolio",
			want: parsedConnection{driver: model.DriverPostgres, host: "localhost", port: 5432, databaseName: "nuha_portfolio", username: "alfiannuha", sslMode: "disable"},
		},
		{
			name: "username and password",
			url:  "postgresql://alfiannuha:secret@localhost:5432/nuha_portfolio",
			want: parsedConnection{driver: model.DriverPostgres, host: "localhost", port: 5432, databaseName: "nuha_portfolio", username: "alfiannuha", password: "secret", sslMode: "disable"},
		},
		{
			name: "schema param",
			url:  "postgresql://u:p@db:5432/app?schema=public",
			want: parsedConnection{driver: model.DriverPostgres, host: "db", port: 5432, databaseName: "app", username: "u", password: "p", sslMode: "disable"},
		},
		{
			name: "url-encoded password",
			url:  "postgresql://user:p%40ss%3Aw0rd@localhost/app",
			want: parsedConnection{driver: model.DriverPostgres, host: "localhost", databaseName: "app", username: "user", password: "p@ss:w0rd", sslMode: "disable"},
		},
		{
			name: "url-encoded username",
			url:  "postgresql://user%2Bname:pw@localhost/app",
			want: parsedConnection{driver: model.DriverPostgres, host: "localhost", databaseName: "app", username: "user+name", password: "pw", sslMode: "disable"},
		},
		{
			name: "custom port and sslmode",
			url:  "postgres://u:p@db:6543/app?sslmode=require",
			want: parsedConnection{driver: model.DriverPostgres, host: "db", port: 6543, databaseName: "app", username: "u", password: "p", sslMode: "require"},
		},
		{
			name: "no port -> zero (default applied later)",
			url:  "postgresql://u@localhost/app",
			want: parsedConnection{driver: model.DriverPostgres, host: "localhost", port: 0, databaseName: "app", username: "u", sslMode: "disable"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := parseConnectionURL(tc.url)
			if err != nil {
				t.Fatalf("parseConnectionURL(%q) error = %v", tc.url, err)
			}
			if got != tc.want {
				t.Errorf("got %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestParseConnectionURL_Errors(t *testing.T) {
	cases := []struct{ name, url string }{
		{"missing host", "postgresql:///app"},
		{"invalid port", "postgresql://u@localhost:notaport/app"},
		{"unsupported scheme", "redis://localhost/app"},
		{"unsupported sslmode", "postgresql://u@localhost/app?sslmode=bogus"},
		{"unsupported param", "postgresql://u@localhost/app?foo=bar"},
		{"empty", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := parseConnectionURL(tc.url); err == nil {
				t.Errorf("parseConnectionURL(%q) = nil error, want error", tc.url)
			}
		})
	}
}

func TestParseConnectionURL_NoPasswordLeak(t *testing.T) {
	// An error path that still carries a password: unsupported query param.
	_, err := parseConnectionURL("postgresql://u:supersecret@host/app?bogus=1")
	if err == nil {
		t.Fatal("expected error")
	}
	if strings.Contains(err.Error(), "supersecret") {
		t.Errorf("error leaked password: %v", err)
	}
	// Invalid scheme with a password must not leak it either.
	_, err = parseConnectionURL("redis://u:supersecret@host:6379/0")
	if err == nil || strings.Contains(err.Error(), "supersecret") {
		t.Errorf("scheme error missing or leaked password: %v", err)
	}
}

func TestParseConnectionURL_MySQL(t *testing.T) {
	got, err := parseConnectionURL("mysql://root:pw@127.0.0.1:3306/shop")
	if err != nil {
		t.Fatalf("error = %v", err)
	}
	want := parsedConnection{driver: model.DriverMySQL, host: "127.0.0.1", port: 3306, databaseName: "shop", username: "root", password: "pw", sslMode: "disable"}
	if got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestParseConnectionURL_SQLServer(t *testing.T) {
	got, err := parseConnectionURL("sqlserver://sa:pw@host:1433/app")
	if err != nil {
		t.Fatalf("error = %v", err)
	}
	if got.driver != model.DriverSQLServer || got.host != "host" || got.port != 1433 || got.databaseName != "app" {
		t.Errorf("got %+v", got)
	}
}

func TestParseConnectionURL_SQLite(t *testing.T) {
	cases := map[string]string{
		"sqlite:///abs/path.db":  "/abs/path.db",
		"file:///abs/path.db":    "/abs/path.db",
		"sqlite:relative.db":     "relative.db",
	}
	for raw, wantPath := range cases {
		got, err := parseConnectionURL(raw)
		if err != nil {
			t.Fatalf("parseConnectionURL(%q) error = %v", raw, err)
		}
		if got.driver != model.DriverSQLite || got.databaseName != wantPath {
			t.Errorf("%q: got %+v, want path %q", raw, got, wantPath)
		}
	}
}

func TestResolveConnectionFields(t *testing.T) {
	// URL path
	d, h, p, db, u, pw, ssl, err := resolveConnectionFields("postgres", "", 0, "", "", "", "", "postgresql://x:y@h:5432/db?sslmode=require")
	if err != nil {
		t.Fatalf("url resolve error = %v", err)
	}
	if d != "postgres" || h != "h" || p != 5432 || db != "db" || u != "x" || pw != "y" || ssl != "require" {
		t.Errorf("url fields = %q %q %d %q %q %q %q", d, h, p, db, u, pw, ssl)
	}

	// Credentials passthrough
	d, h, p, db, u, pw, ssl, err = resolveConnectionFields("mysql", "127.0.0.1", 3306, "shop", "root", "pw", "disable", "")
	if err != nil || h != "127.0.0.1" || pw != "pw" {
		t.Errorf("cred passthrough = %v %+v", err, []any{d, h, p, db, u, pw, ssl})
	}

	// Driver mismatch
	if _, _, _, _, _, _, _, err := resolveConnectionFields("mysql", "", 0, "", "", "", "", "postgresql://u@h/db"); err == nil {
		t.Error("expected driver/scheme mismatch error")
	}
}
