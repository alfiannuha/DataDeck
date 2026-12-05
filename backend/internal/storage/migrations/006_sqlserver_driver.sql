-- 006_sqlserver_driver.sql — allow the "sqlserver" engine (v0.7.8).
--
-- The original connection_profiles CHECK constraint only lists
-- ('postgres','mysql','sqlite'). SQLite cannot alter a CHECK constraint in
-- place, so this is the standard 12-step table rebuild: create a new table with
-- the expanded constraint, copy every row, drop the old, rename. All columns
-- added by migrations 003/004/005 (color, sort_order, group_id) and their
-- indexes are preserved. No user data is modified.

PRAGMA foreign_keys = OFF;

CREATE TABLE connection_profiles_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    driver TEXT NOT NULL CHECK(driver IN ('postgres', 'mysql', 'sqlite', 'sqlserver')),
    host TEXT,
    port INTEGER,
    database_name TEXT NOT NULL,
    username TEXT,
    encrypted_password TEXT,
    ssl_mode TEXT DEFAULT 'disable',
    ssh_enabled INTEGER DEFAULT 0,
    ssh_host TEXT,
    ssh_port INTEGER,
    ssh_username TEXT,
    ssh_encrypted_password TEXT,
    ssh_key_path TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    color TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    group_id TEXT REFERENCES connection_groups(id) ON DELETE SET NULL
);

INSERT INTO connection_profiles_new (
    id, name, driver, host, port, database_name, username, encrypted_password,
    ssl_mode, ssh_enabled, ssh_host, ssh_port, ssh_username,
    ssh_encrypted_password, ssh_key_path, created_at, updated_at,
    color, sort_order, group_id
)
SELECT
    id, name, driver, host, port, database_name, username, encrypted_password,
    ssl_mode, ssh_enabled, ssh_host, ssh_port, ssh_username,
    ssh_encrypted_password, ssh_key_path, created_at, updated_at,
    color, sort_order, group_id
FROM connection_profiles;

DROP TABLE connection_profiles;

ALTER TABLE connection_profiles_new RENAME TO connection_profiles;

CREATE INDEX IF NOT EXISTS idx_connection_profiles_sort
    ON connection_profiles(sort_order, name, id);
CREATE INDEX IF NOT EXISTS idx_connection_profiles_group
    ON connection_profiles(group_id, sort_order);

PRAGMA foreign_keys = ON;
