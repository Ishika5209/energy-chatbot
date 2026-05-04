// FILE: public/app.js — WATT Premium Frontend
const SESSION_ID = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36);

const state = { snapshot: null, localMessages: 0 };

const el = {};
const IDS = [
  "pageTitle","heroEyebrow","lastUpdated","todayTemp","statusBanner",
  "refreshButton","locationText","weeklyKwh","weeklyCost","monthlyCost",
  "tariffText","weatherList","deviceGrid","insightsPanel","insightsList",
  "alertsList","savingsBadge","chatMessages","chatForm","chatInput",
  "chatSendButton","memoryPill","modelLabel","clearChatButton",
  "loadingOverlay","loadingStatus","suggestionsRow"
];
IDS.forEach(id => { el[id] = document.getElementById(id); });

// ─── Utilities ───
const money = v => `${state.snapshot?.tariff?.symbol || "₹"}${Number(v || 0).toFixed(2)}`;
const getLevel = kwh => kwh > 50 ? "high" : kwh >= 20 ? "medium" : "low";

function fmtDate(d) {
  return new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function timeAgo(iso) {
  if (!iso) return "never";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? "just now" : m === 1 ? "1m ago" : `${m}m ago`;
}

function setStatus(msg, isError = false) {
  el.statusBanner.innerHTML = `<span class="status-dot"></span><span>${msg}</span>`;
  el.statusBanner.classList.toggle("error", isError);
}

// Markdown renderer
function md(text) {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/^[-•●]\s?/gm, "• ")
    .replace(/\n/g, "<br>");
}

// Animate number
function animateNum(element, target, prefix = "", suffix = "", ms = 700) {
  const from = parseFloat(element.textContent.replace(/[^0-9.\-]/g, "")) || 0;
  if (Math.abs(from - target) < 0.01) { element.textContent = `${prefix}${target}${suffix}`; return; }
  const t0 = performance.now();
  const decimals = target % 1 ? 2 : 0;
  (function tick(now) {
    const p = Math.min((now - t0) / ms, 1);
    const e = 1 - Math.pow(1 - p, 4); // quartic ease-out
    element.textContent = `${prefix}${(from + (target - from) * e).toFixed(decimals)}${suffix}`;
    if (p < 1) requestAnimationFrame(tick);
  })(performance.now());
}

// ─── Dashboard ───
function renderDashboard(snap) {
  const days = snap?.weather?.days || [];
  const today = snap.totals?.todayWeather || days[days.length - 1];
  const place = `${snap.location.city}, ${snap.location.countryName}`;
  const sym = snap.tariff?.symbol || "₹";
  state.snapshot = snap;

  el.pageTitle.textContent = place;
  el.heroEyebrow.textContent = `Live Energy Monitor · ${snap.location.source}`;
  el.locationText.textContent = place;
  el.todayTemp.textContent = today ? `${today.maxTempC}°C` : "--";
  el.lastUpdated.textContent = `Updated ${timeAgo(snap.generatedAt)}`;
  el.tariffText.textContent = `${sym}${snap.tariff.tariffPerKwh}/kWh · ${snap.tariff.currency}`;

  animateNum(el.weeklyKwh, snap.totals.weeklyKwh, "", " kWh");
  animateNum(el.weeklyCost, snap.totals.weeklyCost, sym);
  animateNum(el.monthlyCost, snap.totals.monthlyCost, sym);

  // Weather
  el.weatherList.innerHTML = days.map(d => `
    <article class="weather-day">
      <span>${fmtDate(d.date)}</span>
      <strong>${d.maxTempC}°C</strong>
      <span>${d.dayType}</span>
    </article>`).join("");

  // Devices ranked
  const ranked = [...snap.devices].sort((a, b) => b.weeklyKwh - a.weeklyKwh);
  el.deviceGrid.innerHTML = ranked.map((d, i) => {
    const t = d.today || {};
    return `
    <article class="device-card ${getLevel(d.weeklyKwh)}" style="animation-delay:${i * 0.06}s">
      <div class="device-rank">#${i + 1} · ${d.category}</div>
      <div class="device-top">
        <div>
          <h3>${d.name}</h3>
          <p>${d.effectiveWatts || d.watts}W · ${d.location}</p>
        </div>
        <span class="device-icon">${d.icon || "⚡"}</span>
      </div>
      <div class="device-metrics">
        <div class="metric"><span>Today</span><strong>${t.kwh || 0} kWh</strong></div>
        <div class="metric"><span>Hours</span><strong>${t.hours || 0}h</strong></div>
        <div class="metric"><span>Weekly</span><strong>${d.weeklyKwh} kWh</strong></div>
        <div class="metric"><span>Cost/wk</span><strong>${money(d.weeklyCost)}</strong></div>
      </div>
    </article>`;
  }).join("");

  // Insights
  if (snap.savings?.length) {
    el.insightsPanel.style.display = "";
    el.savingsBadge.textContent = `Save ~${sym}${snap.totals.totalSavingPotential}/mo`;
    el.insightsList.innerHTML = snap.savings.map(s => `
      <div class="insight-card">
        <span class="insight-icon">${s.icon}</span>
        <div class="insight-name">${s.name}</div>
        <div class="insight-cost">Spending ${sym}${s.monthlyCost}/mo</div>
        <div class="insight-saving">→ Save ~${sym}${s.potentialSaving}/mo</div>
        <div class="insight-tip">💡 ${s.tip}</div>
      </div>`).join("");
  }

  // Alerts
  el.alertsList.innerHTML = (snap.alerts || []).map(a =>
    `<div class="alert-item">⚠️ ${a.message}</div>`
  ).join("");

  const notes = snap.sourceNotes?.length ? ` · ${snap.sourceNotes.join(" · ")}` : "";
  setStatus(`Live data ready${notes}`);
}

// ─── Data Loading ───
async function loadEnergy(refresh = false) {
  el.refreshButton.disabled = true;
  setStatus(refresh ? "Refreshing..." : "Loading data...");
  if (el.loadingStatus) el.loadingStatus.textContent = refresh ? "Refreshing..." : "Calculating energy...";

  try {
    const r = await fetch(refresh ? "/api/refresh" : "/api/energy", {
      method: refresh ? "POST" : "GET",
      headers: { "Content-Type": "application/json" }
    });
    const data = await r.json();
    if (!r.ok || !data.success) throw new Error(data.error || "Failed");
    renderDashboard(data.data);
  } catch (e) {
    setStatus("Could not load data. Try Refresh.", true);
  } finally {
    el.refreshButton.disabled = false;
    if (el.loadingOverlay && !el.loadingOverlay.classList.contains("hidden")) {
      el.loadingOverlay.classList.add("hidden");
    }
  }
}

// ─── Chat ───
function addMsg(role, content, opts = {}) {
  const div = document.createElement("div");
  div.className = `message ${role}${opts.error ? " error" : ""}`;
  if (opts.typing) {
    div.innerHTML = '<span class="typing"><span></span><span></span><span></span></span>';
  } else if (role === "assistant") {
    div.innerHTML = md(content);
  } else {
    div.textContent = content;
  }
  el.chatMessages.appendChild(div);
  el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  return div;
}

function updateMem(n) {
  const s = Math.max(0, Math.min(20, Number(n || 0)));
  state.localMessages = s;
  el.memoryPill.textContent = `${s} / 20`;
}

async function sendChat(message) {
  addMsg("user", message);
  updateMem(state.localMessages + 1);
  const typing = addMsg("assistant", "", { typing: true });
  el.chatInput.disabled = true;
  el.chatSendButton.disabled = true;

  try {
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-session-id": SESSION_ID },
      body: JSON.stringify({ message })
    });
    const data = await r.json();
    if (!r.ok || !data.success) throw new Error(data.error || "Failed");

    typing.remove();
    addMsg("assistant", data.reply);
    if (data.model) el.modelLabel.textContent = data.model;
    updateMem(data.memoryCount || data.messageCount);
  } catch (e) {
    typing.remove();
    addMsg("assistant", e.message.includes("Rate limit")
      ? "⏳ Rate limited. Wait 30s."
      : "Couldn't process that. Try again.", { error: true });
    updateMem(state.localMessages + 1);
  } finally {
    el.chatInput.disabled = false;
    el.chatSendButton.disabled = false;
    el.chatInput.focus();
  }
}

async function clearChat() {
  try { await fetch("/api/chat/history", { method: "DELETE", headers: { "x-session-id": SESSION_ID } }); } catch (_) {}
  el.chatMessages.innerHTML = "";
  updateMem(0);
  addMsg("assistant", "Chat cleared. Ask me about today, yesterday, weekly trends, or how to save! 💡");
}

// ─── Events ───
el.refreshButton.addEventListener("click", () => loadEnergy(true));
el.clearChatButton.addEventListener("click", clearChat);
el.chatForm.addEventListener("submit", e => {
  e.preventDefault();
  const msg = el.chatInput.value.trim();
  if (!msg) return;
  el.chatInput.value = "";
  sendChat(msg);
});

// Suggestion pills
el.suggestionsRow.addEventListener("click", e => {
  const pill = e.target.closest(".suggestion-pill");
  if (pill?.dataset.message) sendChat(pill.dataset.message);
});

// Button ripple position tracking
document.addEventListener("pointerdown", e => {
  const btn = e.target.closest("button");
  if (btn) {
    const rect = btn.getBoundingClientRect();
    btn.style.setProperty("--x", `${((e.clientX - rect.left) / rect.width * 100)}%`);
    btn.style.setProperty("--y", `${((e.clientY - rect.top) / rect.height * 100)}%`);
  }
});

// ─── Init ───
addMsg("assistant", "👋 Hi! I'm **WATT**, your AI energy advisor.\n\nI have **7 days of data** — ask me about today, yesterday, weekly trends, device comparisons, or how to save money!");
updateMem(0);
loadEnergy();

setInterval(() => {
  if (state.snapshot?.generatedAt) {
    el.lastUpdated.textContent = `Updated ${timeAgo(state.snapshot.generatedAt)}`;
  }
}, 60000);
