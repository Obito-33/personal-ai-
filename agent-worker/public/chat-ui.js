(() => {
 const $=id=>document.getElementById(id), messages=$("messages"), input=$("chatInput"), form=$("chatForm"), welcome=$("welcome");
 const api=(window.JESUSTYSON_CODING_CONFIG||{}).apiBaseUrl||"";
 let chats=[], active=[];
 const addMessage=(role,text)=>{const row=document.createElement("div");row.className="message "+role; if(role==="assistant"){const av=document.createElement("div");av.className="message-avatar";av.textContent="J";row.append(av)}const bubble=document.createElement("div");bubble.className="bubble";bubble.textContent=text;row.append(bubble);messages.append(row);messages.scrollTop=messages.scrollHeight;welcome.hidden=true;return bubble};
 const renderHistory=()=>{const host=$("chatHistory");host.replaceChildren();if(!chats.length){host.innerHTML='<p class="side-muted">Your recent conversations will appear here.</p>';return}chats.slice().reverse().forEach((c,i)=>{const b=document.createElement("button");b.className="side-link";b.textContent=c.title;b.onclick=()=>{active=c.messages.slice();messages.replaceChildren();active.forEach(m=>addMessage(m.role,m.text));};host.append(b)})};
 const save=()=>{if(!active.length)return;chats=chats.filter(c=>c.id!==window.currentChatId);chats.push({id:window.currentChatId||String(Date.now()),title:active[0].text.slice(0,42),messages:active});try{localStorage.setItem("jtai-chats",JSON.stringify(chats.slice(-30)))}catch{}renderHistory()};
 try{chats=JSON.parse(localStorage.getItem("jtai-chats")||"[]")}catch{chats=[]}renderHistory();
 $("newChat").onclick=()=>{active=[];window.currentChatId=String(Date.now());messages.replaceChildren();welcome.hidden=false;input.focus();$("sidebar").classList.remove("open")};
 $("openSidebar").onclick=()=>$("sidebar").classList.add("open");$("closeSidebar").onclick=()=>$("sidebar").classList.remove("open");
 $("showUsage").onclick=()=>$("usageModal").hidden=false;$("showSettings").onclick=()=>$("settingsModal").hidden=false;
 document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$($(b.dataset.close)).hidden=true);
 $("modelSelect").onclick=()=>$("modelMenu").hidden=!$("modelMenu").hidden;
 $("searchChats").onclick=()=>{const q=prompt("Search your saved chats");if(!q)return;const found=chats.filter(c=>c.title.toLowerCase().includes(q.toLowerCase()));alert(found.length?found.map(c=>c.title).join("\n"):"No matching chats.")};
 const openGithub=()=>{if(api)location.href=api.replace(/\/$/,"")+"/auth/github";else alert("Backend URL is not configured.")};
 $("topGithub").onclick=openGithub;$("connectGithubInline").onclick=openGithub;$("githubLogin").onclick=openGithub;
 $("googleLogin").onclick=()=>alert("Google sign-in UI is ready, but Google OAuth is not configured in the backend yet. It requires a Google OAuth Client ID and Client Secret. GitHub connection remains available.");
 $("accountMenu").onclick=()=>$("settingsModal").hidden=false;
 $("hideLegacy").onclick=()=>$("legacyWorkspace").hidden=true;
 $("connect-github").addEventListener("click",openGithub);
 document.querySelectorAll("[data-prompt]").forEach(b=>b.onclick=()=>{input.value=b.dataset.prompt;input.focus()});
 const send=async(text)=>{const clean=text.trim();if(!clean)return;active.push({role:"user",text:clean});addMessage("user",clean);input.value="";input.style.height="auto";save();
  const repo=$("chatRepo").value.trim();if(!repo){addMessage("assistant","To work on code, first paste your GitHub repository URL in the repository field above, then send your instruction again. You can also connect GitHub to browse installed repositories.");return}
  $("legacyWorkspace").hidden=false;$("repository-url").value=repo;$("task").value=clean;$("task").dispatchEvent(new Event("input",{bubbles:true}));
  if($("start-task").disabled){addMessage("assistant","Please connect your GitHub account first. Use the Connect GitHub button, authorize the account, then send your coding instruction again.");return}
  addMessage("assistant","I’m sending this to the coding task engine. It will create a plan first; review the proposed changes before approving any commit.");
  $("start-task").click();
  const observer=new MutationObserver(()=>{const status=$("task-result-status").textContent;const err=$("task-result-error").textContent;const plan=$("task-plan").textContent;if(status||err||plan){const snapshot=[status,err,plan].filter(Boolean).join("\n\n");if(snapshot&&!window.lastTaskSnapshot){window.lastTaskSnapshot=snapshot;const bubble=addMessage("assistant",snapshot);active.push({role:"assistant",text:snapshot});save();}observer.disconnect();}});
  observer.observe($("task-result"),{subtree:true,childList:true,characterData:true,attributes:true});
 };
 form.addEventListener("submit",e=>{e.preventDefault();send(input.value)});
 input.addEventListener("input",()=>{input.style.height="auto";input.style.height=Math.min(input.scrollHeight,180)+"px"});
 input.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();form.requestSubmit()}});
 $("profileState").textContent="Connect GitHub to code";
})();
