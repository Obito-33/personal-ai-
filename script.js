
const chat = document.getElementById("chat");
const input = document.getElementById("userInput");

const AI_BACKEND_URL = "https://jesustyson-ai-backend.jamaltyson378.workers.dev/"; 
// We will add your secure AI backend URL next.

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

async function sendMessage() {
  const message = input.value.trim();
  if (!message) return;

  const welcome = chat.querySelector(".welcome");
  if (welcome) welcome.remove();

  input.value = "";

  history.push({ text: message, type: "user" });
  addMessage(message, "user");
  saveHistory();

  if (!AI_BACKEND_URL) {
    const reply =
      "Your message was received! JESUSTYSON AI backend is not connected yet. We will connect the real AI in the next step.";
    history.push({ text: reply, type: "bot" });
    addMessage(reply, "bot");
    saveHistory();
    return;
  }

  const loading = document.createElement("div");
  loading.className = "message bot";
  loading.textContent = "JESUSTYSON AI is thinking...";
  chat.appendChild(loading);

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

    if (!response.ok) {
      throw new Error("AI server error");
    }

    const data = await response.json();
    loading.remove();

    const reply = data.reply || "No response received.";

    history.push({ text: reply, type: "bot" });
    addMessage(reply, "bot");
    saveHistory();

    speak(reply);

  } catch (error) {
    loading.textContent =
      "Connection error. Please check your AI server.";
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
