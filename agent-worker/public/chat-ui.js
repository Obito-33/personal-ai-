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
      const provider = info.provider || "Unknown provider";
      $("modelName").textContent = name;
      $("modelMenuName").textContent = name;
      $("modelMenuProvider").textContent = provider;
      $("providerName").textContent = provider;
      document.querySelectorAll("[data-active-model]").forEach(node => { node.textContent = name; });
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
  $("hideLegacy").onclick = () => $("legacyWorkspace").hidden = true;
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
  filePicker.addEventListener("change", async () => {
    const chosen = [...filePicker.files].slice(0, 3);
    let total = 0;
    attachments = [];
    for (const file of chosen) {
      if (file.size > 4000 || total + file.size > 9000) continue;
      const content = await file.text();
      if (content.includes("\u0000")) continue;
      attachments.push({ name: file.name, content });
      total += file.size;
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

  async function send(text) {
    const clean = text.trim();
    if (!clean) return;
    const userDisplay = clean;
    let taskPrompt = clean;
    if (attachments.length) {
      const snippets = attachments.map(file => "\n\nAttached file: " + file.name + "\n```text\n" + file.content + "\n```").join("");
      taskPrompt = (clean + snippets).slice(0, 4900);
    }
    active.push({ role: "user", text: userDisplay });
    addMessage("user", userDisplay);
    input.value = ""; input.style.height = "auto";
    attachments = []; attachButton.textContent = "＋ Attach files"; filePicker.value = "";
    save();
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
        const result = await apiRequest("/api/chat", {
          method: "POST",
          body: JSON.stringify({ messages: chatMessages })
        });
        const reply = typeof result.reply === "string" && result.reply.trim()
          ? result.reply.trim()
          : "GOLD returned an empty response. Please try again.";
        thinking.replaceChildren();
        renderMarkdown(thinking, reply);
        active.push({ role: "assistant", text: reply });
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
})();
