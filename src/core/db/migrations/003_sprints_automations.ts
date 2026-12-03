// Sprint tarihleri (liste başlangıç/bitiş), kilometre taşı görev tipi ve otomasyonlar
export default /* sql */ `
ALTER TABLE lists ADD COLUMN start_date TEXT;
ALTER TABLE lists ADD COLUMN due_date TEXT;
ALTER TABLE tasks ADD COLUMN task_type TEXT NOT NULL DEFAULT 'task' CHECK (task_type IN ('task', 'milestone'));

CREATE TABLE automations (
  id          TEXT PRIMARY KEY,
  -- Kapsam: liste > Alan > tümü (ikisi de boşsa her yerde çalışır)
  space_id    TEXT REFERENCES spaces(id) ON DELETE CASCADE,
  list_id     TEXT REFERENCES lists(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,
  trigger     TEXT NOT NULL,
  conditions  TEXT NOT NULL DEFAULT '{}',
  actions     TEXT NOT NULL,
  run_count   INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT,
  last_error  TEXT,
  position    REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_automations_scope ON automations(enabled, list_id, space_id);
CREATE INDEX idx_activity_status ON activity(task_id, field, id);
`
