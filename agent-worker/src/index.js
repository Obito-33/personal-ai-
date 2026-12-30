import {
  consumeRateLimit, corsHeaders, isAllowedOrigin, json, parseRepositoryUrl, readJson
} from "./security.js";
import { recordAudit } from "./audit.js";
import { DEFAULT_MODEL, assertAIConfigured } from "./ai.js";
import { createAssistantReply } from "./assistant.js";
import { deleteConversation, listConversations, saveConversation } from "./conversations.js";
import { addMemory, deleteMemory, listMemories, addReminder, listReminders, completeReminder, deleteReminder, markDueReminders } from "./personal.js";
import { searchWeb, generateImage, analyzeScreenshot } from "./tools.js";
import { approveAndCommitTask } from "./commits.js";
import {
  finishGithubLogin, finishGoogleLogin, logout, requireSession,
  startGithubLogin, startGoogleLogin
} from "./auth.js";
import { getInstallationToken, inspectRepository, listInstalledRepositories } from "./github.js";
import {
  cancelTask, createTask, failTask, getTask, listTasks, processQueuedTask,
  retryTask, startImplementation, updateTaskChange
} from "./tasks.js";
import { streamTaskEvents } from "./task-stream.js";

function withCors(response, request, env) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(request, env))) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

function errorResponse(error) {
  if (error?.status === 404) return json({ error: "Repository not found or not available to this GitHub App." }, 404);
  if (error?.status === 403 && error?.rateLimitRemaining === "0") {
    return json({ error: "GitHub rate limit reached. Please retry after the reset time." }, 429);
  }
  if (error?.status === 401) return json({ error: "GitHub App authorization expired. Check the App installation." }, 502);
  const clientError = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500;
  return json({ error: clientError && typeof error.message === "string" ? error.message : "The request could not be completed. Please try again." }, clientError ? error.status : 502);
}

async function cleanup(db) {
  const now = Math.floor(Date.now() / 1000);
  await db.batch([
    db.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(now - 2 * 86400),
    db.prepare("DELETE FROM audit_events WHERE created_at < ?").bind(now - 90 * 86400),
    db.prepare(
      "UPDATE tasks SET status = 'failed', error = 'The queued task expired or was interrupted. Retry it from task history.', updated_at = ? " +
      "WHERE status IN ('queued', 'planning', 'editing', 'committing') AND updated_at < ?"
    ).bind(now, now - 2 * 3600)
  ]);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      const provider = env.AI_PROVIDER || "workers-ai";
      let aiReady = Boolean(env.DB);
      try { assertAIConfigured(env); } catch { aiReady = false; }
      return withCors(json({
        ok: true,
        service: "jesustyson-coding-agent-api",
        provider,
        model: env.MODEL_NAME || DEFAULT_MODEL,
        aiReady
      }), request, env);
    }
    if (url.pathname === "/auth/github" && request.method === "GET") return startGithubLogin(request, env);
    if (url.pathname === "/auth/callback" && request.method === "GET") return finishGithubLogin(request, env);
    if (url.pathname === "/auth/google" && request.method === "GET") return startGoogleLogin(request, env);
    if (url.pathname === "/auth/google/callback" && request.method === "GET") return finishGoogleLogin(request, env);
    if (url.pathname === "/auth/logout" && request.method === "POST") {
      if (!isAllowedOrigin(request, env)) return json({ error: "Request origin is not allowed." }, 403);
      const session = await requireSession(request, env);
      return withCors(await logout(session.ok ? session : null, env), request, env);
    }
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        if (!isAllowedOrigin(request, env)) return json({ error: "Request origin is not allowed." }, 403);
        return new Response(null, { status: 204, headers: corsHeaders(request, env) });
      }
      if (!isAllowedOrigin(request, env)) return json({ error: "Request origin is not allowed." }, 403);

      const auth = await requireSession(request, env);
      if (!auth.ok) return withCors(json({ error: "Sign in with the authorized GitHub account first." }, 401), request, env);
      const taskProgressRead = request.method === "GET" &&
        (/^\/api\/tasks\/[0-9a-f-]{36}\/events$/i.test(url.pathname) ||
         /^\/api\/tasks\/[0-9a-f-]{36}$/i.test(url.pathname));
      const rateKey = taskProgressRead ? auth.sessionHash + ":task-progress" : auth.sessionHash;
      const limited = await consumeRateLimit(env.DB, rateKey, taskProgressRead ? 100 : 90, 3600);
      if (!limited) return withCors(json({ error: "Request limit reached. Please try again later." }, 429), request, env);

      if (url.pathname === "/api/me" && request.method === "GET") {
        return withCors(json({ signedIn: true, githubLogin: auth.login }), request, env);
      }
      if (url.pathname === "/api/chat/stream" && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const body = await readJson(request, 100_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const encoder = new TextEncoder();
        const abortController = new AbortController();
        let streamClosed = false;
        const stream = new ReadableStream({
          start(controller) {
            const send = (event) => {
              if (streamClosed || abortController.signal.aborted) return;
              try { controller.enqueue(encoder.encode("data: " + JSON.stringify(event) + "\n\n")); }
              catch { streamClosed = true; abortController.abort(); }
            };
            (async () => {
              try {
                const memories = await listMemories(env, auth.userId, 12);
                const reply = await createAssistantReply(env, body.value, memories, body.value.model || null, auth.userId,
                  (content) => send({ type: "delta", content }), abortController.signal);
                if (abortController.signal.aborted) return;
                await recordAudit(env.DB, auth.userId, "assistant.chat", "workers-ai-stream");
                send({ type: "done", reply, model: body.value.model || env.MODEL_NAME || DEFAULT_MODEL });
              } catch (error) {
                if (!abortController.signal.aborted) {
                  send({ type: "error", error: error?.status >= 400 && error.status < 500 ? error.message : "GOLD could not complete this response. Please try again." });
                }
              } finally {
                if (!streamClosed) {
                  streamClosed = true;
                  try { controller.close(); } catch {}
                }
              }
            })();
          },
          cancel() {
            streamClosed = true;
            abortController.abort();
          }
        });
        return withCors(new Response(stream, { headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Accel-Buffering": "no"
        } }), request, env);
      }
      if (url.pathname === "/api/chat" && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const body = await readJson(request, 100_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        try {
          const memories = await listMemories(env, auth.userId, 12);
          const reply = await createAssistantReply(env, body.value, memories, body.value.model || null, auth.userId);
          await recordAudit(env.DB, auth.userId, "assistant.chat", "workers-ai");
          return withCors(json({ reply, model: body.value.model || env.MODEL_NAME || DEFAULT_MODEL }), request, env);
        } catch (error) { return withCors(errorResponse(error), request, env); }
      }
      if (url.pathname === "/api/vision" && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        const body = await readJson(request, 1_800_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const result = await analyzeScreenshot(env, auth.userId, body.value.prompt, body.value.image);
        if (result.ok) { await recordAudit(env.DB, auth.userId, "assistant.screen_analyzed", "user-selected screenshot"); return withCors(json({ reply: result.reply }), request, env); }
        return withCors(json({ error: result.error }, result.status), request, env);
      }
      if (url.pathname === "/api/search" && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        const body = await readJson(request, 4_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const result = await searchWeb(env, auth.userId, body.value.query);
        if (result.ok) await recordAudit(env.DB, auth.userId, "assistant.web_search", result.query);
        return withCors(json(result.ok ? result : { error: result.error }, result.status || 200), request, env);
      }
      if (url.pathname === "/api/images" && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        const body = await readJson(request, 4_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const result = await generateImage(env, auth.userId, body.value.prompt);
        if (result.ok) { await recordAudit(env.DB, auth.userId, "assistant.image_generated", "flux-1-schnell"); return withCors(json({ dataURI: result.dataURI }), request, env); }
        return withCors(json({ error: result.error }, result.status), request, env);
      }
      if (url.pathname === "/api/memory" && request.method === "GET") {
        return withCors(json({ memories: await listMemories(env, auth.userId, 100) }), request, env);
      }
      if (url.pathname === "/api/memory" && request.method === "POST") {
        const body = await readJson(request, 4_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const result = await addMemory(env, auth.userId, body.value);
        if (result.ok) await recordAudit(env.DB, auth.userId, "memory.saved", result.memory.memory_id);
        return withCors(json(result.ok ? result : { error: result.error }, result.status || 201), request, env);
      }
      const memoryMatch = url.pathname.match(/^\/api\/memory\/([0-9a-f-]{36})$/i);
      if (memoryMatch && request.method === "DELETE") {
        const deleted = await deleteMemory(env, auth.userId, memoryMatch[1]);
        return withCors(deleted ? json({ deleted: true }) : json({ error: "Memory not found." }, 404), request, env);
      }
      if (url.pathname === "/api/reminders" && request.method === "GET") {
        return withCors(json({ reminders: await listReminders(env, auth.userId) }), request, env);
      }
      if (url.pathname === "/api/reminders" && request.method === "POST") {
        const body = await readJson(request, 4_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const result = await addReminder(env, auth.userId, body.value);
        if (result.ok) await recordAudit(env.DB, auth.userId, "reminder.created", result.reminder.reminder_id);
        return withCors(json(result.ok ? result : { error: result.error }, result.status || 201), request, env);
      }
      const reminderMatch = url.pathname.match(/^\/api\/reminders\/([0-9a-f-]{36})(?:\/(complete))?$/i);
      if (reminderMatch && request.method === "POST" && reminderMatch[2] === "complete") {
        const completed = await completeReminder(env, auth.userId, reminderMatch[1]);
        return withCors(completed ? json({ completed: true }) : json({ error: "Reminder not found." }, 404), request, env);
      }
      if (reminderMatch && request.method === "DELETE" && !reminderMatch[2]) {
        const deleted = await deleteReminder(env, auth.userId, reminderMatch[1]);
        return withCors(deleted ? json({ deleted: true }) : json({ error: "Reminder not found." }, 404), request, env);
      }
      if (url.pathname === "/api/repositories" && request.method === "GET") {
        try {
          const token = await getInstallationToken(env);
          const repositories = await listInstalledRepositories(env, token);
          return withCors(json({ repositories }), request, env);
        } catch (error) { return withCors(errorResponse(error), request, env); }
      }
      if (url.pathname === "/api/repositories/inspect" && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const body = await readJson(request, 2_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const parsed = parseRepositoryUrl(body.value.repositoryUrl);
        if (!parsed.ok) return withCors(json({ error: parsed.error }, 400), request, env);
        try {
          const token = await getInstallationToken(env);
          const result = await inspectRepository(env, token, parsed.fullName);
          await recordAudit(env.DB, auth.userId, "repository.inspect", parsed.fullName);
          return withCors(json(result), request, env);
        } catch (error) { return withCors(errorResponse(error), request, env); }
      }
      if (url.pathname === "/api/tasks" && request.method === "GET") {
        try { return withCors(json({ tasks: await listTasks(env, auth.userId) }), request, env); }
        catch (error) { return withCors(errorResponse(error), request, env); }
      }
      if (url.pathname === "/api/conversations" && request.method === "GET") {
        try { return withCors(json({ conversations: await listConversations(env, auth.userId) }), request, env); }
        catch (error) { return withCors(errorResponse(error), request, env); }
      }
      if (url.pathname === "/api/conversations" && request.method === "PUT") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const body = await readJson(request, 100_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const result = await saveConversation(env, auth.userId, body.value);
        return withCors(json(result.ok ? result : { error: result.error }, result.status || 200), request, env);
      }
      const conversationMatch = url.pathname.match(/^\/api\/conversations\/([0-9a-f-]{36})$/i);
      if (conversationMatch && request.method === "DELETE") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const deleted = await deleteConversation(env, auth.userId, conversationMatch[1]);
        return withCors(deleted ? json({ deleted: true }) : json({ error: "Conversation not found." }, 404), request, env);
      }
      if (url.pathname === "/api/tasks" && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const body = await readJson(request, 8_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const parsed = parseRepositoryUrl(body.value.repositoryUrl);
        if (!parsed.ok) return withCors(json({ error: parsed.error }, 400), request, env);
        try {
          const task = await createTask(env, auth.userId, parsed.fullName, body.value.prompt);
          await recordAudit(env.DB, auth.userId, "task.created", parsed.fullName);
          return withCors(json(task, 202), request, env);
        } catch (error) { return withCors(errorResponse(error), request, env); }
      }
      const changeMatch = url.pathname.match(/^\/api\/tasks\/([0-9a-f-]{36})\/changes$/i);
      if (changeMatch && request.method === "PATCH") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const body = await readJson(request, 110_000);
        if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
        const result = await updateTaskChange(env, changeMatch[1], auth.userId, body.value.path, body.value.content);
        return withCors(json(result.ok ? result : { error: result.error }, result.status || 200), request, env);
      }
      const taskEventsMatch = url.pathname.match(/^\/api\/tasks\/([0-9a-f-]{36})\/events$/i);
      if (taskEventsMatch && request.method === "GET") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const response = await streamTaskEvents(request, env, taskEventsMatch[1], auth.userId);
        return withCors(response, request, env);
      }
      const taskMatch = url.pathname.match(/^\/api\/tasks\/([0-9a-f-]{36})(?:\/(implement|retry|cancel|approve-commit))?$/i);
      if (taskMatch && taskMatch[2] && request.method === "POST") {
        if (request.headers.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
          return withCors(json({ error: "A same-origin request is required." }, 403), request, env);
        }
        const taskId = taskMatch[1];
        if (taskMatch[2] === "approve-commit") {
          const body = await readJson(request, 2_000);
          if (!body.ok) return withCors(json({ error: body.error }, body.status), request, env);
          const result = await approveAndCommitTask(env, taskId, auth.userId, body.value);
          return withCors(json(result.ok ? result : { error: result.error }, result.status || 200), request, env);
        }
        if (taskMatch[2] === "implement") {
          const result = await startImplementation(env, taskId, auth.userId);
          return withCors(json(result.ok ? result : { error: result.error }, result.status || 200), request, env);
        }
        const operation = taskMatch[2] === "retry" ? retryTask : cancelTask;
        const result = await operation(env, taskId, auth.userId);
        return withCors(json(result.ok ? result : { error: result.error }, result.status || 200), request, env);
      }
      if (taskMatch && !taskMatch[2] && request.method === "GET") {
        const task = await getTask(env, taskMatch[1], auth.userId);
        return withCors(task ? json(task) : json({ error: "Task not found." }, 404), request, env);
      }
      return withCors(json({ error: "Not found." }, 404), request, env);
    }
    if (request.method === "GET" && env.ASSETS) return env.ASSETS.fetch(request);
    return json({ error: "Not found." }, 404);
  },

  async queue(batch, env) {
    for (const message of batch.messages) {
      const taskId = message.body?.taskId;
      try {
        await processQueuedTask(message.body, env);
        message.ack();
      } catch (error) {
        const row = typeof taskId === "string"
          ? await env.DB.prepare("SELECT status FROM tasks WHERE task_id = ?").bind(taskId).first()
          : null;
        if (row?.status === "cancelled") {
          message.ack();
        } else if (Number(message.attempts || 1) >= 3) {
          await failTask(env, taskId, error);
          message.ack();
        } else {
          message.retry({ delaySeconds: 30 });
        }
      }
    }
  },

  async scheduled(event, env, ctx) {
    if (event.cron === "0 3 * * *") ctx.waitUntil(cleanup(env.DB));
    ctx.waitUntil(markDueReminders(env));
  }
};
