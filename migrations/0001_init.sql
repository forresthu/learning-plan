-- Initial schema for Learning Plan.
-- IDs are app-generated text (UUID). Dates are 'YYYY-MM-DD' in the user's timezone.
-- Timestamps are ISO-8601 UTC strings.

CREATE TABLE users (
  id                    TEXT PRIMARY KEY,
  email                 TEXT NOT NULL UNIQUE,
  name                  TEXT,
  picture_url           TEXT,
  timezone              TEXT NOT NULL DEFAULT 'UTC',
  drive_root_folder_id  TEXT,
  refresh_token_enc     TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,          -- SHA-256 of the cookie token, never the token itself
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  user_agent  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE subjects (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  description      TEXT,
  color            TEXT NOT NULL DEFAULT '#4f46e5',
  icon             TEXT,
  target_date      TEXT,
  archived         INTEGER NOT NULL DEFAULT 0,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  drive_folder_id  TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_subjects_user ON subjects(user_id, archived, sort_order);

CREATE TABLE tasks (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id         TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  title              TEXT NOT NULL,
  notes              TEXT,
  start_date         TEXT,
  due_date           TEXT,
  estimate_minutes   INTEGER,
  priority           INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  status             TEXT NOT NULL DEFAULT 'todo'
                       CHECK (status IN ('todo', 'in_progress', 'done', 'skipped')),
  completed_at       TEXT,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  original_due_date  TEXT,
  reschedule_count   INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_tasks_user_due ON tasks(user_id, due_date);
CREATE INDEX idx_tasks_subject ON tasks(subject_id, status);

CREATE TABLE materials (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id     TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('link', 'drive_file', 'note')),
  title          TEXT NOT NULL,
  url            TEXT,
  drive_file_id  TEXT,
  mime_type      TEXT,
  size_bytes     INTEGER,
  description    TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_materials_user_subject ON materials(user_id, subject_id);

CREATE TABLE task_materials (
  task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  material_id  TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, material_id)
);
CREATE INDEX idx_task_materials_material ON task_materials(material_id);

-- Full-text search over subjects, tasks and materials, kept in sync by triggers.
CREATE VIRTUAL TABLE search_index USING fts5(
  entity_type UNINDEXED,
  entity_id   UNINDEXED,
  user_id     UNINDEXED,
  subject_id  UNINDEXED,
  title,
  body,
  tokenize = 'porter unicode61'
);

CREATE TRIGGER subjects_ai AFTER INSERT ON subjects BEGIN
  INSERT INTO search_index (entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ('subject', new.id, new.user_id, new.id, new.name, coalesce(new.description, ''));
END;
CREATE TRIGGER subjects_au AFTER UPDATE ON subjects BEGIN
  DELETE FROM search_index WHERE entity_type = 'subject' AND entity_id = old.id;
  INSERT INTO search_index (entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ('subject', new.id, new.user_id, new.id, new.name, coalesce(new.description, ''));
END;
CREATE TRIGGER subjects_ad AFTER DELETE ON subjects BEGIN
  DELETE FROM search_index WHERE entity_type = 'subject' AND entity_id = old.id;
END;

CREATE TRIGGER tasks_ai AFTER INSERT ON tasks BEGIN
  INSERT INTO search_index (entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ('task', new.id, new.user_id, new.subject_id, new.title, coalesce(new.notes, ''));
END;
CREATE TRIGGER tasks_au AFTER UPDATE OF title, notes, subject_id ON tasks BEGIN
  DELETE FROM search_index WHERE entity_type = 'task' AND entity_id = old.id;
  INSERT INTO search_index (entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ('task', new.id, new.user_id, new.subject_id, new.title, coalesce(new.notes, ''));
END;
CREATE TRIGGER tasks_ad AFTER DELETE ON tasks BEGIN
  DELETE FROM search_index WHERE entity_type = 'task' AND entity_id = old.id;
END;

CREATE TRIGGER materials_ai AFTER INSERT ON materials BEGIN
  INSERT INTO search_index (entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ('material', new.id, new.user_id, new.subject_id, new.title,
          coalesce(new.description, '') || ' ' || coalesce(new.url, ''));
END;
CREATE TRIGGER materials_au AFTER UPDATE ON materials BEGIN
  DELETE FROM search_index WHERE entity_type = 'material' AND entity_id = old.id;
  INSERT INTO search_index (entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ('material', new.id, new.user_id, new.subject_id, new.title,
          coalesce(new.description, '') || ' ' || coalesce(new.url, ''));
END;
CREATE TRIGGER materials_ad AFTER DELETE ON materials BEGIN
  DELETE FROM search_index WHERE entity_type = 'material' AND entity_id = old.id;
END;
