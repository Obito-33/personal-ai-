CREATE TABLE IF NOT EXISTS personal_memories (
  memory_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS personal_memories_user_created_idx ON personal_memories(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS reminders (
  reminder_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, due_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('scheduled', 'due', 'completed')), created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reminders_user_due_idx ON reminders(user_id, status, due_at);
