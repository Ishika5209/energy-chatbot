// FILE: server.js
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");
const energyRoutes = require("./routes/energy");
const chatRoutes = require("./routes/chat");
const { refreshEnergySnapshot, getEnergySnapshot } = require("./routes/energy");

const app = express();
const PORT = process.env.PORT || 3000;

// CORS — restrict in production, open in dev
app.use(cors({
  origin: process.env.NODE_ENV === "production"
    ? process.env.ALLOWED_ORIGIN || `http://localhost:${PORT}`
    : true
}));

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.use("/api", energyRoutes);
app.use("/api/chat", chatRoutes);

app.get("/health", (req, res) => {
  const snapshot = getEnergySnapshot();

  res.json({
    success: true,
    status: "running",
    message: "WATT Energy Chatbot backend is live",
    locationReady: Boolean(snapshot.location),
    weatherReady: Boolean(
      snapshot.weather &&
      snapshot.weather.time &&
      snapshot.weather.time.length > 0
    ),
    deviceCount: snapshot.devices.length,
    generatedAt: snapshot.generatedAt,
    time: new Date().toISOString()
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use((err, req, res, next) => {
  console.error("Unhandled server error:", err.message);
  res.status(500).json({
    success: false,
    error: "Internal server error"
  });
});

async function startServer() {
  // Load data FIRST, then start listening
  console.log("⚡ WATT Energy Chatbot starting...");
  console.log(`   AI Provider: Groq (Llama 3.3 70B)`);
  console.log(`   API Key: ${process.env.GROQ_API_KEY ? "loaded" : "⚠ MISSING — check .env"}`);

  try {
    const snapshot = await refreshEnergySnapshot();
    const city = snapshot.location
      ? `${snapshot.location.city}, ${snapshot.location.countryName}`
      : "unknown";

    console.log(`   Location: ${city}`);
    console.log(`   Tariff: ${snapshot.tariff.symbol}${snapshot.tariff.tariffPerKwh}/kWh (${snapshot.tariff.currency})`);
    console.log(`   Devices: ${snapshot.devices.length} tracked`);
    console.log(`   Alerts: ${snapshot.alerts?.length || 0} active`);
  } catch (error) {
    console.error("   ⚠ Data preload failed:", error.message);
    console.error("   → Dashboard will use fallback data");
  }

  app.listen(PORT, () => {
    console.log(`\n   ✅ Ready: http://localhost:${PORT}\n`);
  });
}

startServer();
