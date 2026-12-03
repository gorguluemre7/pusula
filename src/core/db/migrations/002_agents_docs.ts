// Belgeler (Docs), ajan (Claude Code) iş kuyruğu ve proje klasörleri
export default /* sql */ `
ALTER TABLE users  ADD COLUMN is_agent INTEGER NOT NULL DEFAULT 0;
-- Ajanın çalışacağı proje klasörü: liste değeri Alan değerini geçersiz kılar
ALTER TABLE lists  ADD COLUMN workdir TEXT;
ALTER TABLE spaces ADD COLUMN workdir TEXT;

CREATE TABLE docs (
  id         TEXT PRIMARY KEY,
  num        INTEGER NOT NULL UNIQUE,
  space_id   TEXT REFERENCES spaces(id) ON DELETE CASCADE,
  list_id    TEXT REFERENCES lists(id) ON DELETE CASCADE,
  task_id    TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  parent_id  TEXT REFERENCES docs(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  position   REAL NOT NULL DEFAULT 0,
  source     TEXT NOT NULL DEFAULT 'app',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_docs_space  ON docs(space_id, position);
CREATE INDEX idx_docs_list   ON docs(list_id);
CREATE INDEX idx_docs_task   ON docs(task_id);
CREATE INDEX idx_docs_parent ON docs(parent_id);

CREATE VIRTUAL TABLE docs_fts USING fts5(title, content, tokenize = 'unicode61 remove_diacritics 2');
CREATE TRIGGER docs_fts_ai AFTER INSERT ON docs BEGIN
  INSERT INTO docs_fts(rowid, title, content)
  VALUES (new.num, replace(replace(new.title, 'ı', 'i'), 'İ', 'i'), replace(replace(new.content, 'ı', 'i'), 'İ', 'i'));
END;
CREATE TRIGGER docs_fts_au AFTER UPDATE OF title, content ON docs BEGIN
  DELETE FROM docs_fts WHERE rowid = old.num;
  INSERT INTO docs_fts(rowid, title, content)
  VALUES (new.num, replace(replace(new.title, 'ı', 'i'), 'İ', 'i'), replace(replace(new.content, 'ı', 'i'), 'İ', 'i'));
END;
CREATE TRIGGER docs_fts_ad AFTER DELETE ON docs BEGIN
  DELETE FROM docs_fts WHERE rowid = old.num;
END;

-- Ajan çalıştırmaları. Bir görevde aynı anda yalnız bir 'running' kayıt olabilir.
CREATE TABLE agent_runs (
  id           TEXT PRIMARY KEY,
  task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  agent        TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'cancelled')),
  workdir      TEXT,
  started_at   TEXT NOT NULL,
  heartbeat_at TEXT NOT NULL,
  ended_at     TEXT,
  summary      TEXT,
  log          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_agent_runs_task ON agent_runs(task_id, started_at);
CREATE UNIQUE INDEX idx_agent_runs_one_running ON agent_runs(task_id) WHERE status = 'running';
`
