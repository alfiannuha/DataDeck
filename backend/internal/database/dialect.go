package database

import (
	"strings"

	"github.com/datadeck/datadeck/backend/internal/model"
)

// dialect centralizes engine-specific SQL generation that the generic
// manager/engine code needs: identifier quoting, table qualification,
// pagination, "LIMIT 1" reads, and default-schema resolution. It is derived from
// a connector's advertised Capabilities so a new driver only has to declare its
// capabilities, not fork the engine.
type dialect struct {
	quote         string
	bracket       bool
	offsetFetch   bool
	defaultSchema string
}

func dialectFor(caps model.Capabilities) dialect {
	d := dialect{
		quote:         caps.IdentifierQuote,
		bracket:       caps.BracketQuote,
		offsetFetch:   caps.Pagination == "offset_fetch",
		defaultSchema: caps.DefaultSchema,
	}
	if d.quote == "" {
		d.quote = `"`
	}
	return d
}

// quoteIdentifier quotes one identifier, doubling embedded quote characters.
func (d dialect) quoteIdentifier(identifier string) string {
	if d.bracket {
		return "[" + strings.ReplaceAll(identifier, "]", "]]") + "]"
	}
	return d.quote + strings.ReplaceAll(identifier, d.quote, d.quote+d.quote) + d.quote
}

// qualify builds a possibly schema-qualified object name.
func (d dialect) qualify(schema, table string) string {
	if schema == "" {
		return d.quoteIdentifier(table)
	}
	return d.quoteIdentifier(schema) + "." + d.quoteIdentifier(table)
}

// resolveSchema returns the schema to use for SQL generation. Engines with a
// default schema (SQL Server: dbo) qualify unqualified/bare tables so operations
// never depend on the connection's default schema. Engines without a schema
// level (MySQL/SQLite) return "".
func (d dialect) resolveSchema(requested string, driver model.Driver) string {
	if driver == model.DriverPostgres {
		return requested
	}
	if d.defaultSchema != "" {
		if requested != "" {
			return requested
		}
		return d.defaultSchema
	}
	return ""
}

// limitOneSql wraps a "SELECT projection FROM table [where]" so it returns at
// most one row using the engine's idiom: TOP 1 for T-SQL, LIMIT 1 otherwise.
func (d dialect) limitOneSql(projection, target, where string) string {
	if d.offsetFetch {
		// SQL Server: SELECT TOP 1 <projection> FROM <target> <where>
		return "SELECT TOP 1 " + projection + " FROM " + target + where
	}
	return "SELECT " + projection + " FROM " + target + where + " LIMIT 1"
}

// pageSql assembles the paged SELECT. orderBy must be non-empty for
// OFFSET/FETCH; callers guarantee a deterministic ORDER BY for offset_fetch
// engines (see orderClause).
func (d dialect) pageSql(projection, target, where, orderBy string, limit, offset int) string {
	if d.offsetFetch {
		// SQL Server requires ORDER BY for OFFSET/FETCH.
		if orderBy == "" {
			orderBy = " ORDER BY (SELECT NULL)"
		}
		return "SELECT " + projection + " FROM " + target + where + orderBy +
			" OFFSET " + itoa(offset) + " ROWS FETCH NEXT " + itoa(limit) + " ROWS ONLY"
	}
	return "SELECT " + projection + " FROM " + target + where + orderBy +
		" LIMIT " + itoa(limit) + " OFFSET " + itoa(offset)
}

// itoa is a tiny local integer formatter kept here to avoid importing strconv
// in several call sites (the values are always non-negative ints).
func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

// outputInserted builds the T-SQL OUTPUT INSERTED.<col> list for an INSERT,
// using bracket-quoted identifiers. It reuses the dialect's quoting.
func outputInserted(d dialect, columns []model.Column) string {
	parts := make([]string, len(columns))
	for i, column := range columns {
		parts[i] = "INSERTED." + d.quoteIdentifier(column.Name)
	}
	return strings.Join(parts, ", ")
}
