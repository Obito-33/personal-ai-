(() => {
  const config = window.JESUSTYSON_CODING_CONFIG || {};
  const task = document.getElementById("task"), count = document.getElementById("task-count");
  const start = document.getElementById("start-task"), connect = document.getElementById("connect-github");
  const status = document.getElementById("status");
  const configured = typeof config.apiBaseUrl === "string" && config.apiBaseUrl.trim().length > 0;
  task.addEventListener("input", () => {
    count.textContent = task.value.length.toLocaleString() + " / 5000";
    start.disabled = !configured || !task.value.trim() || task.value.length > 5000;
  });
  status.textContent = configured ? "Backend URL configured. Authentication and task endpoints must also be deployed before enabling agent actions." : "Setup mode: add the secured backend URL after deploying the Worker. No repository changes can run yet.";
  connect.disabled = !configured;
  connect.addEventListener("click", () => { if (configured) status.textContent = "GitHub sign-in is not enabled until the server-side OAuth flow is deployed."; });
  start.addEventListener("click", () => { if (configured && task.value.trim()) status.textContent = "The task API is not implemented yet. This page is the frontend foundation only."; });
})();