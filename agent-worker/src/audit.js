import { randomToken } from "./security.js";

export async function recordAudit(db, actorUserId, eventType, resource = null) {
  await db.prepare(
    "INSERT INTO audit_events (event_id, actor_user_id, event_type, resource, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(randomToken(18), String(actorUserId || "unknown"), eventType, resource, Math.floor(Date.now() / 1000)).run();
}
