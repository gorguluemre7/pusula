// İlk şema. Tarih alanları:
//  - *_at   : UTC ISO 8601 zaman damgası (2026-12-03T10:15:00.000Z)
//  - start_date / due_date / remind_at : yerel saat, "YYYY-MM-DD" veya "YYYY-MM-DDTHH:mm"
export default /* sql */ `
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE users (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT,
  color      TEXT NOT NULL DEFAULT '#64748b',
  is_me      INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE workspaces (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  position   REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE spaces (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  color        TEXT,
  icon         TEXT,
  position     REAL NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_spaces_ws ON spaces(workspace_id, position);

CREATE TABLE folders (
  id         TEXT PRIMARY KEY,
  space_id   TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  color      TEXT,
  position   REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_folders_space ON folders(space_id, position);

CREATE TABLE lists (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  folder_id   TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  color       TEXT,
  description TEXT NOT NULL DEFAULT '',
  position    REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_lists_space ON lists(space_id, folder_id, position);

CREATE TABLE statuses (
  id       TEXT PRIMARY KEY,
  list_id  TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  color    TEXT NOT NULL,
  type     TEXT NOT NULL CHECK (type IN ('open', 'active', 'review', 'done')),
  position REAL NOT NULL DEFAULT 0
);
CREATE INDEX idx_statuses_list ON statuses(list_id, position);

CREATE TABLE tasks (
  id           TEXT PRIMARY KEY,
  num          INTEGER NOT NULL UNIQUE,
  list_id      TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  parent_id    TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  status_id    TEXT NOT NULL REFERENCES statuses(id),
  priority     INTEGER CHECK (priority BETWEEN 1 AND 4),
  start_date   TEXT,
  due_date     TEXT,
  estimate_min INTEGER,
  position     REAL NOT NULL DEFAULT 0,
  recurrence   TEXT,
  completed_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT,
  -- Silmeyi başlatan kök görev (alt görevler üst görevle birlikte silinince)
  deleted_by   TEXT
);
CREATE INDEX idx_tasks_list   ON tasks(list_id, parent_id, position);
CREATE INDEX idx_tasks_parent ON tasks(parent_id);
CREATE INDEX idx_tasks_status ON tasks(status_id);
CREATE INDEX idx_tasks_due    ON tasks(due_date);

CREATE TABLE task_assignees (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX idx_assignees_user ON task_assignees(user_id);

CREATE TABLE tags (
  id       TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name     TEXT NOT NULL COLLATE NOCASE,
  color    TEXT NOT NULL,
  UNIQUE (space_id, name)
);

CREATE TABLE task_tags (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
);
CREATE INDEX idx_task_tags_tag ON task_tags(tag_id);

CREATE TABLE checklist_items (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  position   REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_checklist_task ON checklist_items(task_id, position);

CREATE TABLE task_dependencies (
  task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (task_id, depends_on_id),
  CHECK (task_id <> depends_on_id)
);
CREATE INDEX idx_deps_on ON task_dependencies(depends_on_id);

CREATE TABLE attachments (
  id          TEXT PRIMARY KEY,
  task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  file_name   TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime        TEXT,
  size        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_attachments_task ON attachments(task_id);

CREATE TABLE comments (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  body       TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT 'app',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_comments_task ON comments(task_id, created_at);

CREATE TABLE activity (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL,
  field       TEXT,
  old_value   TEXT,
  new_value   TEXT,
  user_id     TEXT,
  source      TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_activity_task ON activity(task_id, id);

CREATE TABLE time_entries (
  id           TEXT PRIMARY KEY,
  task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  started_at   TEXT NOT NULL,
  ended_at     TEXT,
  duration_sec INTEGER,
  note         TEXT NOT NULL DEFAULT '',
  source       TEXT NOT NULL DEFAULT 'app',
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_time_task ON time_entries(task_id);
CREATE INDEX idx_time_running ON time_entries(ended_at) WHERE ended_at IS NULL;

CREATE TABLE custom_fields (
  id         TEXT PRIMARY KEY,
  list_id    TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('text', 'number', 'date', 'dropdown', 'checkbox')),
  options    TEXT NOT NULL DEFAULT '[]',
  position   REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_custom_fields_list ON custom_fields(list_id, position);

CREATE TABLE custom_field_values (
  task_id  TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  field_id TEXT NOT NULL REFERENCES custom_fields(id) ON DELETE CASCADE,
  value    TEXT,
  PRIMARY KEY (task_id, field_id)
);

CREATE TABLE reminders (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  remind_at  TEXT NOT NULL,
  fired_at   TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_reminders_pending ON reminders(remind_at) WHERE fired_at IS NULL;

CREATE TABLE templates (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('list', 'task')),
  name       TEXT NOT NULL,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE view_settings (
  scope_id TEXT NOT NULL,
  view     TEXT NOT NULL,
  settings TEXT NOT NULL,
  PRIMARY KEY (scope_id, view)
);

-- Tam metin arama. rowid = tasks.num
-- Noktasız ı / noktalı İ, unicode61 tarafından i'ye katlanmadığı için elle normalleştirilir
CREATE VIRTUAL TABLE tasks_fts USING fts5(
  title, description,
  tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER tasks_fts_ai AFTER INSERT ON tasks BEGIN
  INSERT INTO tasks_fts(rowid, title, description) VALUES (new.num, replace(replace(new.title, 'ı', 'i'), 'İ', 'i'), replace(replace(new.description, 'ı', 'i'), 'İ', 'i'));
END;
CREATE TRIGGER tasks_fts_au AFTER UPDATE OF title, description ON tasks BEGIN
  DELETE FROM tasks_fts WHERE rowid = old.num;
  INSERT INTO tasks_fts(rowid, title, description) VALUES (new.num, replace(replace(new.title, 'ı', 'i'), 'İ', 'i'), replace(replace(new.description, 'ı', 'i'), 'İ', 'i'));
END;
CREATE TRIGGER tasks_fts_ad AFTER DELETE ON tasks BEGIN
  DELETE FROM tasks_fts WHERE rowid = old.num;
END;
`
