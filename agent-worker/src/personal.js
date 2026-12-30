const MAX_MEMORY = 2000;
const MAX_REMINDERS = 100;
const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function listMemories(env, userId, limit = 100) {
  const result = await env.DB.prepare("SELECT memory_id, content, created_at FROM personal_memories WHERE user_id = ? ORDER BY created_at DESC LIMIT ?")
    .bind(userId, Math.min(100, Math.max(1, limit))).all();
  return result.results || [];
}
export async function addMemory(env, userId, value) {
  const content = typeof value?.content === "string" ? value.content.trim() : "";
  if (!content || content.length > MAX_MEMORY) return { ok: false, status: 400, error: "Memory must contain 1–2,000 characters." };
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM personal_memories WHERE user_id = ?").bind(userId).first();
  if (Number(count?.total || 0) >= 100) return { ok: false, status: 429, error: "Memory limit reached (100). Delete an old memory first." };
  const memory = { memory_id: crypto.randomUUID(), content, created_at: nowSeconds() };
  await env.DB.prepare("INSERT INTO personal_memories (memory_id, user_id, content, created_at) VALUES (?, ?, ?, ?)").bind(memory.memory_id, userId, content, memory.created_at).run();
  return { ok: true, memory };
}
export async function deleteMemory(env, userId, id) {
  const result = await env.DB.prepare("DELETE FROM personal_memories WHERE memory_id = ? AND user_id = ?").bind(id, userId).run();
  return Boolean(result.meta?.changes);
}
export async function listReminders(env, userId) {
  const result = await env.DB.prepare("SELECT reminder_id, title, due_at, status, created_at FROM reminders WHERE user_id = ? ORDER BY due_at ASC LIMIT ?").bind(userId, MAX_REMINDERS).all();
  return result.results || [];
}
export async function addReminder(env, userId, value) {
  const title = typeof value?.title === "string" ? value.title.trim().slice(0, 160) : "";
  const dueAt = Number(value?.due_at), now = nowSeconds();
  if (!title || !Number.isInteger(dueAt) || dueAt < now + 30 || dueAt > now + 366 * 86400) return { ok: false, status: 400, error: "Provide a title and due_at Unix timestamp between 30 seconds and 366 days from now." };
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM reminders WHERE user_id = ? AND status != 'completed'").bind(userId).first();
  if (Number(count?.total || 0) >= MAX_REMINDERS) return { ok: false, status: 429, error: "Active reminder limit reached (100)." };
  const reminder = { reminder_id: crypto.randomUUID(), title, due_at: dueAt, status: "scheduled", created_at: now };
  await env.DB.prepare("INSERT INTO reminders (reminder_id, user_id, title, due_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(reminder.reminder_id, userId, title, dueAt, "scheduled", now).run();
  return { ok: true, reminder };
}
export async function completeReminder(env, userId, id) {
  const result = await env.DB.prepare("UPDATE reminders SET status = 'completed' WHERE reminder_id = ? AND user_id = ? AND status != 'completed'").bind(id, userId).run();
  return Boolean(result.meta?.changes);
}
export async function deleteReminder(env, userId, id) {
  const result = await env.DB.prepare("DELETE FROM reminders WHERE reminder_id = ? AND user_id = ?").bind(id, userId).run();
  return Boolean(result.meta?.changes);
}
export async function markDueReminders(env) {
  return env.DB.prepare("UPDATE reminders SET status = 'due' WHERE status = 'scheduled' AND due_at <= ?").bind(nowSeconds()).run();
}
