const chat = document.getElementById("chat");
const input = document.getElementById("userInput");

const AI_BACKEND_URL = "https://jesustyson-ai-backend.jamaltyson378.workers.dev/";

let history = JSON.parse(
  localStorage.getItem("jesustyson_history") || "[]"
);

function addMessage(message, type) {
  const div = document.createElement("div");
  div.className = "message " + type;
  div.textContent = message;
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
}

function saveHistory() {
  localStorage.setItem(
    "jesustyson_history",
    JSON.stringify(history)
  );
}

function renderHistory() {
  chat.innerHTML = "";
  history.forEach(item => {
    addMessage(item.text, item.type);
  });
}

function getReply(data) {
  if (!data || typeof data !== "object") return null;

  const directReply =
    data.reply ??
    data.text ??
    data.output_text ??
    (typeof data.response === "string" ? data.response : null);

  if (typeof directReply === "string" && directReply.trim()) {
    return directReply.trim();
  }

  // Accept the usual Gemini generateContent response shape.
  const candidates =
    data.candidates ??
    data.response?.candidates ??
    data.data?.candidates;

  if (Array.isArray(candidates)) {
    const parts = candidates[0]?.content?.parts;
    if (Array.isArray(parts)) {
      const text = parts
        .map(part => part.text)
        .filter(part => typeof part === "string")
        .join("\n")
        .trim();
      if (text) return text;
    }
  }

  // Accept Gemini Interactions API model_output steps.
  const steps = data.steps ?? data.response?.steps;
  if (Array.isArray(steps)) {
    const text = steps
      .filter(step => step.type === "model_output")
      .flatMap(step => step.content || [])
      .map(part => part.text)
      .filter(part => typeof part === "string")
      .join("\n")
      .trim();
    if (text) return text;
  }

  return null;
}

function getBackendError(data, response, rawBody) {
  const error = data?.error ?? data?.message ?? data?.detail;
  if (typeof error === "string" && error.trim()) {
    return error.trim();
  }
  if (error && typeof error === "object") {
    const message = error.message ?? error.details ?? error.status;
    if (typeof message === "string" && message.trim()) {
      return message.trim();
    }
  }
  if (typeof rawBody === "string" && rawBody.trim()) {
    return rawBody.trim().slice(0, 1000);
  }

  return `HTTP ${response.status} ${response.statusText || "AI server error"}`;
}

async function sendMessage() {
  const message = input.value.trim();
  if (!message) return;

  const welcome = chat.querySelector(".welcome");
  if (welcome) welcome.remove();

  input.value = "";

  history.push({ text: message, type: "user" });
  addMessage(message, "user");
  saveHistory();

  const loading = document.createElement("div");
  loading.className = "message bot";
  loading.textContent = "JESUSTYSON AI is thinking...";
  chat.appendChild(loading);
  chat.scrollTop = chat.scrollHeight;

  try {
    const response = await fetch(AI_BACKEND_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message,
        language: document.getElementById("language").value
      })
    });

    const rawBody = await response.text();
    let data = null;

    if (rawBody) {
      try {
        data = JSON.parse(rawBody);
      } catch {
        if (response.ok) {
          throw new Error(
            `AI server returned HTTP ${response.status}, but its response was not valid JSON: ${rawBody.slice(0, 500)}`
          );
        }
      }
    }

    if (!response.ok) {
      throw new Error(getBackendError(data, response, rawBody));
    }

    const reply = getReply(data);
    if (!reply) {
      throw new Error(
        "AI server returned success but no reply text. Expected reply, text, output_text, Gemini candidates, or Interactions model_output."
      );
    }

    loading.remove();
    history.push({ text: reply, type: "bot" });
    addMessage(reply, "bot");
    saveHistory();
    speak(reply);
  } catch (error) {
    const details = error instanceof TypeError
      ? `Network/CORS connection failed: ${error.message}. Check the Worker URL and CORS response.`
      : error.message || String(error);

    loading.textContent = `AI server error: ${details}`;
  }
}

function quickAsk(message) {
  input.value = message;
  sendMessage();
}

function newChat() {
  history = [];
  localStorage.removeItem("jesustyson_history");
  chat.innerHTML = `
    <div class="welcome">
      <div class="logo">⚡</div>
      <h1>Welcome to JESUSTYSON AI</h1>
      <p>Your personal AI. Ask anything, anytime.</p>
    </div>
  `;
}

function showTool(tool) {
  const prompts = {
    "Study Assistant": "Act as my study assistant. Help me prepare for exams.",
    "PDF Assistant": "I want to upload and work with a PDF.",
    "Image Generator": "I want to generate an AI image.",
    "Voice Assistant": "Let's talk using voice."
  };

  input.value = prompts[tool] || tool;
  sendMessage();
}

function startVoice() {
  const Recognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

  if (!Recognition) {
    alert("Please use Chrome for voice recognition.");
    return;
  }

  const recognition = new Recognition();
  recognition.lang =
    document.getElementById("language").value;
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.onresult = event => {
    input.value = event.results[0][0].transcript;
    sendMessage();
  };

  recognition.onerror = () => {
    alert("Voice recognition failed. Try again.");
  };

  recognition.start();
}

function speak(message) {
  if (!("speechSynthesis" in window)) return;

  speechSynthesis.cancel();

  const speech = new SpeechSynthesisUtterance(message);
  speech.lang = document.getElementById("language").value;
  speech.rate = 1;

  speechSynthesis.speak(speech);
}

input.addEventListener("keydown", event => {
  if (event.key === "Enter") {
    sendMessage();
  }
});

renderHistory();
