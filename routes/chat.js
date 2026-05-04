// FILE: routes/chat.js
const express = require("express");
const router  = express.Router();
const Groq    = require("groq-sdk");
const { getEnergySnapshot } = require("./energy");

const client = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

// Per-session chat histories
const sessions = new Map();
const MAX_MESSAGES = 20;
const SESSION_TTL_MS = 30 * 60 * 1000;

function getSessionHistory(sessionId) {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, { messages: [], lastAccess: Date.now() });
  }
  const session = sessions.get(sessionId);
  session.lastAccess = Date.now();
  return session;
}

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.lastAccess > SESSION_TTL_MS) sessions.delete(id);
  }
}, 10 * 60 * 1000);

// ─── Build the FULL daily history table for each device ───
function buildDailyTable(devices) {
  if (!devices?.length || !devices[0]?.days?.length) return "  No daily data available.";

  const dates = devices[0].days.map(d => d.date);
  let table = "  DATE        | DAY     | TEMP  |";
  devices.forEach(d => { table += ` ${d.shortName.padEnd(8)}|`; });
  table += " TOTAL kWh\n";
  table += "  " + "-".repeat(table.length - 2) + "\n";

  dates.forEach((date, i) => {
    const dayInfo = devices[0].days[i];
    let row = `  ${date} | ${(dayInfo.dayType || "").padEnd(7)} | ${String(dayInfo.maxTempC).padEnd(5)}|`;
    let dailyTotal = 0;
    devices.forEach(d => {
      const dayData = d.days[i];
      const kwh = dayData?.kwh || 0;
      dailyTotal += kwh;
      row += ` ${String(kwh).padEnd(8)}|`;
    });
    row += ` ${dailyTotal.toFixed(3)}`;
    table += row + "\n";
  });

  return table;
}

// ─── Build day-over-day comparison ───
function buildComparison(devices) {
  if (!devices?.length || !devices[0]?.days?.length || devices[0].days.length < 2) {
    return "  Not enough data for comparison.";
  }

  const days = devices[0].days;
  const lastIdx = days.length - 1;
  const prevIdx = lastIdx - 1;
  const lastDate = days[lastIdx].date;
  const prevDate = days[prevIdx].date;

  let rows = `  Comparing ${prevDate} vs ${lastDate}:\n`;
  let totalPrev = 0, totalLast = 0;

  devices.forEach(d => {
    const prev = d.days[prevIdx];
    const last = d.days[lastIdx];
    const diff = last.kwh - prev.kwh;
    const pct = prev.kwh > 0 ? ((diff / prev.kwh) * 100).toFixed(0) : "N/A";
    const arrow = diff > 0 ? "↑" : diff < 0 ? "↓" : "→";
    totalPrev += prev.kwh;
    totalLast += last.kwh;
    rows += `  ${d.icon} ${d.name}: ${prev.kwh} → ${last.kwh} kWh (${arrow}${Math.abs(diff).toFixed(3)} kWh, ${pct}%)\n`;
  });

  const totalDiff = totalLast - totalPrev;
  const totalArrow = totalDiff > 0 ? "↑" : totalDiff < 0 ? "↓" : "→";
  rows += `  ──────────\n  TOTAL: ${totalPrev.toFixed(3)} → ${totalLast.toFixed(3)} kWh (${totalArrow}${Math.abs(totalDiff).toFixed(3)} kWh)\n`;

  return rows;
}

function buildSystemPrompt() {
  const snap = getEnergySnapshot();

  if (!snap || !snap.location) {
    return `You are WATT, an AI energy consumption advisor. Data is still loading.
Tell the user: "I'm still loading your energy data. Please wait a moment and try again."
Do NOT invent any numbers.`;
  }

  const loc    = snap.location;
  const ti     = snap.tariff || {};
  const totals = snap.totals || {};
  const sym    = ti.symbol   || "₹";
  const rate   = ti.tariffPerKwh || 0;
  const devices   = snap.devices || [];
  const rankings  = snap.rankings || [];
  const savings   = snap.savings || [];
  const alerts    = snap.alerts || [];

  // Per-device weekly summary
  const deviceSummary = devices.map(d =>
    `  ${d.icon} ${d.name} (${d.effectiveWatts || d.watts}W): ` +
    `${d.weeklyKwh} kWh/wk · ${sym}${d.weeklyCost}/wk · ${sym}${d.monthlyCost}/mo · ` +
    `Avg ${d.averageHoursPerDay}h/day`
  ).join("\n");

  // Full daily history table
  const dailyTable = buildDailyTable(devices);

  // Day-over-day comparison
  const comparison = buildComparison(devices);

  // Rankings
  const rankRows = rankings.map(r =>
    `  #${r.rank} ${r.icon} ${r.name} — ${r.weeklyKwh} kWh (${r.percentOfTotal}%)`
  ).join("\n");

  // Savings
  const savingRows = savings.map(s =>
    `  ${s.icon} ${s.name}: ${sym}${s.monthlyCost}/mo → Save ~${sym}${s.potentialSaving}/mo | Tip: ${s.tip}`
  ).join("\n");

  // Date range info
  const dateRange = devices[0]?.days?.length
    ? `${devices[0].days[0].date} to ${devices[0].days[devices[0].days.length - 1].date}`
    : "unknown";

  // Yesterday data
  const yesterdayIdx = devices[0]?.days?.length >= 2 ? devices[0].days.length - 2 : -1;
  let yesterdaySummary = "  No yesterday data available.";
  if (yesterdayIdx >= 0) {
    const yDate = devices[0].days[yesterdayIdx].date;
    const yTemp = devices[0].days[yesterdayIdx].maxTempC;
    let yTotal = 0;
    const yDevices = devices.map(d => {
      const yd = d.days[yesterdayIdx];
      yTotal += yd.kwh;
      return `${d.icon} ${d.shortName}: ${yd.kwh} kWh (${yd.hours}h)`;
    }).join(" · ");
    yesterdaySummary = `  Date: ${yDate} · Temp: ${yTemp}°C · Total: ${yTotal.toFixed(3)} kWh\n  ${yDevices}`;
  }

  // Most recent day (labeled "today" contextually — it's the last available data point)
  const latestDay = devices[0]?.days?.[devices[0].days.length - 1];
  let todaySummary = "  No today data.";
  if (latestDay) {
    let tTotal = 0;
    const tDevices = devices.map(d => {
      const td = d.today || d.days[d.days.length - 1];
      tTotal += td.kwh;
      return `${d.icon} ${d.shortName}: ${td.kwh} kWh (${td.hours}h)`;
    }).join(" · ");
    todaySummary = `  Date: ${latestDay.date} · Temp: ${latestDay.maxTempC}°C · Total: ${tTotal.toFixed(3)} kWh\n  ${tDevices}`;
  }

  return `You are WATT — a precise, data-driven AI energy advisor for a residential household.
You have COMPLETE access to 7 days of REAL calculated energy data. Use it to answer ANY time-based question.

═══════════════════════════════════
📍 LOCATION & TARIFF
═══════════════════════════════════
  City: ${loc.city}, ${loc.region ? loc.region + ", " : ""}${loc.countryName}
  Rate: ${sym}${rate}/kWh (${ti.currency || "INR"})
  Data range: ${dateRange}

═══════════════════════════════════
📊 DEVICE SUMMARY (WEEKLY)
═══════════════════════════════════
${deviceSummary}

═══════════════════════════════════
📅 TODAY (Most Recent Data)
═══════════════════════════════════
${todaySummary}

═══════════════════════════════════
📅 YESTERDAY
═══════════════════════════════════
${yesterdaySummary}

═══════════════════════════════════
📊 FULL 7-DAY HISTORY (kWh per device per day)
═══════════════════════════════════
${dailyTable}

═══════════════════════════════════
🔄 DAY-OVER-DAY COMPARISON (Yesterday vs Today)
═══════════════════════════════════
${comparison}

═══════════════════════════════════
📈 WEEKLY TOTALS
═══════════════════════════════════
  Weekly:   ${totals.weeklyKwh || 0} kWh → ${sym}${totals.weeklyCost || 0}
  Monthly:  ${totals.monthlyKwh || 0} kWh → ${sym}${totals.monthlyCost || 0}
  Daily avg: ${totals.averageDailyKwh || 0} kWh
  Temp avg:  ${totals.temperatureAverageC || 0}°C
  Hottest:   ${totals.hottestDay?.date || "?"} at ${totals.hottestDay?.maxTempC || "?"}°C

═══════════════════════════════════
🏆 RANKING
═══════════════════════════════════
${rankRows}

═══════════════════════════════════
💰 SAVINGS
═══════════════════════════════════
${savingRows}
  Total saving potential: ~${sym}${totals.totalSavingPotential || 0}/month

═══════════════════════════════════
🚨 ALERTS
═══════════════════════════════════
${alerts.length ? alerts.map(a => `  ⚠️ ${a.message}`).join("\n") : "  All normal."}

═══════════════════════════════════
📏 RESPONSE RULES (CRITICAL)
═══════════════════════════════════
1. You have FULL 7-day data above. Use it for ANY time-based question:
   - "yesterday" → use the YESTERDAY section
   - "last week" / "this week" → use the FULL 7-DAY HISTORY table
   - "today vs yesterday" → use the DAY-OVER-DAY COMPARISON section
   - specific date → look it up in the history table
   - "which day used most" → scan the history table
2. NEVER say "I don't have historical data" — you DO have 7 days.
3. ONLY use numbers from the data above. Never calculate or invent.
4. Format costs as ${sym}X.XX always.
5. Keep answers concise: 2-5 lines default, bullets for breakdowns.
6. When explaining, show formula: "watts × hours ÷ 1000 × rate = cost"
7. For topics outside your data (solar, EVs, gas, water): say "I only track the 6 electrical devices listed above."
8. Use RANKING for "which uses most" questions.
9. Use SAVINGS when asked about reducing costs.
10. Mention ALERTS proactively when relevant.
11. Always specify the time period when stating numbers.
12. Use conversation history for follow-up context.
13. Be conversational, precise, and helpful — like a smart friend who knows your electricity data.`;
}

// Quick suggestions — now includes history-aware options
const QUICK_SUGGESTIONS = [
  { label: "⚡ Top consumer", message: "Which device consumes the most energy?" },
  { label: "📅 Yesterday", message: "What was my energy usage yesterday?" },
  { label: "📊 Weekly summary", message: "Give me a summary of this week's energy usage" },
  { label: "🔄 Today vs Yesterday", message: "Compare today's usage with yesterday" },
  { label: "💰 Save money", message: "How can I reduce my electricity bill?" },
  { label: "🌡️ Heat impact", message: "How is the temperature affecting my energy consumption?" }
];

router.get("/suggestions", (req, res) => {
  res.json({ success: true, suggestions: QUICK_SUGGESTIONS });
});

router.post("/", async (req, res) => {
  const { message } = req.body;
  const sessionId = req.headers["x-session-id"] || "default";

  if (!message || !message.trim()) {
    return res.status(400).json({ success: false, error: "Message is required" });
  }

  try {
    const session = getSessionHistory(sessionId);

    session.messages.push({
      role: "user",
      content: message.trim(),
      timestamp: new Date().toISOString()
    });

    if (session.messages.length > MAX_MESSAGES) {
      session.messages = session.messages.slice(-MAX_MESSAGES);
    }

    const response = await client.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      max_tokens: 800,
      temperature: 0.25,
      messages: [
        { role: "system", content: buildSystemPrompt() },
        ...session.messages.map(m => ({ role: m.role, content: m.content }))
      ]
    });

    const reply = response.choices[0].message.content;

    session.messages.push({
      role: "assistant",
      content: reply,
      timestamp: new Date().toISOString()
    });

    if (session.messages.length > MAX_MESSAGES) {
      session.messages = session.messages.slice(-MAX_MESSAGES);
    }

    res.json({
      success: true,
      reply,
      memoryCount: session.messages.length,
      messageCount: session.messages.length,
      model: "llama-3.3-70b-versatile"
    });

  } catch (err) {
    console.error("AI chat error:", err.status || err.code || "unknown");

    if (err.status === 429) {
      return res.status(429).json({ success: false, error: "Rate limit reached. Wait 30 seconds." });
    }
    if (err.status === 401) {
      return res.status(401).json({ success: false, error: "AI authentication failed." });
    }
    res.status(500).json({ success: false, error: "WATT couldn't process that. Try again." });
  }
});

router.delete("/history", (req, res) => {
  const sessionId = req.headers["x-session-id"] || "default";
  if (sessions.has(sessionId)) {
    const count = sessions.get(sessionId).messages.length;
    sessions.delete(sessionId);
    return res.json({ success: true, message: "Chat history cleared", cleared: count });
  }
  res.json({ success: true, message: "Chat history cleared", cleared: 0 });
});

module.exports = router;