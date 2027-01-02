(() => {
  const $ = id => document.getElementById(id);
  const messages = $("messages");
  const input = $("chatInput");
  const form = $("chatForm");
  const welcome = $("welcome");
  const api = (window.JESUSTYSON_CODING_CONFIG || {}).apiBaseUrl || "";
  const storageKey = "jtai-chats";
  let chats = [];
  let active = [];
  let activeId = null;
  let attachments = [];
  let signedIn = false;
  let selectedModel = "";
  const pendingSaves = new Map();

  async function apiRequest(path, options = {}) {
    const response = await fetch(api.replace(/\/$/, "") + path, {
      credentials: "include", cache: "no-store", ...options,
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "The coding API request failed.");
    return data;
  }

  function scheduleRemoteSave(chat) {
    if (!signedIn || !api) return;
    clearTimeout(pendingSaves.get(chat.id));
    const timer = setTimeout(() => {
      apiRequest("/api/conversations", { method: "PUT", body: JSON.stringify(chat) })
        .then(() => { $("profileState").textContent = "Signed in · conversations synced"; })
        .catch(() => { $("profileState").textContent = "Signed in · conversation sync failed"; });
      pendingSaves.delete(chat.id);
    }, 450);
    pendingSaves.set(chat.id, timer);
  }

  function inlineMarkdown(parent, text) {
    const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|https?:\/\/[^\s<]+)/g;
    let offset = 0;
    for (const match of text.matchAll(pattern)) {
      parent.append(document.createTextNode(text.slice(offset, match.index)));
      const value = match[0];
      let node;
      if (value.startsWith("**")) {
        node = document.createElement("strong");
        node.textContent = value.slice(2, -2);
      } else if (value.startsWith("`")) {
        node = document.createElement("code");
        node.textContent = value.slice(1, -1);
      } else if (value.startsWith("*")) {
        node = document.createElement("em");
        node.textContent = value.slice(1, -1);
      } else {
        node = document.createElement("a");
        node.href = value;
        node.rel = "noopener noreferrer";
        node.target = "_blank";
        node.textContent = value;
      }
      parent.append(node);
      offset = match.index + value.length;
    }
    parent.append(document.createTextNode(text.slice(offset)));
  }

  function highlightCode(code, language) {
    const keywords = /\b(?:const|let|var|function|return|if|else|for|while|class|new|import|from|export|async|await|try|catch|throw|def|None|True|False|print|public|static|void|int|string|boolean|package|func|fn|mut|use|pub|impl|struct)\b/g;
    const strings = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g;
    const comments = /(\/\/[^\n]*|#[^\n]*)/g;
    const numbers = /\b\d+(?:\.\d+)?\b/g;
    const combined = new RegExp([comments.source, strings.source, keywords.source, numbers.source].join("|"), "g");
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of code.textContent.matchAll(combined)) {
      fragment.append(document.createTextNode(code.textContent.slice(offset, match.index)));
      const token = match[0];
      const span = document.createElement("span");
      span.className = token.startsWith("//") || token.startsWith("#") ? "syntax-comment" :
        token.startsWith("'") || token.startsWith('"') || token.startsWith("`") ? "syntax-string" :
          /^\d/.test(token) ? "syntax-number" : "syntax-keyword";
      span.textContent = token;
      fragment.append(span);
      offset = match.index + token.length;
    }
    fragment.append(document.createTextNode(code.textContent.slice(offset)));
    code.replaceChildren(fragment);
    if (language) code.className = "language-" + language.replace(/[^a-z0-9_-]/gi, "");
  }

  function renderMarkdown(container, source) {
    const lines = String(source).split("\n");
    let paragraph = [];
    let list = null;
    const flushParagraph = () => {
      if (!paragraph.length) return;
      const node = document.createElement("p");
      inlineMarkdown(node, paragraph.join(" "));
      container.append(node);
      paragraph = [];
    };
    const flushList = () => { if (list) { container.append(list); list = null; } };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fence = line.match(/^\s*```\s*([\w+-]*)\s*$/);
      if (fence) {
        flushParagraph(); flushList();
        const codeLines = [];
        while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) codeLines.push(lines[i]);
        const wrapper = document.createElement("div");
        wrapper.className = "code-block";
        const toolbar = document.createElement("div");
        toolbar.className = "code-toolbar";
        const label = document.createElement("span");
        label.textContent = fence[1] || "code";
        const copy = document.createElement("button");
        copy.type = "button";
        copy.textContent = "Copy code";
        copy.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(code.textContent);
            copy.textContent = "Copied";
            setTimeout(() => { copy.textContent = "Copy code"; }, 1400);
          } catch { copy.textContent = "Copy unavailable"; }
        });
        toolbar.append(label, copy);
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        code.textContent = codeLines.join("\n");
        highlightCode(code, fence[1]);
        pre.append(code);
        wrapper.append(toolbar, pre);
        container.append(wrapper);
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.+)$/);
      if (heading) {
        flushParagraph(); flushList();
        const node = document.createElement("h" + heading[1].length);
        inlineMarkdown(node, heading[2]);
        container.append(node);
        continue;
      }
      const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);
      if (item) {
        flushParagraph();
        if (!list) list = document.createElement(/^\s*\d+\./.test(line) ? "ol" : "ul");
        const node = document.createElement("li");
        inlineMarkdown(node, item[1]);
        list.append(node);
        continue;
      }
      if (!line.trim()) { flushParagraph(); flushList(); continue; }
      flushList();
      paragraph.push(line);
    }
    flushParagraph(); flushList();
  }

  function addMessage(role, text) {
    const row = document.createElement("div");
    row.className = "message " + role;
    if (role === "assistant") {
      const avatar = document.createElement("div");
      avatar.className = "message-avatar";
      avatar.textContent = "J";
      row.append(avatar);
    }
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (role === "assistant") renderMarkdown(bubble, text);
    else bubble.textContent = text;
    row.append(bubble);
    if (role === "assistant" && "speechSynthesis" in window) {
      const speak = document.createElement("button");
      speak.type = "button";
      speak.textContent = "🔊";
      speak.title = "Read response aloud";
      speak.setAttribute("aria-label", "Read response aloud");
      speak.style.cssText = "border:0;background:transparent;color:var(--muted,#888);cursor:pointer;padding:6px;margin-left:6px";
      speak.addEventListener("click", () => {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(String(text));
        utterance.lang = /[\\u0B80-\\u0BFF]/.test(String(text)) ? "ta-IN" : "en-IN";
        window.speechSynthesis.speak(utterance);
      });
      row.append(speak);
    }
    messages.append(row);
    messages.scrollTop = messages.scrollHeight;
    welcome.hidden = true;
    return bubble;
  }

  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(chats.slice(-50))); } catch {}
    const chat = chats.find(item => item.id === activeId);
    if (chat) scheduleRemoteSave(chat);
  }

  function save() {
    if (!active.length) return;
    if (!activeId) activeId = crypto.randomUUID();
    const existing = chats.find(chat => chat.id === activeId);
    const title = existing?.title || active.find(message => message.role === "user")?.text.slice(0, 56) || "New chat";
    chats = chats.filter(chat => chat.id !== activeId);
    chats.push({ id: activeId, title, messages: active });
    persist();
    renderHistory($("chatSearch")?.value || "");
    updateUsage();
  }

  function openChat(chat) {
    activeId = chat.id;
    active = chat.messages.slice();
    messages.replaceChildren();
    active.forEach(message => addMessage(message.role, message.text));
    welcome.hidden = active.length > 0;
    $("sidebar").classList.remove("open");
  }

  function renderHistory(query = "") {
    const host = $("chatHistory");
    host.replaceChildren();
    const visible = chats.slice().reverse().filter(chat => chat.title.toLowerCase().includes(query.toLowerCase()));
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "side-muted";
      empty.textContent = query ? "No matching chats." : "Your recent conversations will appear here.";
      host.append(empty);
      return;
    }
    for (const chat of visible) {
      const row = document.createElement("div");
      row.className = "history-row";
      const select = document.createElement("button");
      select.type = "button";
      select.className = "side-link history-select";
      select.textContent = chat.title;
      select.title = chat.title;
      select.addEventListener("click", () => openChat(chat));
      const rename = document.createElement("button");
      rename.type = "button";
      rename.className = "history-action";
      rename.textContent = "Rename";
      rename.setAttribute("aria-label", "Rename " + chat.title);
      rename.addEventListener("click", () => {
        const title = window.prompt("Conversation name", chat.title);
        if (title === null || !title.trim()) return;
        chat.title = title.trim().slice(0, 80);
        persist();
        apiRequest("/api/conversations", { method: "PUT", body: JSON.stringify(chat) }).catch(() => {});
        renderHistory($("chatSearch")?.value || "");
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "history-action";
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", "Delete " + chat.title);
      remove.addEventListener("click", () => {
        if (!window.confirm("Delete this saved conversation?")) return;
        chats = chats.filter(item => item.id !== chat.id);
        clearTimeout(pendingSaves.get(chat.id)); pendingSaves.delete(chat.id);
        if (signedIn) apiRequest("/api/conversations/" + encodeURIComponent(chat.id), { method: "DELETE" })
          .catch(() => { $("profileState").textContent = "Signed in · conversation sync failed"; });
        if (activeId === chat.id) { activeId = null; active = []; messages.replaceChildren(); welcome.hidden = false; }
        persist(); renderHistory($("chatSearch")?.value || ""); updateUsage();
      });
      row.append(select, rename, remove);
      host.append(row);
    }
  }

  function updateUsage() {
    const modal = $("usageModal");
    const summary = modal.querySelector("[data-usage-summary]");
    if (summary) summary.textContent = chats.length + " saved conversations · " +
      chats.reduce((total, chat) => total + chat.messages.length, 0) + " saved messages on this device.";
  }

  async function loadModelInfo() {
    const statusNodes = [$("modelStatus"), $("providerStatus"), $("data-ai-readiness")];
    if (!api) {
      statusNodes.forEach(node => { if (node) node.textContent = "Backend URL is not configured."; });
      return;
    }
    try {
      const response = await fetch(api.replace(/\/$/, "") + "/health", { cache: "no-store" });
      const info = await response.json();
      if (!response.ok || info.service !== "jesustyson-coding-agent-api") throw new Error("Health check failed.");
      const name = info.model || "Unknown model";
      const allowedModels = ["@cf/google/gemma-4-26b-a4b-it"];
      const storedModel = localStorage.getItem("jtai-model");
      selectedModel = allowedModels.includes(storedModel) ? storedModel : name;
      const selectedLabel = "Gemma 4";
      const provider = info.provider || "Unknown provider";
      $("modelName").textContent = selectedLabel;
      $("modelMenuName").textContent = selectedLabel;
      $("modelMenuProvider").textContent = provider + " · " + name;
      $("providerName").textContent = provider;
      document.querySelectorAll("[data-active-model]").forEach(node => { node.textContent = selectedLabel; });
      const readiness = info.aiReady ? "AI ready · free-plan limit enabled" : "AI setup required · inference is blocked";
      statusNodes.forEach(node => { if (node) node.textContent = readiness; });
      $("providerStatus").dataset.ready = String(Boolean(info.aiReady));
      try {
        const account = await apiRequest("/api/me");
        signedIn = Boolean(account.signedIn);
        if (signedIn) {
          $("profileName").textContent = account.githubLogin || "Obito-33";
          try {
            const saved = await apiRequest("/api/conversations");
            const local = new Map(chats.map(chat => [chat.id, chat]));
            for (const chat of (saved.conversations || [])) local.set(chat.id, { id: chat.id, title: chat.title, messages: chat.messages });
            chats = [...local.values()].slice(-50);
            for (const chat of chats) scheduleRemoteSave(chat);
            persist(); renderHistory(); updateUsage();
            $("profileState").textContent = "Signed in · syncing conversations";
            if ("Notification" in window && Notification.permission === "granted") startReminderPolling();
          } catch { $("profileState").textContent = "Signed in · conversation sync unavailable"; }
        }
      } catch { signedIn = false; }
    } catch {
      statusNodes.forEach(node => { if (node) node.textContent = "Could not verify model availability."; });
      $("providerStatus").dataset.ready = "false";
    }
  }

  try { chats = JSON.parse(localStorage.getItem(storageKey) || "[]"); } catch { chats = []; }
  if (!Array.isArray(chats)) chats = [];
  renderHistory(); updateUsage();

  $("newChat").onclick = () => {
    activeId = null; active = []; attachments = [];
    messages.replaceChildren(); welcome.hidden = false; input.focus();
    $("sidebar").classList.remove("open");
  };
  $("openSidebar").onclick = () => $("sidebar").classList.add("open");
  $("closeSidebar").onclick = () => $("sidebar").classList.remove("open");
  $("showUsage").onclick = () => { updateUsage(); $("usageModal").hidden = false; };
  $("showSettings").onclick = () => $("settingsModal").hidden = false;
  document.querySelectorAll("[data-close]").forEach(button => {
    button.onclick = () => { const modal = $(button.dataset.close); if (modal) modal.hidden = true; };
  });
  document.querySelectorAll("[data-model-id]").forEach(button => {
    button.addEventListener("click", () => {
      selectedModel = button.dataset.modelId;
      localStorage.setItem("jtai-model", selectedModel);
      const label = button.dataset.modelLabel;
      $("modelName").textContent = label;
      $("modelMenuName").textContent = label;
      document.querySelectorAll("[data-model-id]").forEach(item => item.classList.toggle("active", item === button));
      $("modelMenu").hidden = true;
      $("modelSelect").setAttribute("aria-expanded", "false");
    });
  });
  $("modelSelect").onclick = () => {
    $("modelMenu").hidden = !$("modelMenu").hidden;
    $("modelSelect").setAttribute("aria-expanded", String(!$("modelMenu").hidden));
  };
  const search = $("chatSearch");
  $("searchChats").onclick = () => { search.hidden = !search.hidden; if (!search.hidden) search.focus(); else { search.value = ""; renderHistory(); } };
  search.addEventListener("input", () => renderHistory(search.value));

  const openGithub = () => {
    if (api) location.assign(api.replace(/\/$/, "") + "/auth/github");
    else addMessage("assistant", "The coding API URL is missing. Set apiBaseUrl in coding-config.js before connecting GitHub.");
  };
  const openGoogle = () => {
    if (api) location.assign(api.replace(/\/$/, "") + "/auth/google");
    else addMessage("assistant", "The coding API URL is missing. Set apiBaseUrl in coding-config.js before signing in.");
  };
  $("topGithub").onclick = openGithub;
  $("connectGithubInline").onclick = openGithub;
  $("githubLogin").onclick = openGithub;
  $("googleLogin").onclick = openGoogle;
  $("accountMenu").onclick = () => $("settingsModal").hidden = false;
  $("openLegacy").onclick = () => { $("legacyWorkspace").hidden = false; $("openLegacy").setAttribute("aria-expanded", "true"); $("task").focus(); };
  $("hideLegacy").onclick = () => { $("legacyWorkspace").hidden = true; $("openLegacy").setAttribute("aria-expanded", "false"); };
  $("connect-github").addEventListener("click", openGithub);
  document.querySelectorAll("[data-prompt]").forEach(button => {
    button.onclick = () => { input.value = button.dataset.prompt; input.focus(); };
  });

  const voiceButton = document.createElement("button");
  voiceButton.type = "button";
  voiceButton.textContent = "🎙 Voice";
  voiceButton.className = "attach-btn";
  voiceButton.setAttribute("aria-label", "Start voice input");
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  voiceButton.addEventListener("click", () => {
    if (!SpeechRecognition) {
      voiceButton.textContent = "Voice unavailable";
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "ta-IN";
    recognition.interimResults = true;
    recognition.onstart = () => { voiceButton.textContent = "Listening…"; };
    recognition.onresult = event => {
      const transcript = [...event.results].map(result => result[0].transcript).join(" ");
      input.value = transcript;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    recognition.onerror = () => { voiceButton.textContent = "🎙 Voice"; };
    recognition.onend = () => { voiceButton.textContent = "🎙 Voice"; input.focus(); };
    recognition.start();
  });
  $("chatForm").querySelector(".composer-tools").insertBefore(voiceButton, $("sendMessage"));

  const attachButton = $("attachFiles");
  const filePicker = $("filePicker");
  attachButton.onclick = () => filePicker.click();
  filePicker.accept = ".txt,.md,.csv,.json,.js,.ts,.html,.css,.py,.pdf,text/plain,text/markdown,application/pdf";
  filePicker.addEventListener("change", async () => {
    const chosen = [...filePicker.files].slice(0, 3);
    let total = 0; attachments = [];
    for (const file of chosen) {
      if (file.size > 2 * 1024 * 1024 || total + file.size > 3 * 1024 * 1024) continue;
      try {
        let content = "";
        if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
          if (!window.pdfjsLib) throw new Error("PDF reader did not load. Refresh and try again.");
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
          const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise, pages = [];
          for (let n = 1; n <= Math.min(pdf.numPages, 12); n++) {
            const page = await pdf.getPage(n), text = await page.getTextContent();
            pages.push(text.items.map(item => item.str || "").join(" "));
          }
          content = "[PDF text from " + Math.min(pdf.numPages, 12) + " of " + pdf.numPages + " pages]\n" + pages.join("\n");
        } else content = await file.text();
        if (content.includes("\u0000")) continue;
        attachments.push({ name: file.name, content: content.slice(0, 5000) }); total += file.size;
      } catch (error) { addMessage("assistant", "Could not read " + file.name + ": " + error.message); }
    }
    attachButton.textContent = attachments.length ? "＋ " + attachments.length + " attached" : "＋ Attach files";
  });

  function watchTask(beforeId) {
    const target = $("task-result");
    const observer = new MutationObserver(() => {
      const id = $("task-result-id").textContent;
      const status = $("task-result-status").textContent.toLowerCase();
      if (!id || id === beforeId || !["planned", "review", "failed", "cancelled", "committed"].includes(status)) return;
      const details = ["Coding task status: " + status];
      const error = $("task-result-error").textContent.trim();
      const plan = $("task-plan").textContent.trim();
      if (error) details.push(error);
      if (plan) details.push(plan);
      const operations = [...document.querySelectorAll("#change-list .change-item summary")]
        .map(item => item.textContent.trim());
      if (operations.length) details.push("Pending changes: " + operations.join(", "));
      const result = details.join("\n\n");
      addMessage("assistant", result);
      active.push({ role: "assistant", text: result }); save();
      observer.disconnect();
    });
    observer.observe(target, { subtree: true, childList: true, characterData: true, attributes: true });
    setTimeout(() => observer.disconnect(), 15 * 60 * 1000);
  }

    let reminderPollTimer = null;
  async function pollDueReminders() {
    if (!signedIn || !("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const result = await apiRequest("/api/reminders");
      let sent = [];
      try { sent = JSON.parse(localStorage.getItem("jt-reminders-notified") || "[]"); } catch {}
      const sentSet = new Set(sent);
      const now = Math.floor(Date.now() / 1000);
      for (const item of result.reminders || []) {
        if (item.status === "completed" || (item.status !== "due" && item.due_at > now)) continue;
        if (sentSet.has(item.reminder_id)) continue;
        const title = "GOLD reminder";
        const options = { body: item.title, tag: item.reminder_id, icon: "./gold-icon.svg" };
        try {
          const registration = await navigator.serviceWorker?.ready;
          if (registration?.showNotification) await registration.showNotification(title, options);
          else new Notification(title, options);
          sentSet.add(item.reminder_id);
        } catch {}
      }
      localStorage.setItem("jt-reminders-notified", JSON.stringify([...sentSet].slice(-200)));
    } catch {}
  }
  function startReminderPolling() {
    if (reminderPollTimer) return;
    reminderPollTimer = window.setInterval(pollDueReminders, 60_000);
    pollDueReminders();
  }

  async function handleGoldCommand(command) {
    const match = command.trim().match(/^\/(remember|memories|forget|remind|reminders|done|search|image|screen|notifications|help)(?:\s+([\s\S]*))?$/i);
    if (!match) return false;
    const name = match[1].toLowerCase(), arg = (match[2] || "").trim();
    const show = text => { addMessage("assistant", text); active.push({ role: "assistant", text }); save(); };
    if (name === "help") {
      show("GOLD commands:\n/remember text · /memories · /forget UUID\n/remind YYYY-MM-DD HH:mm | title · /reminders · /done UUID\n/search query · /image prompt · /screen [question] · /notifications");
      return true;
    }
    if (!signedIn) { show("Sign in with the authorized GitHub account first to use GOLD memory, reminders, search and image generation."); return true; }
    try {
      if (name === "remember") {
        if (!arg) { show("Usage: /remember your preference or note"); return true; }
        const r = await apiRequest("/api/memory", { method: "POST", body: JSON.stringify({ content: arg }) }); show("Saved memory. ID: " + r.memory.memory_id);
      } else if (name === "memories") {
        const r = await apiRequest("/api/memory");
        show(r.memories.length ? "Your saved memories:\n" + r.memories.map(x => "- " + x.content + "\n  ID: " + x.memory_id).join("\n") : "No saved memories yet. Use /remember followed by a note.");
      } else if (name === "forget") {
        if (!/^[0-9a-f-]{36}$/i.test(arg)) { show("Usage: /forget MEMORY_ID (use /memories to see IDs)"); return true; }
        await apiRequest("/api/memory/" + encodeURIComponent(arg), { method: "DELETE" }); show("Memory deleted.");
      } else if (name === "remind") {
        const p = arg.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s*\|\s*(.{1,160})$/);
        if (!p) { show("Usage: /remind YYYY-MM-DD HH:mm | reminder title (device local time)"); return true; }
        const due = new Date(p[1] + "T" + p[2] + ":00");
        const [year, month, day] = p[1].split("-").map(Number);
        const [hour, minute] = p[2].split(":").map(Number);
        if (!Number.isFinite(due.getTime()) || due.getFullYear() !== year ||
            due.getMonth() !== month - 1 || due.getDate() !== day ||
            due.getHours() !== hour || due.getMinutes() !== minute) {
          show("Invalid date or time. Use a real local calendar date and 24-hour time.");
          return true;
        }
        const r = await apiRequest("/api/reminders", { method: "POST", body: JSON.stringify({ title: p[3].trim(), due_at: Math.floor(due.getTime() / 1000) }) });
        show("Reminder saved for " + due.toLocaleString() + ". ID: " + r.reminder.reminder_id);
      } else if (name === "reminders") {
        const r = await apiRequest("/api/reminders");
        show(r.reminders.length ? "Your reminders:\n" + r.reminders.map(x => "- [" + x.status + "] " + x.title + " — " + new Date(x.due_at * 1000).toLocaleString() + "\n  ID: " + x.reminder_id).join("\n") : "No reminders yet. Use /remind YYYY-MM-DD HH:mm | title.");
      } else if (name === "done") {
        if (!/^[0-9a-f-]{36}$/i.test(arg)) { show("Usage: /done REMINDER_ID (use /reminders to see IDs)"); return true; }
        await apiRequest("/api/reminders/" + encodeURIComponent(arg) + "/complete", { method: "POST", body: "{}" }); show("Reminder marked complete.");
      } else if (name === "search") {
        if (!arg) { show("Usage: /search your query"); return true; }
        const r = await apiRequest("/api/search", { method: "POST", body: JSON.stringify({ query: arg }) });
        show(r.results.length ? "Web results for: " + arg + "\n" + r.results.map((x,i) => (i+1) + ". " + x.title + "\n" + x.url + (x.snippet ? "\n" + x.snippet : "")).join("\n\n") : "No search results found for: " + arg);
      } else if (name === "screen") {
        if (!navigator.mediaDevices?.getDisplayMedia) { show("Screen sharing is not supported in this browser. Try Chrome or Edge on a supported device."); return true; }
        if (!window.confirm("GOLD will send one frame from the screen/window you choose to Cloudflare AI for analysis. Hide passwords and private details first. Continue?")) return true;
        let stream;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
          const track = stream.getVideoTracks()[0];
          if (!track) throw new Error("No screen was selected.");
          const video = document.createElement("video");
          video.srcObject = stream; video.muted = true; video.playsInline = true;
          await video.play();
          await new Promise(resolve => requestAnimationFrame(resolve));
          const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = canvas.toDataURL("image/jpeg", 0.68);
          stream.getTracks().forEach(item => item.stop()); stream = null;
          const result = await apiRequest("/api/vision", { method: "POST", body: JSON.stringify({ prompt: arg, image }) });
          show(result.reply || "GOLD could not read the screen.");
        } catch (error) { show("Screen analysis stopped: " + (error.message || "Please try again.")); }
        finally { if (stream) stream.getTracks().forEach(item => item.stop()); }
      } else if (name === "notifications") {
        if (!("Notification" in window)) { show("This browser does not support notifications."); return true; }
        const permission = await Notification.requestPermission();
        if (permission === "granted") { show("GOLD reminders notifications enabled while this app is open."); await pollDueReminders(); startReminderPolling(); }
        else show("Notifications were not enabled. Allow notifications in your browser settings and try again.");
      } else if (name === "image") {
        if (!arg) { show("Usage: /image describe the image you want"); return true; }
        const r = await apiRequest("/api/images", { method: "POST", body: JSON.stringify({ prompt: arg }) });
        const label = "Generated image: " + arg, bubble = addMessage("assistant", label), img = document.createElement("img");
        img.src = r.dataURI; img.alt = arg; img.loading = "lazy"; img.style.cssText = "display:block;max-width:min(100%,640px);max-height:640px;border-radius:12px;margin-top:10px";
        bubble.append(img); active.push({ role: "assistant", text: label }); save();
      }
    } catch (error) { show("GOLD command failed: " + (error.message || "Please try again.")); }
    return true;
  }

async function send(text) {
    const clean = text.trim();
    if (!clean) return;
    const userDisplay = clean;
    let taskPrompt = clean;
    if (attachments.length) {
      const snippets = attachments.map(file => "\n\nAttached file: " + file.name + "\n" + file.content).join("");
      taskPrompt = (clean + snippets).slice(0, 4900);
    }
    active.push({ role: "user", text: userDisplay });
    addMessage("user", userDisplay);
    input.value = ""; input.style.height = "auto";
    attachments = []; attachButton.textContent = "＋ Attach files"; filePicker.value = "";
    save();

    if (await handleGoldCommand(clean)) return;

    const repo = $("chatRepo").value.trim();
    if (!repo) {
      const thinking = addMessage("assistant", "GOLD is thinking…");
      try {
        const chatMessages = active.slice(-12).map(message => ({
          role: message.role,
          text: message.text
        }));
        if (chatMessages.length && taskPrompt !== clean) {
          chatMessages[chatMessages.length - 1].text = taskPrompt;
        }
        const response = await fetch(api.replace(/\/$/, "") + "/api/chat/stream", {
          method: "POST", credentials: "include", cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: chatMessages, model: selectedModel || undefined })
        });
        if (!response.ok) {
          if ([404, 405, 501].includes(response.status)) {
            const fallback = await apiRequest("/api/chat", {
              method: "POST",
              body: JSON.stringify({ messages: chatMessages, model: selectedModel || undefined })
            });
            const fallbackReply = typeof fallback.reply === "string" ? fallback.reply.trim() : "";
            if (!fallbackReply) throw new Error("GOLD returned an empty response. Please try again.");
            thinking.replaceChildren();
            renderMarkdown(thinking, fallbackReply);
            active.push({ role: "assistant", text: fallbackReply });
            save();
            return;
          }
          const failure = await response.json().catch(() => ({}));
          throw new Error(failure.error || "GOLD could not start a streamed response.");
        }
        if (!response.body?.getReader) {
          const fallback = await apiRequest("/api/chat", {
            method: "POST",
            body: JSON.stringify({ messages: chatMessages, model: selectedModel || undefined })
          });
          const fallbackReply = typeof fallback.reply === "string" ? fallback.reply.trim() : "";
          if (!fallbackReply) throw new Error("GOLD returned an empty response. Please try again.");
          thinking.replaceChildren();
          renderMarkdown(thinking, fallbackReply);
          active.push({ role: "assistant", text: fallbackReply });
          save();
          return;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let reply = "";
        let completed = false;
        while (true) {
          const { value, done } = await reader.read();
          buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
          let boundary;
          while ((boundary = buffer.indexOf("\n\n")) >= 0) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const line = frame.split("\n").find(part => part.startsWith("data:"));
            if (!line) continue;
            let event;
            try { event = JSON.parse(line.slice(5).trim()); } catch { continue; }
            if (event.type === "delta" && typeof event.content === "string") {
              reply += event.content;
              thinking.textContent = reply;
            } else if (event.type === "error") {
              throw new Error(event.error || "GOLD could not complete this response.");
            } else if (event.type === "done") {
              if (typeof event.reply === "string") reply = event.reply;
              completed = true;
            }
          }
          if (done) break;
        }
        if (!completed || !reply.trim()) throw new Error("The response stream ended before GOLD completed its reply. Please retry.");
        thinking.replaceChildren();
        renderMarkdown(thinking, reply.trim());
        active.push({ role: "assistant", text: reply.trim() });
        save();
      } catch (error) {
        const reply = "GOLD couldn't reply: " + (error.message || "Please try again.");
        thinking.textContent = reply;
        active.push({ role: "assistant", text: reply });
        save();
      }
      return;
    }

    $("legacyWorkspace").hidden = false;
    $("repository-url").value = repo;
    $("task").value = taskPrompt;
    $("task").dispatchEvent(new Event("input", { bubbles: true }));
    if ($("start-task").disabled) {
      const reply = "Sign in first, then connect the repository through the GitHub App. The coding task has not been sent.";
      addMessage("assistant", reply); active.push({ role: "assistant", text: reply }); save(); return;
    }
    const reply = "I’m sending this to the coding task engine. It will inspect the selected repository and prepare a plan. Review proposed changes before approving a commit.";
    addMessage("assistant", reply); active.push({ role: "assistant", text: reply }); save();
    const beforeId = $("task-result-id").textContent;
    watchTask(beforeId);
    $("start-task").click();
  }

  form.addEventListener("submit", event => { event.preventDefault(); send(input.value); });
  input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 180) + "px"; });
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  $("profileState").textContent = "Sign in to code repositories";
  loadModelInfo();
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("./sw.js").catch(() => {});
})();
