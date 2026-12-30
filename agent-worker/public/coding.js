(() => {
  const config = window.JESUSTYSON_CODING_CONFIG || {};
  const configuredApi = typeof config.apiBaseUrl === "string" ? config.apiBaseUrl.trim() : "";
  const apiConfigured = Boolean(configuredApi) || location.hostname.endsWith(".workers.dev");
  const apiBase = (configuredApi || location.origin).replace(/\/+$/, "");
  const count = document.getElementById("task-count");
  const connect = document.getElementById("connect-github");
  const disconnect = document.getElementById("disconnect-github");
  const connectionTitle = document.getElementById("connection-title");
  const connectionCopy = document.getElementById("connection-copy");
  const connectionStatus = document.getElementById("connection-status");
  const repositoryUrl = document.getElementById("repository-url");
  const repositoryPicker = document.getElementById("repository-picker");
  const inspect = document.getElementById("inspect-repository");
  const repoStatus = document.getElementById("repo-status");
  const repoDetails = document.getElementById("repo-details");
  const task = document.getElementById("task");
  const start = document.getElementById("start-task");
  const taskResult = document.getElementById("task-result");
  const taskHistory = document.getElementById("task-history");
  const commitPanel = document.getElementById("commit-panel");
  const commitMessageInput = document.getElementById("commit-message");
  const approveCommit = document.getElementById("approve-commit");
  let signedIn = false;
  let currentTaskId = null;
  let selectedTaskId = null;
  let currentRepository = "";
  let currentBaseSha = "";
  let currentTaskEventSequence = 0;
  let polling = false;

  function updateStartButton() {
    start.disabled = !signedIn || !task.value.trim() || !repositoryUrl.value.trim();
  }

  function buildLineDiff(beforeText, afterText) {
    const before = beforeText == null ? [] : String(beforeText).split("\n");
    const after = afterText == null ? [] : String(afterText).split("\n");
    const maxLines = 300;
    if (before.length > maxLines || after.length > maxLines) return null;

    const rows = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
    for (let i = before.length - 1; i >= 0; i--) {
      for (let j = after.length - 1; j >= 0; j--) {
        rows[i][j] = before[i] === after[j]
          ? rows[i + 1][j + 1] + 1
          : Math.max(rows[i + 1][j], rows[i][j + 1]);
      }
    }

    const diff = [];
    let i = 0;
    let j = 0;
    while (i < before.length && j < after.length) {
      if (before[i] === after[j]) {
        diff.push({ type: "context", text: before[i++] });
        j++;
      } else if (rows[i + 1][j] >= rows[i][j + 1]) {
        diff.push({ type: "removed", text: before[i++] });
      } else {
        diff.push({ type: "added", text: after[j++] });
      }
    }
    while (i < before.length) diff.push({ type: "removed", text: before[i++] });
    while (j < after.length) diff.push({ type: "added", text: after[j++] });
    return diff;
  }

  function setConnected(login) {
    signedIn = true;
    document.getElementById("profileName").textContent = login;
    document.getElementById("profileState").textContent = "Signed in · GitHub App access";
    connectionTitle.textContent = "Connected as " + login;
    connectionCopy.textContent = "Repository access is limited to repositories selected in the GitHub App installation.";
    connect.hidden = true;
    disconnect.hidden = false;
    repositoryUrl.disabled = false;
    inspect.disabled = false;
    task.disabled = false;
    updateStartButton();
    connectionStatus.textContent = "GitHub identity verified by the backend.";
    repoStatus.textContent = "Paste a repository URL or choose one from the installed repositories.";
    loadRepositories();
    loadTaskHistory();
  }

  async function request(path, options = {}) {
    const response = await fetch(apiBase + path, {
      ...options,
      credentials: "include",
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok) {
      const error = new Error(data.error || ("Request failed with HTTP " + response.status + "."));
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function loadRepositories() {
    try {
      const data = await request("/api/repositories");
      const options = document.getElementById("repository-options");
      options.replaceChildren();
      repositoryPicker.replaceChildren();
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Select a repository…";
      repositoryPicker.append(placeholder);
      for (const repo of data.repositories || []) {
        const url = "https://github.com/" + repo.fullName;
        const label = (repo.private ? "Private · " : "Public · ") + repo.fullName;
        const option = document.createElement("option");
        option.value = url;
        option.label = label;
        options.append(option);
        const choice = document.createElement("option");
        choice.value = url;
        choice.textContent = label;
        repositoryPicker.append(choice);
      }
      repositoryPicker.disabled = !signedIn || !(data.repositories || []).length;
      if (!options.children.length) repoStatus.textContent = "No repositories are installed for this GitHub App yet. Check which repositories the GitHub App can access.";
    } catch (error) {
      repositoryPicker.replaceChildren();
      const failed = document.createElement("option");
      failed.value = "";
      failed.textContent = "Could not load repositories — paste a URL below";
      repositoryPicker.append(failed);
      repositoryPicker.disabled = true;
      repoStatus.textContent = "Repository list unavailable: " + error.message + " You can still paste an authorized repository URL below.";
    }
  }

  function showTask(data) {
    currentTaskId = data.task_id || data.taskId;
    if (selectedTaskId !== currentTaskId) {
      selectedTaskId = currentTaskId;
      const summary = (data.prompt || task.value || "repository changes").replace(/\s+/g, " ").trim();
      commitMessageInput.value = ("Implement: " + summary).slice(0, 100);
    }
    currentRepository = data.repository || currentRepository;
    currentBaseSha = data.base_sha || data.baseSha || "";
    taskResult.hidden = false;
    document.getElementById("task-result-status").textContent = data.status;
    document.getElementById("task-result-repo").textContent = data.repository || "";
    const progress = document.getElementById("task-progress");
    progress.replaceChildren();
    currentTaskEventSequence = (data.events || []).reduce((max, event) => Math.max(max, Number(event.sequence) || 0), 0);
    for (const event of (data.events || []).slice(-12)) {
      const item = document.createElement("li");
      const label = document.createElement("strong");
      label.textContent = String(event.event_type || "Task update").replaceAll("_", " ");
      item.append(label);
      if (event.detail) {
        const detail = document.createElement("span");
        detail.textContent = " · " + event.detail;
        item.append(detail);
      }
      progress.append(item);
    }
    const taskBadge = document.getElementById("task-result-id");
    taskBadge.replaceChildren();
    if (data.commit_sha && data.repository) {
      const commitLink = document.createElement("a");
      commitLink.href = "https://github.com/" + data.repository + "/commit/" + data.commit_sha;
      commitLink.target = "_blank";
      commitLink.rel = "noopener noreferrer";
      commitLink.textContent = "Verified commit " + data.commit_sha.slice(0, 8);
      taskBadge.append(commitLink);
    } else {
      taskBadge.textContent = currentTaskId ? "Task " + currentTaskId.slice(0, 8) : "";
    }
    const error = document.getElementById("task-result-error");
    error.textContent = data.error || "";
    error.hidden = !data.error;
    const plan = document.getElementById("task-plan");
    plan.textContent = data.plan || "";
    plan.hidden = !data.plan;
    const changes = data.changes || [];
    const changesPanel = document.getElementById("task-changes");
    const changeList = document.getElementById("change-list");
    changeList.replaceChildren();
    document.getElementById("change-count").textContent = changes.length + (changes.length === 1 ? " file" : " files");
    for (const change of changes) {
      const item = document.createElement("details");
      item.className = "change-item";
      const summary = document.createElement("summary");
      const path = document.createElement("code");
      path.textContent = change.path;
      const operation = document.createElement("span");
      operation.className = "badge";
      operation.textContent = change.operation;
      summary.append(path, operation);
      const diff = buildLineDiff(change.original_content, change.updated_content);
      const comparison = document.createElement("div");
      if (diff) {
        comparison.className = "change-diff";
        const heading = document.createElement("div");
        heading.className = "diff-heading";
        heading.textContent = "Line-by-line review · " +
          diff.filter(row => row.type === "added").length + " additions · " +
          diff.filter(row => row.type === "removed").length + " deletions";
        const code = document.createElement("div");
        code.className = "diff-lines";
        for (const row of diff) {
          const line = document.createElement("div");
          line.className = "diff-line diff-" + row.type;
          const marker = document.createElement("span");
          marker.className = "diff-marker";
          marker.textContent = row.type === "added" ? "+" : row.type === "removed" ? "−" : " ";
          const content = document.createElement("code");
          content.textContent = row.text || " ";
          line.append(marker, content);
          code.append(line);
        }
        comparison.append(heading, code);
      } else {
        comparison.className = "change-comparison";
        for (const [label, value] of [["Before", change.original_content], ["After", change.updated_content]]) {
          const column = document.createElement("section");
          const heading = document.createElement("h4");
          heading.textContent = label + (change.operation === "delete" && label === "After" ? " · deleted" : " · large file");
          const code = document.createElement("pre");
          code.textContent = value == null
            ? (change.operation === "delete" ? "(file will be deleted)" : "(new file)")
            : value;
          column.append(heading, code);
          comparison.append(column);
        }
      }
      item.append(summary, comparison);
      if (data.status === "review" && change.operation !== "delete") {
        const editorWrap = document.createElement("section");
        editorWrap.className = "change-editor-wrap";
        const editorLabel = document.createElement("label");
        editorLabel.textContent = "Revise this pending file";
        const editor = document.createElement("textarea");
        editor.className = "change-editor";
        editor.rows = 9;
        editor.maxLength = 100000;
        editor.spellcheck = false;
        editor.value = change.updated_content || "";
        const save = document.createElement("button");
        save.type = "button";
        save.className = "secondary";
        save.textContent = "Save revision";
        const feedback = document.createElement("span");
        feedback.className = "change-editor-feedback";
        save.addEventListener("click", async () => {
          save.disabled = true;
          feedback.textContent = "Saving…";
          try {
            await request("/api/tasks/" + encodeURIComponent(currentTaskId) + "/changes", {
              method: "PATCH",
              body: JSON.stringify({ path: change.path, content: editor.value })
            });
            feedback.textContent = "Saved. Updated diff is shown above.";
            await showTaskById(currentTaskId);
          } catch (error) {
            feedback.textContent = error.message;
          } finally {
            save.disabled = false;
          }
        });
        editorWrap.append(editorLabel, editor, save, feedback);
        item.append(editorWrap);
      } else if (data.status === "review" && change.operation === "delete") {
        const note = document.createElement("p");
        note.className = "change-editor-feedback";
        note.textContent = "This deletion is pending approval. Ask the agent to restore the file if you want to keep it.";
        item.append(note);
      }
      changeList.append(item);
    }
    changesPanel.hidden = changes.length === 0;
    commitPanel.hidden = data.status !== "review" || changes.length === 0;
    approveCommit.disabled = commitPanel.hidden;
    const controls = document.getElementById("task-controls");
    controls.replaceChildren();
    if (data.status === "failed" && currentTaskId) {
      const retry = document.createElement("button");
      retry.textContent = data.phase === "implement" ? "Retry file edits" : "Retry planning";
      retry.addEventListener("click", () => operateTask("retry"));
      controls.append(retry);
    }
    if (data.status === "planned" && currentTaskId) {
      const implement = document.createElement("button");
      implement.className = "primary";
      implement.textContent = "Prepare file changes";
      implement.addEventListener("click", () => operateTask("implement"));
      controls.append(implement);
    }
    if (["queued", "planning", "editing"].includes(data.status) && currentTaskId) {
      const cancel = document.createElement("button");
      cancel.textContent = "Cancel task";
      cancel.addEventListener("click", () => operateTask("cancel"));
      controls.append(cancel);
    }
  }

  async function showTaskById(id) {
    const data = await request("/api/tasks/" + encodeURIComponent(id));
    showTask(data);
    return data;
  }

  async function pollTask(id) {
    if (polling) return;
    polling = true;
    let stream = null;
    try {
      if (typeof EventSource !== "function") throw new Error("Live progress streaming is unavailable in this browser.");
      await new Promise((resolve, reject) => {
        let settled = false;
        let connectionErrors = 0;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(connectTimer);
          clearTimeout(maxTimer);
          stream?.close();
          resolve();
        };
        const fail = error => {
          if (settled) return;
          settled = true;
          clearTimeout(connectTimer);
          clearTimeout(maxTimer);
          stream?.close();
          reject(error);
        };
        stream = new EventSource(
          apiBase + "/api/tasks/" + encodeURIComponent(id) + "/events?after=" + encodeURIComponent(String(currentTaskEventSequence)),
          { withCredentials: true }
        );
        const connectTimer = setTimeout(() => fail(new Error("Could not connect to live task progress.")), 8000);
        const maxTimer = setTimeout(() => fail(new Error("Live task progress timed out. Switching to status checks.")), 10 * 60 * 1000);
        stream.onopen = () => { connectionErrors = 0; };
        stream.addEventListener("ready", () => clearTimeout(connectTimer));
        stream.addEventListener("task_event", event => {
          try {
            const update = JSON.parse(event.data);
            const progress = document.getElementById("task-progress");
            const item = document.createElement("li");
            const label = document.createElement("strong");
            label.textContent = String(update.event_type || "Task update").replaceAll("_", " ");
            item.append(label);
            if (update.detail) {
              const detail = document.createElement("span");
              detail.textContent = " · " + update.detail;
              item.append(detail);
            }
            progress.append(item);
            while (progress.children.length > 12) progress.firstElementChild.remove();
            document.getElementById("task-result-status").textContent = update.event_type || "Working";
          } catch {}
        });
        stream.addEventListener("task_state", async () => {
          try {
            await showTaskById(id);
            await loadTaskHistory();
            finish();
          } catch (error) { fail(error); }
        });
        stream.addEventListener("stream_error", event => {
          let message = "The live task stream was interrupted.";
          try { message = JSON.parse(event.data).error || message; } catch {}
          fail(new Error(message));
        });
        stream.onerror = () => {
          connectionErrors++;
          if (connectionErrors >= 3 && stream?.readyState === EventSource.CLOSED) {
            fail(new Error("Live task progress disconnected."));
          }
        };
      });
    } catch {
      try {
        let latest = null;
        for (let attempt = 0; attempt < 60; attempt++) {
          latest = await showTaskById(id);
          if (!["queued", "planning", "editing", "committing"].includes(latest.status)) {
            await loadTaskHistory();
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 30000));
        }
        document.getElementById("task-result-error").textContent =
          "This task is still running in the background. Select it in Recent tasks to resume checking.";
        document.getElementById("task-result-error").hidden = false;
      } catch (error) {
        document.getElementById("task-result-error").textContent = error.message;
        document.getElementById("task-result-error").hidden = false;
      }
    } finally {
      stream?.close();
      polling = false;
    }
  }

  async function loadTaskHistory() {
    try {
      const data = await request("/api/tasks");
      taskHistory.replaceChildren();
      if (!data.tasks.length) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "No saved tasks yet.";
        taskHistory.append(empty);
        return;
      }
      for (const saved of data.tasks) {
        const button = document.createElement("button");
        button.className = "history-item";
        button.type = "button";
        const prompt = document.createElement("span");
        prompt.textContent = saved.prompt;
        const state = document.createElement("small");
        state.textContent = saved.status;
        button.append(prompt, state);
        button.addEventListener("click", async () => {
          try {
            const loaded = await showTaskById(saved.task_id);
            if (["queued", "planning", "editing"].includes(loaded.status)) pollTask(loaded.task_id);
          } catch (error) { repoStatus.textContent = error.message; }
        });
        taskHistory.append(button);
      }
    } catch (error) {
      taskHistory.textContent = error.message;
    }
  }

  async function operateTask(operation) {
    if (!currentTaskId) return;
    try {
      await request("/api/tasks/" + encodeURIComponent(currentTaskId) + "/" + operation, { method: "POST" });
      const taskId = currentTaskId;
      await showTaskById(taskId);
      await loadTaskHistory();
      if (["retry", "implement"].includes(operation)) pollTask(taskId);
    } catch (error) {
      document.getElementById("task-result-error").textContent = error.message;
      document.getElementById("task-result-error").hidden = false;
    }
  }

  approveCommit.addEventListener("click", async () => {
    if (!currentTaskId || approveCommit.disabled) return;
    const fileList = [...document.querySelectorAll("#change-list .change-item summary code")]
      .map(node => node.textContent);
    const message = commitMessageInput.value.trim();
    const confirmation = [
      "Push this reviewed commit to the existing main branch?",
      "Repository: " + currentRepository,
      "Branch: main",
      "Commit message: " + message,
      "Files: " + fileList.join(", "),
      "Base commit: " + currentBaseSha
    ].join("\n");
    if (!window.confirm(confirmation)) return;
    const taskId = currentTaskId;
    approveCommit.disabled = true;
    document.getElementById("task-result-status").textContent = "Committing to main";
    approveCommit.textContent = "Commit in progress…";
    try {
      const result = await request("/api/tasks/" + encodeURIComponent(taskId) + "/approve-commit", {
        method: "POST",
        body: JSON.stringify({ approved: true, expectedSha: currentBaseSha, commitMessage: message })
      });
      await showTaskById(taskId);
      await loadTaskHistory();
      if (!result.commitSha) {
        document.getElementById("task-result-error").textContent = "GitHub did not confirm a commit.";
        document.getElementById("task-result-error").hidden = false;
      }
    } catch (error) {
      try { await showTaskById(taskId); } catch {}
      document.getElementById("task-result-error").textContent = error.message;
      document.getElementById("task-result-error").hidden = false;
      approveCommit.textContent = "Review and approve commit";
      approveCommit.disabled = commitPanel.hidden;
    }
  });

  async function checkConnection() {
    if (!apiConfigured) {
      connect.disabled = true;
      connectionStatus.textContent = "Backend URL is not configured. Set apiBaseUrl in coding-config.js to your deployed Cloudflare Worker URL before connecting GitHub.";
      return;
    }
    connect.disabled = false;
    try {
      const data = await request("/api/me");
      if (data.signedIn && data.githubLogin === "Obito-33") setConnected(data.githubLogin);
      else throw new Error("Sign in again with the authorized account.");
    } catch (error) {
      if (new URLSearchParams(location.search).get("auth") === "failed") {
        connectionStatus.textContent = "GitHub sign-in was not accepted. Check the approved account and try again.";
      } else if (error.status === 401) {
        connectionStatus.textContent = "Not connected. Sign in with Obito-33 to continue.";
      } else {
        connectionStatus.textContent = "Could not reach the coding backend: " + error.message;
      }
    }
  }

  connect.addEventListener("click", () => location.assign(apiBase + "/auth/github"));

  disconnect.addEventListener("click", async () => {
    disconnect.disabled = true;
    try {
      await request("/auth/logout", { method: "POST" });
      signedIn = false;
      repositoryUrl.disabled = true;
      repositoryPicker.disabled = true;
      inspect.disabled = true;
      task.disabled = true;
      start.disabled = true;
      disconnect.hidden = true;
      connect.hidden = false;
      repoDetails.hidden = true;
      taskResult.hidden = true;
      document.getElementById("repository-options").replaceChildren();
      connectionTitle.textContent = "Sign in with GitHub";
      connectionCopy.textContent = "Repository access comes from the GitHub App installed on selected repositories.";
      document.getElementById("profileName").textContent = "Guest";
      document.getElementById("profileState").textContent = "Sign in to code repositories";
      connectionStatus.textContent = "Disconnected.";
      repoStatus.textContent = "Connect GitHub to inspect a repository.";
      taskHistory.textContent = "Sign in to see saved tasks.";
    } catch (error) {
      connectionStatus.textContent = error.message;
    } finally {
      disconnect.disabled = false;
    }
  });

  repositoryPicker.addEventListener("change", () => {
    if (repositoryPicker.value) repositoryUrl.value = repositoryPicker.value;
    updateStartButton();
  });
  repositoryUrl.addEventListener("input", () => {
    if (repositoryPicker.value && repositoryPicker.value !== repositoryUrl.value) repositoryPicker.value = "";
    updateStartButton();
  });

  inspect.addEventListener("click", async () => {
    if (!signedIn || !repositoryUrl.value.trim()) {
      repoStatus.textContent = "Paste a repository URL first.";
      return;
    }
    inspect.disabled = true;
    repoDetails.hidden = true;
    repoStatus.textContent = "Checking GitHub App access and reading the repository tree…";
    try {
      const data = await request("/api/repositories/inspect", {
        method: "POST",
        body: JSON.stringify({ repositoryUrl: repositoryUrl.value.trim() })
      });
      document.getElementById("repo-name").textContent = data.repository.fullName;
      document.getElementById("repo-branch").textContent = "Default branch: " + data.repository.defaultBranch;
      document.getElementById("repo-visibility").textContent = data.repository.private ? "Private" : "Public";
      document.getElementById("file-count").textContent = data.fileCountReturned + " files shown";
      const list = document.getElementById("file-list");
      list.replaceChildren();
      for (const file of data.files) {
        const item = document.createElement("li");
        const path = document.createElement("span");
        path.textContent = file.path;
        const size = document.createElement("small");
        size.textContent = file.size.toLocaleString() + " B";
        item.append(path, size);
        list.append(item);
      }
      document.getElementById("tree-note").textContent = data.treeTruncated
        ? "This repository is large. Showing the first 2,000 file paths."
        : "Repository tree read successfully.";
      repoDetails.hidden = false;
      repoStatus.textContent = "Repository access verified.";
    } catch (error) {
      repoStatus.textContent = error.message;
    } finally {
      inspect.disabled = !signedIn;
    }
  });

  start.addEventListener("click", async () => {
    if (!signedIn || !repositoryUrl.value.trim() || !task.value.trim()) return;
    start.disabled = true;
    taskResult.hidden = false;
    document.getElementById("task-result-error").hidden = true;
    document.getElementById("task-plan").hidden = true;
    document.getElementById("task-result-status").textContent = "Submitting";
    document.getElementById("task-result-repo").textContent = repositoryUrl.value.trim();
    document.getElementById("task-result-id").textContent = "";
    try {
      const created = await request("/api/tasks", {
        method: "POST",
        body: JSON.stringify({ repositoryUrl: repositoryUrl.value.trim(), prompt: task.value.trim() })
      });
      showTask(created);
      await loadTaskHistory();
      pollTask(created.taskId);
    } catch (error) {
      document.getElementById("task-result-status").textContent = "Not queued";
      document.getElementById("task-result-error").textContent = error.message;
      document.getElementById("task-result-error").hidden = false;
    } finally {
      updateStartButton();
    }
  });

  task.addEventListener("input", () => {
    count.textContent = task.value.length.toLocaleString() + " / 5000";
    updateStartButton();
  });
  document.getElementById("refresh-tasks").addEventListener("click", loadTaskHistory);
  checkConnection();
})();
