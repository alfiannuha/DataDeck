package handler

import (
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/datadeck/datadeck/backend/internal/model"
)

// parsedConnection is the driver-agnostic set of fields a connection URL
// normalizes into. It feeds the SAME normalizeRequest path as the credentials
// form, so both methods converge on one internal configuration and one
// validation/encryption/persistence pipeline.
type parsedConnection struct {
	driver       model.Driver
	host         string
	port         int
	databaseName string
	username     string
	password     string
	sslMode      string
}

// unsupportedParamError reports a query parameter that the URL parser does not
// understand for the selected engine. It deliberately never contains the raw
// URL (which may carry a password).
type unsupportedParamError struct{ param string }

func (e *unsupportedParamError) Error() string {
	return fmt.Sprintf("unsupported connection parameter %q", e.param)
}

// urlSchemeDrivers maps accepted URL schemes to engines. PostgreSQL accepts both
// postgres:// and postgresql://; SQL Server accepts sqlserver:// and mssql://.
var urlSchemeDrivers = map[string]model.Driver{
	"postgres":    model.DriverPostgres,
	"postgresql":  model.DriverPostgres,
	"mysql":       model.DriverMySQL,
	"sqlserver":   model.DriverSQLServer,
	"mssql":       model.DriverSQLServer,
	"sqlite":      model.DriverSQLite,
	"file":        model.DriverSQLite,
}

// parseConnectionURL parses a connection URL into normalized fields. It supports
// PostgreSQL, MySQL, SQL Server and SQLite (file path), translating only
// formats that map reliably onto the existing driver configuration.
//
// Security: the returned error never includes the raw URL or password.
func parseConnectionURL(raw string) (parsedConnection, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return parsedConnection{}, errors.New("connection URL is required")
	}

	u, err := url.Parse(trimmed)
	if err != nil {
		return parsedConnection{}, errors.New("invalid connection URL")
	}

	scheme := strings.ToLower(u.Scheme)

	// SQLite: a filesystem path, not a network URL. Accept `sqlite:` / `file:`
	// forms and a bare path; the "host"/"path" both resolve to a file path.
	if scheme == "sqlite" || scheme == "file" {
		return parseSQLiteURL(u)
	}

	driver, ok := urlSchemeDrivers[scheme]
	if !ok {
		return parsedConnection{}, fmt.Errorf("unsupported connection URL scheme %q (use postgresql://, mysql://, sqlserver://, or a SQLite path)", scheme)
	}

	parsed := parsedConnection{driver: driver, sslMode: "disable"}

	parsed.host = u.Hostname()
	if parsed.host == "" {
		return parsedConnection{}, errors.New("connection URL must include a host")
	}
	if p := u.Port(); p != "" {
		port, perr := strconv.Atoi(p)
		if perr != nil || port < 1 || port > 65535 {
			return parsedConnection{}, errors.New("connection URL has an invalid port")
		}
		parsed.port = port
	}

	if u.User != nil {
		parsed.username = u.User.Username()
		if pw, ok := u.User.Password(); ok {
			parsed.password = pw
		}
	}

	// Path is the database name (leading "/" trimmed). Empty is allowed here;
	// normalizeRequest enforces per-driver requirements (PostgreSQL/SQL Server
	// may be server-level; MySQL requires a database).
	parsed.databaseName = strings.TrimPrefix(u.Path, "/")

	query := u.Query()
	for key := range query {
		switch strings.ToLower(key) {
		case "sslmode":
			parsed.sslMode = strings.ToLower(query.Get(key))
		case "database", "dbname":
			// SQL Server / PostgreSQL sometimes carry the database as a param.
			if parsed.databaseName == "" {
				parsed.databaseName = query.Get(key)
			}
		case "schema":
			// Accepted for PostgreSQL compatibility. DataDeck addresses schemas
			// explicitly per object (introspection/table), so it is validated but
			// not persisted on the profile.
			if driver != model.DriverPostgres {
				return parsedConnection{}, &unsupportedParamError{param: key}
			}
			if strings.TrimSpace(query.Get(key)) == "" {
				return parsedConnection{}, errors.New("connection URL schema parameter must not be empty")
			}
		default:
			return parsedConnection{}, &unsupportedParamError{param: key}
		}
	}

	if parsed.sslMode != "" && !validSSLMode(parsed.sslMode) {
		return parsedConnection{}, fmt.Errorf("connection URL has an unsupported sslmode %q", parsed.sslMode)
	}
	return parsed, nil
}

// parseSQLiteURL resolves a SQLite path. `sqlite:///abs/path.db`,
// `file:///abs/path.db`, `sqlite:relative.db`, and a bare path all work. The
// result is a filesystem path (no host/credentials), matching the existing
// path-based SQLite configuration.
func parseSQLiteURL(u *url.URL) (parsedConnection, error) {
	var path string
	switch strings.ToLower(u.Scheme) {
	case "file":
		// file:///abs/path → Path; file:relative → Opaque.
		if u.Opaque != "" {
			path = u.Opaque
		} else {
			path = u.Path
		}
	case "sqlite":
		if u.Opaque != "" {
			path = u.Opaque
		} else if u.Host != "" {
			// sqlite://relative/path (rare) or sqlite:///abs/path
			path = u.Host + u.Path
		} else {
			path = u.Path
		}
	default:
		path = u.Path
	}
	path = strings.TrimSpace(path)
	if path == "" {
		return parsedConnection{}, errors.New("SQLite connection URL must include a file path")
	}
	return parsedConnection{
		driver:       model.DriverSQLite,
		databaseName: path,
		sslMode:      "disable",
	}, nil
}

// connectionURLFields extracts the normalized fields from a request's URL (when
// provided) and merges them with the explicit request fields for the same
// driver. It returns the effective (driver, host, port, database, username,
// password, sslmode) to hand to normalizeRequest, or an error describing why the
// URL is not usable.
//
// Rules:
//   - If the URL scheme maps to a different engine than the request's driver, the
//     request is rejected (no silent reinterpretation).
//   - Explicit credential fields are ignored when a URL is supplied (the URL is
//     authoritative for host/port/db/user/password/sslmode); the driver must
//     still match.
func resolveConnectionFields(reqDriver, reqHost string, reqPort int, reqDatabase, reqUsername, reqPassword, reqSSLMode, connURL string) (driver, host string, port int, database, username, password, sslMode string, err error) {
	driver = strings.TrimSpace(reqDriver)
	if strings.TrimSpace(connURL) == "" {
		// Credentials method: pass through unchanged.
		return driver, reqHost, reqPort, reqDatabase, reqUsername, reqPassword, reqSSLMode, nil
	}

	parsed, perr := parseConnectionURL(connURL)
	if perr != nil {
		return "", "", 0, "", "", "", "", perr
	}
	if driver != "" && model.Driver(driver) != parsed.driver {
		return "", "", 0, "", "", "", "", fmt.Errorf("connection URL is for %q but the selected database type is %q", parsed.driver, driver)
	}
	// URL is authoritative for the connection parameters.
	return string(parsed.driver), parsed.host, parsed.port, parsed.databaseName,
		parsed.username, parsed.password, parsed.sslMode, nil
}
