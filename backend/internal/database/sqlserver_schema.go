package database

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/datadeck/datadeck/backend/internal/model"
)

// introspectSQLServer reads the current database's user schemas/tables/columns
// and their PK/FK/index metadata from the SQL Server system catalog. All joins
// are keyed on object_id + column id so nothing is duplicated by a bad join.
// The connection targets a single database, so exactly one model.Database is
// returned (with Schemas populated).
func introspectSQLServer(ctx context.Context, db *sql.DB) ([]model.Database, error) {
	var databaseName string
	if err := db.QueryRowContext(ctx, `SELECT DB_NAME()`).Scan(&databaseName); err != nil {
		return nil, fmt.Errorf("read current database: %w", err)
	}

	schemaNames, err := sqlServerSchemaNames(ctx, db)
	if err != nil {
		return nil, err
	}

	builder := newSchemaBuilder()
	for _, name := range schemaNames {
		builder.ensureSchema(name)
	}
	if err := sqlServerTables(ctx, db, builder); err != nil {
		return nil, err
	}
	if err := sqlServerColumns(ctx, db, builder); err != nil {
		return nil, err
	}
	if err := sqlServerPrimaryKeys(ctx, db, builder); err != nil {
		return nil, err
	}
	if err := sqlServerForeignKeys(ctx, db, builder); err != nil {
		return nil, err
	}
	if err := sqlServerIndexes(ctx, db, builder); err != nil {
		return nil, err
	}

	return []model.Database{{Name: databaseName, Schemas: builder.schemas()}}, nil
}

// sqlServerSchemaNames lists user schemas (excludes the sys/information_schema
// and the fixed database roles' schemas).
func sqlServerSchemaNames(ctx context.Context, db *sql.DB) ([]string, error) {
	rows, err := db.QueryContext(ctx,
		`SELECT name FROM sys.schemas
		 WHERE name NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest')
		   AND name NOT LIKE 'db\_%' ESCAPE '\'
		 ORDER BY name`)
	if err != nil {
		return nil, fmt.Errorf("list schemas: %w", err)
	}
	defer rows.Close()
	names := make([]string, 0)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("scan schema: %w", err)
		}
		names = append(names, name)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate schemas: %w", err)
	}
	return names, nil
}

// sqlServerTables lists user tables and views, classified into the neutral
// relation types.
func sqlServerTables(ctx context.Context, db *sql.DB, builder *schemaBuilder) error {
	rows, err := db.QueryContext(ctx,
		`SELECT s.name AS schema_name, o.name AS table_name, o.type
		 FROM sys.objects o
		 JOIN sys.schemas s ON s.schema_id = o.schema_id
		 WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0
		 ORDER BY s.name, o.name`)
	if err != nil {
		return fmt.Errorf("list tables: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var schema, table, objectType string
		if err := rows.Scan(&schema, &table, &objectType); err != nil {
			return fmt.Errorf("scan table: %w", err)
		}
		builder.ensureTable(schema, table, sqlServerRelationType(objectType))
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate tables: %w", err)
	}
	return nil
}

func sqlServerColumns(ctx context.Context, db *sql.DB, builder *schemaBuilder) error {
	rows, err := db.QueryContext(ctx,
		`SELECT s.name, o.name, c.name, ty.name, c.is_nullable, c.column_id,
		        c.is_identity, c.is_computed,
		        dc.definition AS default_definition,
		        CASE WHEN ty.name IN ('varchar','char','varbinary','binary')
		             THEN c.max_length ELSE NULL END AS length,
		        c.precision, c.scale
		 FROM sys.columns c
		 JOIN sys.objects o ON o.object_id = c.object_id
		 JOIN sys.schemas s ON s.schema_id = o.schema_id
		 JOIN sys.types ty ON ty.user_type_id = c.user_type_id
		 LEFT JOIN sys.default_constraints dc
		        ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
		 WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0
		 ORDER BY s.name, o.name, c.column_id`)
	if err != nil {
		return fmt.Errorf("list columns: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			schema, table, column, dataType string
			nullable, identity, computed    bool
			position                        int
			defaultDef                      sql.NullString
			length                          sql.NullInt64
			precision, scale                int
		)
		if err := rows.Scan(&schema, &table, &column, &dataType, &nullable, &position,
			&identity, &computed, &defaultDef, &length, &precision, &scale); err != nil {
			return fmt.Errorf("scan column: %w", err)
		}
		t := builder.table(schema, table)
		if t == nil {
			continue
		}
		displayType := sqlServerDisplayType(dataType, length, precision, scale)
		t.Columns = append(t.Columns, model.Column{
			Name:            column,
			DataType:        displayType,
			Nullable:        nullable,
			Default:         stringPtr(defaultDef),
			OrdinalPosition: position,
			Generated:       computed,
			Identity:        identity,
		})
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate columns: %w", err)
	}
	return nil
}

func sqlServerPrimaryKeys(ctx context.Context, db *sql.DB, builder *schemaBuilder) error {
	rows, err := db.QueryContext(ctx,
		`SELECT s.name, o.name, kc.name, c.name, ic.key_ordinal
		 FROM sys.key_constraints kc
		 JOIN sys.objects o ON o.object_id = kc.parent_object_id
		 JOIN sys.schemas s ON s.schema_id = o.schema_id
		 JOIN sys.index_columns ic
		   ON ic.object_id = o.object_id AND ic.index_id = kc.unique_index_id
		 JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
		 WHERE kc.type = 'PK' AND o.is_ms_shipped = 0
		 ORDER BY s.name, o.name, ic.key_ordinal`)
	if err != nil {
		return fmt.Errorf("list primary keys: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var schema, table, constraint, column string
		var ordinal int
		if err := rows.Scan(&schema, &table, &constraint, &column, &ordinal); err != nil {
			return fmt.Errorf("scan primary key: %w", err)
		}
		t := builder.table(schema, table)
		if t == nil {
			continue
		}
		if t.PrimaryKey == nil || t.PrimaryKey.Name != constraint {
			t.PrimaryKey = &model.PrimaryKey{Name: constraint, Columns: []string{}}
		}
		t.PrimaryKey.Columns = append(t.PrimaryKey.Columns, column)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate primary keys: %w", err)
	}
	return nil
}

func sqlServerForeignKeys(ctx context.Context, db *sql.DB, builder *schemaBuilder) error {
	rows, err := db.QueryContext(ctx,
		`SELECT s.name, o.name, fk.name, c.name,
		        rs.name AS ref_schema, ro.name AS ref_table, rc.name AS ref_column,
		        fkc.constraint_column_id
		 FROM sys.foreign_keys fk
		 JOIN sys.objects o ON o.object_id = fk.parent_object_id
		 JOIN sys.schemas s ON s.schema_id = o.schema_id
		 JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
		 JOIN sys.columns c ON c.object_id = fkc.parent_object_id AND c.column_id = fkc.parent_column_id
		 JOIN sys.objects ro ON ro.object_id = fkc.referenced_object_id
		 JOIN sys.schemas rs ON rs.schema_id = ro.schema_id
		 JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id
		 WHERE o.is_ms_shipped = 0
		 ORDER BY s.name, o.name, fk.name, fkc.constraint_column_id`)
	if err != nil {
		return fmt.Errorf("list foreign keys: %w", err)
	}
	defer rows.Close()
	var (
		current     *model.ForeignKey
		currentKey  tableKey
		currentName string
	)
	for rows.Next() {
		var schema, table, constraint, column, refSchema, refTable, refColumn string
		var ordinal int
		if err := rows.Scan(&schema, &table, &constraint, &column, &refSchema, &refTable, &refColumn, &ordinal); err != nil {
			return fmt.Errorf("scan foreign key: %w", err)
		}
		t := builder.table(schema, table)
		if t == nil {
			continue
		}
		key := tableKey{schema: schema, table: table}
		if current == nil || key != currentKey || constraint != currentName {
			t.ForeignKeys = append(t.ForeignKeys, model.ForeignKey{
				Name:              constraint,
				Columns:           []string{},
				ReferencedSchema:  refSchema,
				ReferencedTable:   refTable,
				ReferencedColumns: []string{},
			})
			current = &t.ForeignKeys[len(t.ForeignKeys)-1]
			currentKey, currentName = key, constraint
		}
		current.Columns = append(current.Columns, column)
		current.ReferencedColumns = append(current.ReferencedColumns, refColumn)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate foreign keys: %w", err)
	}
	return nil
}

func sqlServerIndexes(ctx context.Context, db *sql.DB, builder *schemaBuilder) error {
	rows, err := db.QueryContext(ctx,
		`SELECT s.name, o.name, i.name, i.is_unique, i.is_primary_key, c.name, ic.key_ordinal
		 FROM sys.indexes i
		 JOIN sys.objects o ON o.object_id = i.object_id
		 JOIN sys.schemas s ON s.schema_id = o.schema_id
		 JOIN sys.index_columns ic
		   ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
		 JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
		 WHERE o.type = 'U' AND o.is_ms_shipped = 0 AND i.name IS NOT NULL
		 ORDER BY s.name, o.name, i.name, ic.key_ordinal`)
	if err != nil {
		return fmt.Errorf("list indexes: %w", err)
	}
	defer rows.Close()
	var (
		current     *model.Index
		currentKey  tableKey
		currentName string
	)
	for rows.Next() {
		var (
			schema, table, index, column string
			unique, primary              bool
			ordinal                      int
		)
		if err := rows.Scan(&schema, &table, &index, &unique, &primary, &column, &ordinal); err != nil {
			return fmt.Errorf("scan index: %w", err)
		}
		t := builder.table(schema, table)
		if t == nil {
			continue
		}
		key := tableKey{schema: schema, table: table}
		if current == nil || key != currentKey || index != currentName {
			t.Indexes = append(t.Indexes, model.Index{
				Name:    index,
				Unique:  unique,
				Primary: primary,
				Columns: []string{},
			})
			current = &t.Indexes[len(t.Indexes)-1]
			currentKey, currentName = key, index
		}
		current.Columns = append(current.Columns, column)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate indexes: %w", err)
	}
	return nil
}

func sqlServerRelationType(objectType string) string {
	switch objectType {
	case "U":
		return "BASE TABLE"
	case "V":
		return "VIEW"
	default:
		return objectType
	}
}

// sqlServerDisplayType renders a readable type string like varchar(50),
// decimal(18,2), nvarchar(max).
func sqlServerDisplayType(dataType string, length sql.NullInt64, precision, scale int) string {
	switch dataType {
	case "varchar", "char", "nvarchar", "nchar", "varbinary", "binary":
		if length.Valid && length.Int64 < 0 {
			return dataType + "(max)"
		}
		if length.Valid {
			// nchar/nvarchar report byte length; divide by 2 for character count.
			if dataType == "nvarchar" || dataType == "nchar" {
				return fmt.Sprintf("%s(%d)", dataType, length.Int64/2)
			}
			return fmt.Sprintf("%s(%d)", dataType, length.Int64)
		}
		return dataType
	case "decimal", "numeric":
		return fmt.Sprintf("%s(%d,%d)", dataType, precision, scale)
	}
	return dataType
}

// ListDatabases implements DatabaseLister for SQL Server: it reads sys.databases
// on the current connection and returns the databases the login can see.
func (SQLServer) ListDatabases(ctx context.Context, db *sql.DB) ([]model.DatabaseInfo, error) {
	rows, err := db.QueryContext(ctx,
		`SELECT name FROM sys.databases WHERE database_id > 4 ORDER BY name`)
	if err != nil {
		return nil, fmt.Errorf("list databases: %w", err)
	}
	defer rows.Close()
	out := make([]model.DatabaseInfo, 0)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("scan database: %w", err)
		}
		out = append(out, model.DatabaseInfo{Name: name, BootstrapCandidate: name == "master"})
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate databases: %w", err)
	}
	return out, nil
}
