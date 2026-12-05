package database

import (
	"context"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/shopspring/decimal"

	"github.com/datadeck/datadeck/backend/internal/model"
)

// SQLServer Execute/ExecuteArgs (v0.7.8). Row vs non-row is decided by the
// database (a result set has columns). T-SQL uses "@pN" placeholders, but the
// connector is built with NewConnectorWithProcessQueryText so the shared "?"
// builder works; database/sql binds the args positionally.

func (SQLServer) Execute(ctx context.Context, db *sql.DB, sqlText string) (model.QueryResult, error) {
	return (SQLServer{}).ExecuteArgs(ctx, db, sqlText, nil)
}

func (SQLServer) ExecuteArgs(ctx context.Context, db *sql.DB, sqlText string, args []any) (model.QueryResult, error) {
	var result model.QueryResult

	conn, err := db.Conn(ctx)
	if err != nil {
		if isConnectionLoss(err) {
			return result, fmt.Errorf("%w: %w", ErrConnection, err)
		}
		return result, fmt.Errorf("acquire connection: %w", err)
	}
	defer func() { _ = conn.Close() }()

	start := time.Now()
	err = executeSQLServerQuery(ctx, conn, sqlText, args, &result)
	result.ExecutionTimeMS = time.Since(start).Milliseconds()
	if err != nil {
		converted := sqlServerSQLError(err)
		if _, ok := asSQLError(converted); !ok &&
			(isConnectionLoss(converted) || isSQLServerConnectionError(converted)) {
			return result, fmt.Errorf("%w: %w", ErrConnection, converted)
		}
		return result, converted
	}
	return result, nil
}

func executeSQLServerQuery(ctx context.Context, conn *sql.Conn, sqlText string, args []any, result *model.QueryResult) error {
	queryCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	rows, err := conn.QueryContext(queryCtx, sqlText, args...)
	if err != nil {
		return err
	}

	columnTypes, err := rows.ColumnTypes()
	if err != nil {
		rows.Close()
		return err
	}
	typeNames := make([]string, len(columnTypes))
	result.Columns = make([]model.QueryColumn, 0, len(columnTypes))
	for i, columnType := range columnTypes {
		typeName := strings.ToLower(columnType.DatabaseTypeName())
		typeNames[i] = typeName
		result.Columns = append(result.Columns, model.QueryColumn{
			Name: columnType.Name(),
			Type: strings.ToUpper(columnType.DatabaseTypeName()),
		})
	}

	buffer := newResultBuffer(MaxResultBytes)
	values := make([]any, len(columnTypes))
	scanTargets := make([]any, len(columnTypes))
	for i := range values {
		scanTargets[i] = &values[i]
	}

	for rows.Next() {
		if err := rows.Scan(scanTargets...); err != nil {
			rows.Close()
			return fmt.Errorf("scan row: %w", err)
		}
		row := make([]any, len(values))
		for i, value := range values {
			row[i] = encodeSQLServerValue(typeNames[i], value)
		}
		if !buffer.add(row) {
			result.Truncated = true
			cancel()
			break
		}
	}
	if !result.Truncated {
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
	}
	rows.Close()

	result.Rows = buffer.rows
	if len(columnTypes) > 0 {
		result.RowsAffected = int64(len(buffer.rows))
		return nil
	}

	// Non-row statement (INSERT/UPDATE/DELETE/DDL): go-mssqldb reports affected
	// rows via the result; for a rows-less query there is nothing to scan.
	if !result.Truncated {
		result.RowsAffected = 0
	}
	return nil
}

// encodeSQLServerValue converts a decoded SQL Server value into a JSON-safe
// value using the column's database type name. Values are never coerced to lose
// precision: decimal/money use exact strings, bigint is a string, binary is
// base64, GUIDs render as canonical UUIDs, timestamps keep their semantics.
func encodeSQLServerValue(typeName string, value any) any {
	if value == nil {
		return nil
	}
	switch typeName {
	case "bigint", "int", "smallint", "tinyint":
		return sqlServerIntegerToString(value)
	case "decimal", "numeric":
		return sqlServerDecimalString(value)
	case "money", "smallmoney":
		return sqlServerDecimalString(value)
	case "bit":
		if b, ok := value.(bool); ok {
			return b
		}
		return value
	case "float", "real":
		switch v := value.(type) {
		case float64:
			return v
		case float32:
			return float64(v)
		}
		return fmt.Sprintf("%v", value)
	case "uniqueidentifier":
		return sqlServerGUID(value)
	case "date":
		if t, ok := value.(time.Time); ok {
			return t.Format("2006-01-02")
		}
		return sqlServerStringify(value)
	case "time":
		if t, ok := value.(time.Time); ok {
			return t.Format("15:04:05.9999999")
		}
		return sqlServerStringify(value)
	case "datetime", "smalldatetime", "datetime2":
		if t, ok := value.(time.Time); ok {
			// No offset semantics: render the wall-clock value verbatim.
			return t.Format("2006-01-02T15:04:05.9999999")
		}
		return sqlServerStringify(value)
	case "datetimeoffset":
		if t, ok := value.(time.Time); ok {
			// Preserve the offset (RFC3339 keeps location/offset).
			return t.Format(time.RFC3339Nano)
		}
		return sqlServerStringify(value)
	case "binary", "varbinary", "image", "rowversion", "timestamp":
		if b, ok := value.([]byte); ok {
			return hex.EncodeToString(b)
		}
		return sqlServerStringify(value)
	case "xml":
		if b, ok := value.([]byte); ok {
			return string(b)
		}
		return sqlServerStringify(value)
	}
	return defaultEncodeSQLServer(value)
}

func sqlServerIntegerToString(value any) any {
	switch v := value.(type) {
	case int64:
		return strconv.FormatInt(v, 10)
	case int32:
		return strconv.FormatInt(int64(v), 10)
	case int16:
		return strconv.FormatInt(int64(v), 10)
	case int:
		return strconv.Itoa(v)
	case uint8:
		return strconv.FormatUint(uint64(v), 10)
	default:
		return fmt.Sprintf("%v", value)
	}
}

// sqlServerDecimalString preserves exact decimal/money precision using the
// driver's decimal.Decimal (never float).
func sqlServerDecimalString(value any) any {
	switch v := value.(type) {
	case decimal.Decimal:
		return v.String()
	case *decimal.Decimal:
		return v.String()
	case string:
		return v
	case []byte:
		return string(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	default:
		if s, ok := value.(fmt.Stringer); ok {
			return s.String()
		}
		return fmt.Sprintf("%v", value)
	}
}

func sqlServerGUID(value any) any {
	switch v := value.(type) {
	case []byte:
		if len(v) == 16 {
			// SQL Server stores uniqueidentifier with a mixed-endian layout:
			// the first three groups are little-endian.
			d1 := uint32(v[3])<<24 | uint32(v[2])<<16 | uint32(v[1])<<8 | uint32(v[0])
			d2 := uint16(v[5])<<8 | uint16(v[4])
			d3 := uint16(v[7])<<8 | uint16(v[6])
			return fmt.Sprintf("%08x-%04x-%04x-%02x%02x-%02x%02x%02x%02x%02x%02x",
				d1, d2, d3, v[8], v[9], v[10], v[11], v[12], v[13], v[14], v[15])
		}
		return hex.EncodeToString(v)
	case string:
		return v
	default:
		if s, ok := value.(fmt.Stringer); ok {
			return s.String()
		}
		return fmt.Sprintf("%v", value)
	}
}

func sqlServerStringify(value any) any {
	switch v := value.(type) {
	case string:
		return v
	case []byte:
		return string(v)
	default:
		return fmt.Sprintf("%v", value)
	}
}

func defaultEncodeSQLServer(value any) any {
	switch v := value.(type) {
	case []byte:
		// Unknown-type bytes: hex is the safest, unambiguous representation.
		return hex.EncodeToString(v)
	case time.Time:
		return v.Format(time.RFC3339Nano)
	case decimal.Decimal:
		return v.String()
	case string, bool, int, int8, int16, int32, int64, uint8, uint16, uint32, uint64, float32, float64:
		return v
	case json.RawMessage:
		return v
	case fmt.Stringer:
		return v.String()
	default:
		return fmt.Sprintf("%v", v)
	}
}

// sqlServerSQLError converts a go-mssqldb error into the neutral SQLError.
func sqlServerSQLError(err error) error {
	if err == nil {
		return nil
	}
	var mssqlErr interface{ SQLErrorNumber() int32 }
	if errors.As(err, &mssqlErr) {
		return &SQLError{
			Driver:  model.DriverSQLServer,
			Code:    strconv.Itoa(int(mssqlErr.SQLErrorNumber())),
			Message: err.Error(),
			Syntax:  mssqlErr.SQLErrorNumber() == 102 || mssqlErr.SQLErrorNumber() == 156,
		}
	}
	return err
}

func isSQLServerConnectionError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unable to open tcp connection") ||
		strings.Contains(msg, "login failed") ||
		strings.Contains(msg, "network-related")
}
