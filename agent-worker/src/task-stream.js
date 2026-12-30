const ACTIVE_STATUSES = new Set(["queued", "planning", "editing", "committing"]);
const MAX_STREAM_MS = 10_000;
const POLL_INTERVAL_MS = 1_000;
const MAX_EVENTS_PER_POLL = 50;

export function parseTaskEventCursor(value) {
  if (typeof value !== "string" || !value) return { createdAt: 0, eventId: "" };
  const match = value.match(/^(0|[1-9][0-9]{0,11})~([A-Za-z0-9_-]{1,64})$/);
  if (!match) return null;
  const createdAt = Number(match[1]);
  if (!Number.isSafeInteger(createdAt)) return null;
  return { createdAt, eventId: match[2] };
}

function encodeEventId(event) {
  return String(event.created_at) + "~" + event.event_id;
}

function frame(event, data, id) {
  const fields = [];
  if (id) fields.push("id: " + id);
  if (event) fields.push("event: " + event);
  fields.push("data: " + JSON.stringify(data));
  return fields.join("\n") + "\n\n";
}

export async function streamTaskEvents(request, env, taskId, userId) {
  const task = await env.DB.prepare(
    "SELECT status FROM tasks WHERE task_id = ? AND user_id = ?"
  ).bind(taskId, userId).first();
  if (!task) return new Response(JSON.stringify({ error: "Task not found." }), {
    status: 404, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

  const headerCursor = request.headers.get("Last-Event-ID");
  const queryCursor = new URL(request.url).searchParams.get("after");
  const cursor = parseTaskEventCursor(headerCursor || queryCursor || "");
  if (!cursor) return new Response(JSON.stringify({ error: "Invalid task event cursor." }), {
    status: 400, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

  let cancelled = false;
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      const send = (event, data, id) => {
        if (!cancelled) controller.enqueue(encoder.encode(frame(event, data, id)));
      };
      void (async () => {
        let lastCreatedAt = cursor.createdAt;
        let lastEventId = cursor.eventId;
        const deadline = Date.now() + MAX_STREAM_MS;
        send("ready", { taskId, status: task.status }, null);
        try {
          while (!cancelled && Date.now() < deadline) {
            const result = await env.DB.prepare(
              "SELECT event_id, event_type, detail, created_at FROM task_events " +
              "WHERE task_id = ? AND (created_at > ? OR (created_at = ? AND event_id > ?)) " +
              "ORDER BY created_at ASC, event_id ASC LIMIT ?"
            ).bind(taskId, lastCreatedAt, lastCreatedAt, lastEventId, MAX_EVENTS_PER_POLL).all();
            const events = result.results || [];
            for (const item of events) {
              const id = encodeEventId(item);
              send("task_event", {
                event_type: item.event_type,
                detail: item.detail,
                created_at: item.created_at
              }, id);
              lastCreatedAt = Number(item.created_at);
              lastEventId = String(item.event_id);
            }
            const current = await env.DB.prepare(
              "SELECT status FROM tasks WHERE task_id = ? AND user_id = ?"
            ).bind(taskId, userId).first();
            if (!current) {
              send("task_state", { status: "missing" }, null);
              break;
            }
            if (!ACTIVE_STATUSES.has(current.status)) {
              send("task_state", { status: current.status }, null);
              break;
            }
            if (!events.length) send("heartbeat", { at: Math.floor(Date.now() / 1000) }, null);
            await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
          }
        } catch {
          send("stream_error", { error: "Task progress stream interrupted. Reconnect to resume." }, null);
        } finally {
          if (!cancelled) {
            try { controller.close(); } catch {}
          }
        }
      })();
    },
    cancel() { cancelled = true; }
  });

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}
