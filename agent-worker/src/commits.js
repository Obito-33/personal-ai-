import { recordAudit } from "./audit.js";
import { getInstallationToken, githubFetch, inspectRepository } from "./github.js";
import { parseRepositoryPath, randomToken } from "./security.js";

function repositoryEndpoint(repository) {
  const [owner, name] = repository.split("/");
  return "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name);
}

function validateCommitMessage(value) {
  if (typeof value !== "string") return null;
  const message = value.trim();
  if (!message || message.length > 100 || /[\u0000-\u001f\u007f]/.test(message)) return null;
  return message;
}

async function publishCommit(env, token, task, changes, message) {
  const repository = repositoryEndpoint(task.repository);
  const baseCommit = await githubFetch(repository + "/git/commits/" + encodeURIComponent(task.base_sha), token);
  const blobs = [];
  const expectedChanges = [];
  for (const change of changes) {
    if (change.operation === "delete") {
      blobs.push({ path: change.path, mode: change.original_mode || "100644", type: "blob", sha: null });
      expectedChanges.push({ path: change.path, operation: "delete", sha: null });
      continue;
    }
    const blob = await githubFetch(repository + "/git/blobs", token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: change.updated_content, encoding: "utf-8" })
    });
    if (!blob.sha) throw new Error("GitHub did not return a blob for " + change.path + ".");
    blobs.push({ path: change.path, mode: change.original_mode || "100644", type: "blob", sha: blob.sha });
    expectedChanges.push({ path: change.path, operation: change.operation, sha: blob.sha });
  }
  const tree = await githubFetch(repository + "/git/trees", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base_tree: baseCommit.tree?.sha, tree: blobs })
  });
  if (!tree.sha) throw new Error("GitHub did not return the proposed commit tree.");
  const commit = await githubFetch(repository + "/git/commits", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, tree: tree.sha, parents: [task.base_sha] })
  });
  if (!commit.sha) throw new Error("GitHub did not return the proposed commit.");

  const pushed = await githubFetch(repository + "/git/refs/heads/main", token, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sha: commit.sha, force: false })
  });
  if (pushed.object?.sha !== commit.sha) throw new Error("GitHub did not confirm the new main commit reference.");
  const verified = await githubFetch(repository + "/commits/" + encodeURIComponent(commit.sha), token);
  const verifiedFiles = new Map((verified.files || []).map(file => [file.filename, file]));
  const mismatch = expectedChanges.some(change => {
    const file = verifiedFiles.get(change.path);
    if (!file) return true;
    return change.operation === "delete"
      ? file.status !== "removed"
      : file.sha !== change.sha;
  });
  if (verified.sha !== commit.sha || verified.parents?.[0]?.sha !== task.base_sha || mismatch) {
    throw new Error("GitHub returned a commit that does not match the reviewed base snapshot.");
  }
  return { commitSha: commit.sha, verifiedFiles: expectedChanges.map(entry => entry.path) };
}

export async function approveAndCommitTask(env, taskId, userId, approval) {
  if (approval?.approved !== true) return { ok: false, status: 400, error: "Explicit commit approval is required." };
  const message = validateCommitMessage(approval.commitMessage);
  if (!message) return { ok: false, status: 400, error: "Enter a commit message of 1 to 100 characters without control characters." };

  const task = await env.DB.prepare(
    "SELECT task_id, user_id, repository, base_branch, base_sha, status FROM tasks WHERE task_id = ? AND user_id = ?"
  ).bind(taskId, userId).first();
  if (!task) return { ok: false, status: 404, error: "Task not found." };
  if (task.status !== "review" || task.base_branch !== "main") {
    return { ok: false, status: 409, error: "Only reviewed changes pinned to main can be committed." };
  }
  if (approval.expectedSha !== task.base_sha) {
    return { ok: false, status: 409, error: "The reviewed base commit changed. Reload the task before approving." };
  }
  const token = await getInstallationToken(env);
  const current = await inspectRepository(env, token, task.repository);
  if (current.repository.defaultBranch !== "main" || current.repository.headSha !== task.base_sha) {
    return { ok: false, status: 409, error: "The repository main branch has moved since this task was prepared. Re-inspect before committing." };
  }

  const approvalId = randomToken(18);
  const now = Math.floor(Date.now() / 1000);
  const locked = await env.DB.prepare(
    "UPDATE tasks SET status = 'committing', error = NULL, updated_at = ? WHERE task_id = ? AND user_id = ? AND status = 'review'"
  ).bind(now, taskId, userId).run();
  if (!locked.meta?.changes) return { ok: false, status: 409, error: "This task is already being committed or its status changed." };
  const changesResult = await env.DB.prepare(
    "SELECT path, operation, original_mode, original_content, updated_content FROM task_changes WHERE task_id = ? ORDER BY path"
  ).bind(taskId).all();
  const changes = changesResult.results || [];
  if (!changes.length) {
    await env.DB.prepare("UPDATE tasks SET status = 'review' WHERE task_id = ? AND status = 'committing'").bind(taskId).run();
    return { ok: false, status: 409, error: "There are no pending file changes to commit." };
  }
  for (const change of changes) {
    if (!["create", "update", "delete"].includes(change.operation) || !parseRepositoryPath(change.path) ||
        (change.operation === "delete" ? typeof change.original_content !== "string" : typeof change.updated_content !== "string")) {
      await env.DB.prepare("UPDATE tasks SET status = 'review' WHERE task_id = ? AND status = 'committing'").bind(taskId).run();
      return { ok: false, status: 409, error: "This task contains a change that cannot be committed safely." };
    }
  }
  try {
    await env.DB.prepare(
      "INSERT INTO approvals (approval_id, task_id, user_id, action, resource, base_sha, commit_message, decision, created_at) " +
      "VALUES (?, ?, ?, 'commit_push', ?, ?, ?, 'approved', ?)"
    ).bind(approvalId, taskId, userId, task.repository + ":main", task.base_sha, message, now).run();
    await env.DB.prepare(
      "INSERT INTO task_events (event_id, task_id, event_type, detail, created_at) VALUES (?, ?, 'commit.approved', ?, ?)"
    ).bind(randomToken(18), taskId, "Owner approved commit to " + task.repository + ":main", now).run();
  } catch {
    await env.DB.prepare("UPDATE tasks SET status = 'review' WHERE task_id = ? AND status = 'committing'").bind(taskId).run();
    return { ok: false, status: 503, error: "The approval record could not be saved. No GitHub change was attempted." };
  }

  let result;
  try {
    result = await publishCommit(env, token, task, changes, message);
  } catch (error) {
    const failedAt = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      "UPDATE tasks SET status = 'review', error = ?, updated_at = ? WHERE task_id = ? AND user_id = ? AND status = 'committing'"
    ).bind("GitHub did not confirm the commit. The repository may need a fresh review before retrying.", failedAt, taskId, userId).run();
    await env.DB.prepare(
      "UPDATE approvals SET decision = 'failed' WHERE approval_id = ?"
    ).bind(approvalId).run();
    await env.DB.prepare(
      "INSERT INTO task_events (event_id, task_id, event_type, detail, created_at) VALUES (?, ?, 'commit.failed', ?, ?)"
    ).bind(randomToken(18), taskId, error?.status === 422 ? "GitHub rejected the update because main changed or write permission is missing." : "GitHub did not confirm this commit.", failedAt).run();
    return { ok: false, status: error?.status === 422 ? 409 : 502, error: error?.status === 422
      ? "GitHub rejected the update. Main may have changed or the App needs Contents write permission. Refresh and inspect the task."
      : "GitHub could not confirm the commit. Check the repository state before retrying." };
  }

  const finishTime = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    "UPDATE tasks SET status = 'completed', commit_sha = ?, error = NULL, updated_at = ? WHERE task_id = ? AND user_id = ? AND status = 'committing'"
  ).bind(result.commitSha, finishTime, taskId, userId).run();
  await env.DB.prepare(
    "INSERT INTO task_events (event_id, task_id, event_type, detail, created_at) VALUES (?, ?, 'commit.verified', ?, ?)"
  ).bind(randomToken(18), taskId, result.commitSha, finishTime).run();
  try {
    await recordAudit(env.DB, userId, "task.commit_verified", task.repository + ":main:" + result.commitSha);
  } catch (error) {
    console.error("The commit was verified, but the audit record could not be written.", error);
  }
  return { ok: true, status: "completed", repository: task.repository, branch: "main", commitSha: result.commitSha, files: result.verifiedFiles };
}
