ALTER TABLE tasks ADD COLUMN phase TEXT NOT NULL DEFAULT 'plan';

CREATE TABLE IF NOT EXISTS task_changes (
  task_id TEXT NOT NULL,
  path TEXT NOT NULL,
  operation TEXT NOT NULL,
  original_sha TEXT,
  original_mode TEXT,
  original_content TEXT,
  updated_content TEXT,
  updated_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, path),
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS task_changes_task_idx ON task_changes(task_id);
