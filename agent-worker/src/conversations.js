const MAX_CONVERSATIONS = 50;
const MAX_MESSAGES = 120;
const MAX_TEXT = 20_000;
const MAX_TOTAL_TEXT = 80_000;

export function validateConversation(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = typeof value.id === "string" && /^[0-9a-f-]{36}$/i.test(value.id) ? value.id : null;
  const title = typeof value.title === "string" ? value.title.trim().slice(0, 80) : "";
  if (!id || !title || !Array.isArray(value.messages) || value.messages.length > MAX_MESSAGES) return null;
  let total = 0;
  const messages = [];
  for (const message of value.messages) {
    if (!message || !["user", "assistant"].includes(message.role) || typeof message.text !== "string") return null;
    const text = message.text;
    if (text.length > MAX_TEXT) return null;
    total += new TextEncoder().encode(text).byteLength;
    if (total > MAX_TOTAL_TEXT) return null;
    messages.push({ role: message.role, text });
  }
  return { id, title, messages };
}

export async function listConversations(env, userId) {
  const result = await env.DB.prepare(
    "SELECT conversation_id AS id, title, messages_json, created_at, updated_at " +
    "FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?"
  ).bind(userId, MAX_CONVERSATIONS).all();
  return (result.results || []).map(row => ({
    id: row.id,
    title: row.title,
    messages: JSON.parse(row.messages_json),
    created_at: row.created_at,
    updated_at: row.updated_at
  }));
}

export async function saveConversation(env, userId, raw) {
  const conversation = validateConversation(raw);
  if (!conversation) return { ok: false, status: 400, error: "Conversation data is invalid or exceeds its storage limit." };
  const now = Math.floor(Date.now() / 1000);
  const result = await env.DB.prepare(
    "INSERT INTO conversations (conversation_id, user_id, title, messages_json, created_at, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(conversation_id) DO UPDATE SET " +
    "title = excluded.title, messages_json = excluded.messages_json, updated_at = excluded.updated_at " +
    "WHERE conversations.user_id = excluded.user_id"
  ).bind(conversation.id, userId, conversation.title, JSON.stringify(conversation.messages), now, now).run();
  if (!result.meta?.changes) return { ok: false, status: 404, error: "Conversation not found." };
  return { ok: true, conversation: { ...conversation, updated_at: now } };
}

export async function deleteConversation(env, userId, id) {
  const result = await env.DB.prepare(
    "DELETE FROM conversations WHERE conversation_id = ? AND user_id = ?"
  ).bind(id, userId).run();
  return Boolean(result.meta?.changes);
}
