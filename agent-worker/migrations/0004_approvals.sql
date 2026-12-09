ALTER TABLE tasks ADD COLUMN commit_sha TEXT;

CREATE TABLE IF NOT EXISTS approvals (
  approval_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('commit_push')),
  resource TEXT NOT NULL,
  base_sha TEXT NOT NULL,
  commit_message TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'failed')),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS approvals_task_idx ON approvals(task_id, created_at);
