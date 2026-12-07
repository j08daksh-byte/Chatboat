// ============================================================================
// iTPRENEUR Career & Placement Assistant - Clean Interactive Frontend
// ============================================================================

const SESSION_ID =
  localStorage.getItem("itp_session_id") ||
  "sess_" + Math.random().toString(36).slice(2, 10);
localStorage.setItem("itp_session_id", SESSION_ID);

let cachedLeads = [];

// ----------------------------------------------------------------------------
// 1. UTILITIES (Toast, Safe Escaping, Markdown Formatting)
// ----------------------------------------------------------------------------

function showToast(message, type = "success") {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  const style =
    type === "error"
      ? "bg-rose-50 border-rose-200 text-rose-800"
      : "bg-white border-emerald-200 text-slate-800";
  const dot = type === "error" ? "bg-rose-500" : "bg-emerald-500";

  toast.className = `toast-pop pointer-events-auto px-4 py-2.5 rounded-xl border shadow-lg text-xs font-medium flex items-center gap-2 ${style}`;
  toast.innerHTML = `<span class="w-2 h-2 rounded-full ${dot}"></span><span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    toast.style.transition = "all 0.2s ease";
    setTimeout(() => toast.remove(), 220);
  }, 3000);
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

function renderMarkdown(rawText) {
  const safe = escapeHtml(rawText);
  const lines = safe.split(/\r?\n/);
  let html = "";
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { html += "</ul>"; inUl = false; }
    if (inOl) { html += "</ol>"; inOl = false; }
  };

  const formatInline = (str) =>
    str
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      if (inOl) { html += "</ol>"; inOl = false; }
      if (!inUl) { html += "<ul>"; inUl = true; }
      html += `<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ""))}</li>`;
    } else if (/^\d+\.\s+/.test(trimmed)) {
      if (inUl) { html += "</ul>"; inUl = false; }
      if (!inOl) { html += "<ol>"; inOl = true; }
      html += `<li>${formatInline(trimmed.replace(/^\d+\.\s+/, ""))}</li>`;
    } else if (/^#{1,3}\s+/.test(trimmed)) {
      closeLists();
      html += `<p class="font-semibold text-slate-900 mt-2">${formatInline(trimmed.replace(/^#{1,3}\s+/, ""))}</p>`;
    } else {
      closeLists();
      html += `<p>${formatInline(trimmed)}</p>`;
    }
  }
  closeLists();
  return html;
}

// ----------------------------------------------------------------------------
// 2. NAVIGATION & MODALS
// ----------------------------------------------------------------------------

function switchTab(tab) {
  const isChat = tab === "chat";
  document.getElementById("chatView").classList.toggle("hidden", !isChat);
  document.getElementById("adminView").classList.toggle("hidden", isChat);

  document.getElementById("tabChatBtn").className = isChat
    ? "px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-white text-slate-900 shadow-sm transition"
    : "px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 transition";
  document.getElementById("tabAdminBtn").className = !isChat
    ? "px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-white text-slate-900 shadow-sm transition"
    : "px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 transition";

  if (!isChat) openAdminPortal();
}

function getAdminToken() {
  return sessionStorage.getItem("itp_admin_token") || "";
}

function showAdminGate(errorMsg = "") {
  document.getElementById("adminLoginGate").classList.remove("hidden");
  document.getElementById("adminDashboard").classList.add("hidden");
  const errEl = document.getElementById("adminLoginError");
  if (errorMsg) {
    errEl.textContent = errorMsg;
    errEl.classList.remove("hidden");
  } else {
    errEl.classList.add("hidden");
  }
}

function showAdminDashboard(username = "admin") {
  document.getElementById("adminLoginGate").classList.add("hidden");
  document.getElementById("adminDashboard").classList.remove("hidden");
  document.getElementById("adminUserLabel").textContent = username;
}

async function adminFetch(url, options = {}) {
  const token = getAdminToken();
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    sessionStorage.removeItem("itp_admin_token");
    showAdminGate("Session expired. Please sign in again.");
    throw new Error("Unauthorized");
  }
  return res;
}

async function openAdminPortal() {
  const token = getAdminToken();
  if (!token) {
    showAdminGate();
    return;
  }
  try {
    const res = await adminFetch("/api/admin/verify");
    const info = await res.json();
    showAdminDashboard(info.username);
    loadAdminData();
  } catch (_) {
    showAdminGate();
  }
}

function toggleAdminPass() {
  const inp = document.getElementById("adminPassInput");
  inp.type = inp.type === "password" ? "text" : "password";
}

async function handleAdminLogin(e) {
  e.preventDefault();
  const btn = document.getElementById("adminLoginBtn");
  const errEl = document.getElementById("adminLoginError");
  errEl.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Verifying...";

  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("adminUserInput").value,
        password: document.getElementById("adminPassInput").value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.detail || "Invalid credentials.";
      errEl.classList.remove("hidden");
      return;
    }
    sessionStorage.setItem("itp_admin_token", data.access_token);
    document.getElementById("adminPassInput").value = "";
    showAdminDashboard(data.username);
    showToast("Signed in to Admin Portal");
    loadAdminData();
  } catch (_) {
    errEl.textContent = "Unable to connect to server.";
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign In to Admin Portal";
  }
}

function adminLogout() {
  sessionStorage.removeItem("itp_admin_token");
  showAdminGate();
  showToast("Signed out of Admin Portal");
}

function closeDocPreviewModal() {
  const modal = document.getElementById("docPreviewModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function openCounselingModal() {
  const modal = document.getElementById("counselingModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeCounselingModal() {
  const modal = document.getElementById("counselingModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

// ----------------------------------------------------------------------------
// 3. SMART COMPANION CARD (Smoothly Adapts as You Chat)
// ----------------------------------------------------------------------------

function updateCompanionPanel(data) {
  const card = document.getElementById("companionCard");
  const intent = data.detected_intent || "general";

  card.classList.remove("animate-card-swap");
  void card.offsetWidth;
  card.classList.add("animate-card-swap");

  if (intent === "placement_drive") {
    card.innerHTML = `
      <div class="flex items-center justify-between mb-3">
        <span class="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">Campus Drive Details</span>
        <span class="text-xs text-slate-400">Pune</span>
      </div>
      <h3 class="font-display font-bold text-slate-900 text-base">Hiring &amp; Selection Rounds</h3>
      <div class="grid grid-cols-2 gap-2.5 mt-3">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[11px] text-slate-500">Internship Stipend</div>
          <div class="text-sm font-bold text-slate-900 mt-0.5">₹20k – ₹25k</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[11px] text-slate-500">Full-Time CTC</div>
          <div class="text-sm font-bold text-emerald-700 mt-0.5">₹4.0 – ₹6.0 LPA</div>
        </div>
      </div>
      <div class="mt-4 pt-3.5 border-t border-slate-100 space-y-2">
        <div class="text-[11px] font-semibold text-slate-700">Selection Process</div>
        <div class="text-xs text-slate-600 flex items-center gap-2"><span class="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[10px] flex items-center justify-center">1</span>Aptitude &amp; Screening</div>
        <div class="text-xs text-slate-600 flex items-center gap-2"><span class="w-5 h-5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[10px] flex items-center justify-center">2</span>Machine Round (Build API / Chatbot)</div>
        <div class="text-xs text-slate-600 flex items-center gap-2"><span class="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[10px] flex items-center justify-center">3</span>Technical &amp; HR Interview</div>
      </div>
    `;
  } else if (intent === "counseling_lead") {
    card.innerHTML = `
      <div class="flex items-center justify-between mb-3">
        <span class="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">Career Guidance</span>
        <span class="text-xs text-slate-400">Free Session</span>
      </div>
      <h3 class="font-display font-bold text-slate-900 text-base">Get Personalized Guidance</h3>
      <p class="text-xs text-slate-500 mt-1.5 leading-relaxed">
        Our Pune counseling team will help you choose the right batch, review your resume, and walk you through upcoming MNC drives.
      </p>
      <button onclick="openCounselingModal()"
        class="mt-4 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition shadow-sm">
        Open Quick Booking Form
      </button>
    `;
    const inlineCard = document.getElementById("inlineCallbackCard");
    inlineCard.style.borderColor = "#16a34a";
    setTimeout(() => { inlineCard.style.borderColor = ""; }, 2200);
  } else {
    card.innerHTML = `
      <div class="flex items-center justify-between mb-3">
        <span class="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">Featured Program</span>
        <span class="text-xs text-slate-400">Pune • On-Campus</span>
      </div>
      <h3 class="font-display font-bold text-slate-900 text-base">Python Developer (AI/ML)</h3>
      <p class="text-xs text-slate-500 mt-1 leading-relaxed">
        Internship + Full-Time placement track designed for MNC &amp; service company hiring.
      </p>
      <div class="grid grid-cols-2 gap-2.5 mt-4">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[11px] text-slate-500">Internship Stipend</div>
          <div class="text-sm font-bold text-slate-900 mt-0.5">₹20k – ₹25k<span class="text-[11px] font-normal text-slate-500">/mo</span></div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[11px] text-slate-500">Full-Time CTC</div>
          <div class="text-sm font-bold text-emerald-700 mt-0.5">₹4.0 – ₹6.0<span class="text-[11px] font-normal text-slate-500"> LPA</span></div>
        </div>
      </div>
      <div class="mt-4 pt-3.5 border-t border-slate-100">
        <div class="text-[11px] font-semibold text-slate-700 mb-2">Core Skills Covered</div>
        <div class="flex flex-wrap gap-1.5">
          <button onclick="sendQuick('Tell me about Python, OOPs and DSA training')" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-[11px] font-medium transition">Python &amp; OOPs</button>
          <button onclick="sendQuick('Do you teach FastAPI and Flask?')" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-[11px] font-medium transition">FastAPI / Flask</button>
          <button onclick="sendQuick('What GenAI and Deep Learning topics are covered?')" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-[11px] font-medium transition">GenAI &amp; ML</button>
          <button onclick="sendQuick('Is MySQL, CRUD and Docker included?')" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-[11px] font-medium transition">MySQL &amp; Docker</button>
        </div>
      </div>
    `;
  }

  updateFollowUpChips(intent);
}

function updateFollowUpChips(intent) {
  const bar = document.getElementById("followUpBar");
  const suggestions =
    intent === "placement_drive"
      ? ["What happens in the machine round?", "Which skills are required for Python AI/ML?"]
      : intent === "counseling_lead"
      ? ["What courses does iTPRENEUR offer?", "Tell me about Pune placement drives"]
      : ["Tell me the stipend and CTC package", "How does the selection process work?"];

  bar.innerHTML =
    suggestions
      .map(
        (q) =>
          `<button onclick="sendQuick('${q.replace(/'/g, "\\'")}')" class="shrink-0 text-xs px-3 py-1.5 rounded-full bg-slate-100 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 transition font-medium">${escapeHtml(q)}</button>`
      )
      .join("") +
    `<button onclick="openCounselingModal()" class="shrink-0 text-xs px-3 py-1.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition font-medium">Request a callback</button>`;
}

// ----------------------------------------------------------------------------
// 4. CHAT ENGINE
// ----------------------------------------------------------------------------

function hideWelcomeHero() {
  const hero = document.getElementById("welcomeHero");
  if (hero) hero.classList.add("hidden");
}

function appendMessage(role, text, sources = [], intent = "general") {
  hideWelcomeHero();
  const container = document.getElementById("chatMessages");
  const isUser = role === "user";

  const wrapper = document.createElement("div");
  wrapper.className = `msg-group flex items-start gap-3 animate-rise ${isUser ? "justify-end" : ""}`;

  const avatar = isUser
    ? ""
    : `<div class="w-8 h-8 rounded-full bg-emerald-600 text-white font-display font-bold text-xs flex items-center justify-center shrink-0 mt-0.5 shadow-sm">iT</div>`;

  const actionButton =
    !isUser && intent === "counseling_lead"
      ? `<div class="mt-3"><button onclick="openCounselingModal()" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition shadow-sm">Book Career Counseling →</button></div>`
      : "";

  const sourceBadge =
    !isUser && sources.length
      ? `<div class="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
           <span class="text-[11px] text-slate-400">Source: <span class="text-slate-600 font-medium">${escapeHtml(sources.join(", "))}</span></span>
           <div class="msg-actions flex items-center gap-2 text-[11px] text-slate-400">
             <button onclick="copyText(this)" data-copy="${escapeHtml(text)}" class="hover:text-slate-700">Copy</button>
             <button onclick="speakText(this)" data-speak="${escapeHtml(text)}" class="hover:text-slate-700">Listen</button>
           </div>
         </div>`
      : !isUser
      ? `<div class="msg-actions mt-2 flex items-center gap-3 text-[11px] text-slate-400">
           <button onclick="copyText(this)" data-copy="${escapeHtml(text)}" class="hover:text-slate-700">Copy</button>
           <button onclick="speakText(this)" data-speak="${escapeHtml(text)}" class="hover:text-slate-700">Listen</button>
         </div>`
      : "";

  const bubble = isUser
    ? `<div class="bg-slate-900 text-white rounded-2xl rounded-br-sm px-4 py-3 text-sm max-w-[82%] shadow-sm leading-relaxed whitespace-pre-wrap">${escapeHtml(text)}</div>`
    : `<div class="bg-white border border-slate-200/80 text-slate-700 rounded-2xl rounded-tl-sm px-4 py-3.5 text-sm max-w-[86%] shadow-sm">
         <div class="prose-chat">${renderMarkdown(text)}</div>
         ${actionButton}
         ${sourceBadge}
       </div>`;

  wrapper.innerHTML = isUser ? bubble : avatar + bubble;
  container.appendChild(wrapper);
  container.scrollTop = container.scrollHeight;
}

function appendTypingIndicator() {
  hideWelcomeHero();
  const container = document.getElementById("chatMessages");
  const div = document.createElement("div");
  div.id = "typingIndicator";
  div.className = "flex items-start gap-3 animate-rise";
  div.innerHTML = `
    <div class="w-8 h-8 rounded-full bg-emerald-600 text-white font-display font-bold text-xs flex items-center justify-center shrink-0">iT</div>
    <div class="bg-white border border-slate-200/80 rounded-2xl rounded-tl-sm px-4 py-3.5 shadow-sm flex items-center gap-1.5">
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
    </div>
  `;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function removeTypingIndicator() {
  const el = document.getElementById("typingIndicator");
  if (el) el.remove();
}

function copyText(btn) {
  navigator.clipboard.writeText(btn.getAttribute("data-copy") || "");
  showToast("Copied to clipboard");
}

function speakText(btn) {
  if (!("speechSynthesis" in window)) {
    showToast("Voice readout unavailable in this browser", "error");
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(btn.getAttribute("data-speak") || "");
  window.speechSynthesis.speak(utter);
}

function sendQuick(text) {
  document.getElementById("chatInput").value = text;
  handleChatSubmit(new Event("submit"));
}

async function handleChatSubmit(e) {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const btn = document.getElementById("sendBtn");
  const msg = input.value.trim();
  if (!msg) return;

  appendMessage("user", msg);
  input.value = "";
  btn.disabled = true;
  appendTypingIndicator();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: SESSION_ID, message: msg }),
    });
    const data = await res.json();
    removeTypingIndicator();

    if (res.ok) {
      appendMessage("assistant", data.reply, data.sources || [], data.detected_intent);
      updateCompanionPanel(data);
    } else {
      appendMessage("assistant", "Sorry, I hit an error: " + (data.detail || "Unable to respond."));
    }
  } catch (_) {
    removeTypingIndicator();
    appendMessage("assistant", "Network error. Please make sure the server is running.");
  } finally {
    btn.disabled = false;
  }
}

async function clearChat() {
  await fetch(`/api/chats/${SESSION_ID}`, { method: "DELETE" });
  const container = document.getElementById("chatMessages");
  const hero = document.getElementById("welcomeHero");
  container.innerHTML = "";
  if (hero) {
    hero.classList.remove("hidden");
    container.appendChild(hero);
  }
  showToast("Started a fresh conversation");
}

async function loadChatHistory() {
  const res = await fetch(`/api/chats/${SESSION_ID}`);
  if (!res.ok) return;
  const rows = await res.json();
  if (rows.length > 0) {
    rows.forEach((r) => {
      const srcs = r.sources_used
        ? r.sources_used.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
      appendMessage(r.role, r.message, srcs);
    });
  }
}

// ----------------------------------------------------------------------------
// 5. LEADS & ADMIN PORTAL (SQL CRUD + FILE HANDLING RAG TRAINER)
// ----------------------------------------------------------------------------

async function handleLeadSubmit(e, source = "inline") {
  e.preventDefault();
  const isModal = source === "modal";
  const payload = {
    name: document.getElementById(isModal ? "modalName" : "leadName").value,
    phone: document.getElementById(isModal ? "modalPhone" : "leadPhone").value,
    email: isModal ? document.getElementById("modalEmail").value : "",
    interested_track: document.getElementById(isModal ? "modalTrack" : "leadTrack").value,
  };

  const res = await fetch("/api/leads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    showToast("Thank you! Our Pune counselor will call you soon.");
    e.target.reset();
    if (isModal) closeCounselingModal();
  } else {
    showToast("Please check your name and phone number.", "error");
  }
}

function updateFileLabel(input) {
  const lbl = document.getElementById("dropZoneLabel");
  lbl.textContent = input.files.length
    ? `Ready to upload: ${input.files[0].name}`
    : "Click or drag & drop a file here";
}

function initDragAndDrop() {
  const zone = document.getElementById("dropZone");
  const input = document.getElementById("ragFileInput");
  if (!zone || !input) return;

  ["dragenter", "dragover"].forEach((evt) => {
    zone.addEventListener(evt, (e) => {
      e.preventDefault();
      zone.classList.add("drag-over");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    zone.addEventListener(evt, (e) => {
      e.preventDefault();
      zone.classList.remove("drag-over");
    });
  });
  zone.addEventListener("drop", (e) => {
    if (e.dataTransfer.files.length) {
      input.files = e.dataTransfer.files;
      updateFileLabel(input);
    }
  });
}

async function handleFileUpload(e) {
  e.preventDefault();
  const fileInput = document.getElementById("ragFileInput");
  if (!fileInput.files.length) return;
  const formData = new FormData();
  formData.append("file", fileInput.files[0]);

  try {
    const res = await adminFetch("/api/admin/knowledge/upload", { method: "POST", body: formData });
    const data = await res.json();
    if (res.ok) {
      showToast(`Trained on "${data.filename}" (${data.chunk_count} sections added)`);
      fileInput.value = "";
      updateFileLabel(fileInput);
      loadAdminData();
    } else {
      showToast(data.detail || "Upload failed", "error");
    }
  } catch (_) {}
}

async function handleTextTrain(e) {
  e.preventDefault();
  try {
    const res = await adminFetch("/api/admin/knowledge/text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: document.getElementById("manualTitle").value,
        content: document.getElementById("manualContent").value,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(`Saved "${data.filename}" to company knowledge base`);
      e.target.reset();
      loadAdminData();
    } else {
      showToast(data.detail || "Failed to save knowledge", "error");
    }
  } catch (_) {}
}

function renderLeadsTable(leads) {
  const tbody = document.getElementById("leadsTableBody");
  tbody.innerHTML = leads.length
    ? leads
        .map(
          (l) => `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="px-3 py-3 font-medium text-slate-900">${escapeHtml(l.name)}</td>
        <td class="px-3 py-3 text-slate-600">${escapeHtml(l.phone)}</td>
        <td class="px-3 py-3 text-slate-600">${escapeHtml(l.interested_track)}</td>
        <td class="px-3 py-3">
          <select onchange="updateLeadStatus(${l.id}, this.value)"
            class="text-xs border border-slate-200 rounded-lg px-2.5 py-1 bg-white text-slate-800 focus:outline-none focus:border-emerald-500">
            ${["New", "Contacted", "Shortlisted", "Enrolled"]
              .map((st) => `<option ${l.status === st ? "selected" : ""}>${st}</option>`)
              .join("")}
          </select>
        </td>
        <td class="px-3 py-3 text-right">
          <button onclick="deleteLead(${l.id})" class="text-xs font-medium text-rose-600 hover:text-rose-700">Delete</button>
        </td>
      </tr>`
        )
        .join("")
    : `<tr><td colspan="5" class="px-3 py-6 text-center text-slate-400">No student inquiries yet.</td></tr>`;
}

function filterLeads() {
  const q = (document.getElementById("leadSearchInput").value || "").toLowerCase();
  const filtered = cachedLeads.filter(
    (l) =>
      l.name.toLowerCase().includes(q) ||
      l.phone.toLowerCase().includes(q) ||
      l.interested_track.toLowerCase().includes(q)
  );
  renderLeadsTable(filtered);
}

async function loadAdminData() {
  try {
    const [statsRes, docsRes, leadsRes, chatsRes] = await Promise.all([
      adminFetch("/api/admin/stats"),
      adminFetch("/api/admin/knowledge"),
      adminFetch("/api/leads"),
      adminFetch("/api/admin/chats"),
    ]);

    const stats = await statsRes.json();
    document.getElementById("statDocs").textContent = stats.total_documents;
    document.getElementById("statChunks").textContent = stats.total_chunks;
    document.getElementById("statLeads").textContent = stats.total_leads;
    document.getElementById("statMessages").textContent = stats.total_messages;
    if (stats.database_engine) {
      document.getElementById("dbEngineBadge").textContent = `DB: ${stats.database_engine}`;
    }

    const docs = await docsRes.json();
    document.getElementById("docsTableBody").innerHTML = docs
      .map(
        (d) => `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="px-3 py-3 font-medium text-slate-900">${escapeHtml(d.filename)}</td>
        <td class="px-3 py-3 uppercase text-[11px] text-slate-500">${escapeHtml(d.file_type)}</td>
        <td class="px-3 py-3 text-emerald-700 font-semibold">${d.chunk_count}</td>
        <td class="px-3 py-3 text-slate-500 max-w-sm truncate">${escapeHtml(d.content_preview)}</td>
        <td class="px-3 py-3 text-right space-x-3">
          <button onclick="viewDoc(${d.id})" class="text-xs font-medium text-slate-700 hover:text-emerald-700">View</button>
          <button onclick="deleteDoc(${d.id})" class="text-xs font-medium text-rose-600 hover:text-rose-700">Remove</button>
        </td>
      </tr>`
      )
      .join("");

    cachedLeads = await leadsRes.json();
    filterLeads();

    const chats = await chatsRes.json();
    document.getElementById("adminChatsList").innerHTML = chats.length
      ? chats
          .map(
            (c) => `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="flex items-center justify-between mb-1">
            <span class="font-semibold text-[11px] uppercase ${
              c.role === "user" ? "text-slate-700" : "text-emerald-700"
            }">${escapeHtml(c.role === "user" ? "Visitor" : "Assistant")}</span>
            <span class="text-[11px] text-slate-400">${escapeHtml(c.session_id)}</span>
          </div>
          <p class="text-slate-600 leading-relaxed">${escapeHtml(c.message)}</p>
        </div>`
          )
          .join("")
      : `<p class="text-slate-400">No conversations recorded yet.</p>`;
  } catch (_) {}
}

async function viewDoc(id) {
  try {
    const res = await adminFetch(`/api/admin/knowledge/${id}`);
    if (!res.ok) return;
    const doc = await res.json();
    document.getElementById("docPreviewTitle").textContent = doc.filename;
    document.getElementById("docPreviewContent").textContent = doc.content;
    const modal = document.getElementById("docPreviewModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  } catch (_) {}
}

async function deleteDoc(id) {
  try {
    await adminFetch(`/api/admin/knowledge/${id}`, { method: "DELETE" });
    showToast("Removed from company knowledge base");
    loadAdminData();
  } catch (_) {}
}

async function updateLeadStatus(id, status) {
  try {
    await adminFetch(`/api/leads/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    showToast(`Status updated to ${status}`);
  } catch (_) {}
}

async function deleteLead(id) {
  try {
    await adminFetch(`/api/leads/${id}`, { method: "DELETE" });
    showToast("Inquiry deleted");
    loadAdminData();
  } catch (_) {}
}

window.addEventListener("DOMContentLoaded", () => {
  initDragAndDrop();
  loadChatHistory();
});
