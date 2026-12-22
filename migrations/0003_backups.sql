-- Automatic Drive backups (M6).
ALTER TABLE users ADD COLUMN backup_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN backup_folder_id TEXT;
ALTER TABLE users ADD COLUMN last_backup_at TEXT;
-- SHA-256 of the last backed-up data, so unchanged weeks don't create a new file.
ALTER TABLE users ADD COLUMN last_backup_hash TEXT;
ALTER TABLE users ADD COLUMN last_backup_error TEXT;
