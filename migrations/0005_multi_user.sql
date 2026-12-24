-- Changes for running the app with many users.

-- 1. Search index: find a row by its rowid instead of scanning the whole index.
-- FTS5 can't look up its UNINDEXED columns, so every edit or delete used to read every user's rows.
-- search_docs maps each subject/task/material to its rowid in search_index.
CREATE TABLE search_docs (
  id           INTEGER PRIMARY KEY,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  UNIQUE (entity_type, entity_id)
);

DROP TRIGGER subjects_ai;
DROP TRIGGER subjects_au;
DROP TRIGGER subjects_ad;
DROP TRIGGER tasks_ai;
DROP TRIGGER tasks_au;
DROP TRIGGER tasks_ad;
DROP TRIGGER materials_ai;
DROP TRIGGER materials_au;
DROP TRIGGER materials_ad;

-- Rebuild the index (it only holds copies of data in the other tables).
DELETE FROM search_index;
INSERT INTO search_docs (entity_type, entity_id) SELECT 'subject', id FROM subjects;
INSERT INTO search_docs (entity_type, entity_id) SELECT 'task', id FROM tasks;
INSERT INTO search_docs (entity_type, entity_id) SELECT 'material', id FROM materials;
INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  SELECT d.id, 'subject', s.id, s.user_id, s.id, s.name, coalesce(s.description, '')
    FROM subjects s JOIN search_docs d ON d.entity_type = 'subject' AND d.entity_id = s.id;
INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  SELECT d.id, 'task', t.id, t.user_id, t.subject_id, t.title, coalesce(t.notes, '')
    FROM tasks t JOIN search_docs d ON d.entity_type = 'task' AND d.entity_id = t.id;
INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  SELECT d.id, 'material', m.id, m.user_id, m.subject_id, m.title, coalesce(m.description, '') || ' ' || coalesce(m.url, '')
    FROM materials m JOIN search_docs d ON d.entity_type = 'material' AND d.entity_id = m.id;

CREATE TRIGGER subjects_ai AFTER INSERT ON subjects BEGIN
  INSERT INTO search_docs (entity_type, entity_id) VALUES ('subject', new.id);
  INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ((SELECT id FROM search_docs WHERE entity_type = 'subject' AND entity_id = new.id),
          'subject', new.id, new.user_id, new.id, new.name, coalesce(new.description, ''));
END;
CREATE TRIGGER subjects_au AFTER UPDATE OF name, description ON subjects BEGIN
  DELETE FROM search_index WHERE rowid = (SELECT id FROM search_docs WHERE entity_type = 'subject' AND entity_id = old.id);
  INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ((SELECT id FROM search_docs WHERE entity_type = 'subject' AND entity_id = new.id),
          'subject', new.id, new.user_id, new.id, new.name, coalesce(new.description, ''));
END;
CREATE TRIGGER subjects_ad AFTER DELETE ON subjects BEGIN
  DELETE FROM search_index WHERE rowid = (SELECT id FROM search_docs WHERE entity_type = 'subject' AND entity_id = old.id);
  DELETE FROM search_docs WHERE entity_type = 'subject' AND entity_id = old.id;
END;

CREATE TRIGGER tasks_ai AFTER INSERT ON tasks BEGIN
  INSERT INTO search_docs (entity_type, entity_id) VALUES ('task', new.id);
  INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ((SELECT id FROM search_docs WHERE entity_type = 'task' AND entity_id = new.id),
          'task', new.id, new.user_id, new.subject_id, new.title, coalesce(new.notes, ''));
END;
CREATE TRIGGER tasks_au AFTER UPDATE OF title, notes, subject_id ON tasks BEGIN
  DELETE FROM search_index WHERE rowid = (SELECT id FROM search_docs WHERE entity_type = 'task' AND entity_id = old.id);
  INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ((SELECT id FROM search_docs WHERE entity_type = 'task' AND entity_id = new.id),
          'task', new.id, new.user_id, new.subject_id, new.title, coalesce(new.notes, ''));
END;
CREATE TRIGGER tasks_ad AFTER DELETE ON tasks BEGIN
  DELETE FROM search_index WHERE rowid = (SELECT id FROM search_docs WHERE entity_type = 'task' AND entity_id = old.id);
  DELETE FROM search_docs WHERE entity_type = 'task' AND entity_id = old.id;
END;

CREATE TRIGGER materials_ai AFTER INSERT ON materials BEGIN
  INSERT INTO search_docs (entity_type, entity_id) VALUES ('material', new.id);
  INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ((SELECT id FROM search_docs WHERE entity_type = 'material' AND entity_id = new.id),
          'material', new.id, new.user_id, new.subject_id, new.title, coalesce(new.description, '') || ' ' || coalesce(new.url, ''));
END;
CREATE TRIGGER materials_au AFTER UPDATE OF title, description, url, subject_id ON materials BEGIN
  DELETE FROM search_index WHERE rowid = (SELECT id FROM search_docs WHERE entity_type = 'material' AND entity_id = old.id);
  INSERT INTO search_index (rowid, entity_type, entity_id, user_id, subject_id, title, body)
  VALUES ((SELECT id FROM search_docs WHERE entity_type = 'material' AND entity_id = new.id),
          'material', new.id, new.user_id, new.subject_id, new.title, coalesce(new.description, '') || ' ' || coalesce(new.url, ''));
END;
CREATE TRIGGER materials_ad AFTER DELETE ON materials BEGIN
  DELETE FROM search_index WHERE rowid = (SELECT id FROM search_docs WHERE entity_type = 'material' AND entity_id = old.id);
  DELETE FROM search_docs WHERE entity_type = 'material' AND entity_id = old.id;
END;

-- 2. Backups run a few users at a time; this records whose turn has been taken.
ALTER TABLE users ADD COLUMN last_backup_check_at TEXT;

-- 3. App-wide daily count of AI requests. Kept apart from ai_usage so deleting an account doesn't lower it.
CREATE TABLE ai_usage_total (
  day    TEXT PRIMARY KEY,             -- 'YYYY-MM-DD' (UTC)
  count  INTEGER NOT NULL DEFAULT 0
);
