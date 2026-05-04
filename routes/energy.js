// FILE: routes/energy.js
const express = require("express");
const { devices, getTariffForCountry } = require("../data/devices");

const router = express.Router();

const LAST_RESORT_LOCATION = {
  city: "Delhi",
  region: "Delhi",
  countryName: "India",
  countryCode: "IN",
  lat: 28.6139,
  lon: 77.209,
  timezone: "Asia/Kolkata",
  source: "last-resort"
};

let energySnapshot = {
  location: null,
  tariff: getTariffForCountry("IN"),
  weather: {
    time: [],
    temperature_2m_max: [],
    days: []
  },
  devices: [],
  totals: null,
  rankings: [],
  savings: [],
  alerts: [],
  generatedAt: null,
  sourceNotes: []
};

function round(value, decimals = 2) {
  return +(+value).toFixed(decimals);
}

function getPastSevenDayRange() {
  const today = new Date();
  // Use 2 days ago as end to avoid Open-Meteo archive lag
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 2));
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 6);

  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10)
  };
}

function isWeekend(dateString) {
  const day = new Date(`${dateString}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

function calculateHours(deviceId, tempC, dateString, index) {
  const weekend = isWeekend(dateString);
  const weekendBoost = weekend ? 1.3 : 1.0;

  if (deviceId === "ac") {
    let base = 0;
    if (tempC >= 38) base = 14;
    else if (tempC >= 35) base = 12;
    else if (tempC >= 32) base = 10;
    else if (tempC >= 28) base = 7;
    else if (tempC >= 24) base = 4;
    return round(Math.min(base * weekendBoost, 18), 1);
  }

  if (deviceId === "fan") {
    let base = 0;
    if (tempC >= 34) base = 10;
    else if (tempC >= 30) base = 8;
    else if (tempC >= 25) base = 5;
    return round(Math.min(base * weekendBoost, 16), 1);
  }

  if (deviceId === "fridge") return 24;
  if (deviceId === "tv") return weekend ? 7 : 3.5;
  if (deviceId === "light") return weekend ? 8 : 5.5;
  if (deviceId === "washer") return weekend ? 1.5 : index % 2 === 0 ? 0.75 : 0;

  return 0;
}

// Fetch with a 5-second timeout
async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLocationFromIpApi() {
  const response = await fetchWithTimeout("http://ip-api.com/json/");

  if (!response.ok) {
    throw new Error(`ip-api.com returned HTTP ${response.status}`);
  }

  const data = await response.json();

  if (data.status !== "success") {
    throw new Error(data.message || "ip-api.com lookup failed");
  }

  if (!data.city || !data.country || !data.countryCode || !Number.isFinite(Number(data.lat)) || !Number.isFinite(Number(data.lon))) {
    throw new Error("ip-api.com response was missing required location fields");
  }

  return {
    city: data.city,
    region: data.regionName || "",
    countryName: data.country,
    countryCode: data.countryCode,
    lat: Number(data.lat),
    lon: Number(data.lon),
    timezone: data.timezone || "UTC",
    ip: data.query,
    source: "ip-api.com"
  };
}

async function fetchLocationFromIpapi() {
  const response = await fetchWithTimeout("https://ipapi.co/json/");

  if (!response.ok) {
    throw new Error(`ipapi.co returned HTTP ${response.status}`);
  }

  const data = await response.json();

  if (!data.city || !data.country_name || !data.country_code || !Number.isFinite(Number(data.latitude)) || !Number.isFinite(Number(data.longitude))) {
    throw new Error("ipapi.co response was missing required location fields");
  }

  return {
    city: data.city,
    region: data.region || "",
    countryName: data.country_name,
    countryCode: data.country_code,
    lat: Number(data.latitude),
    lon: Number(data.longitude),
    timezone: data.timezone || "UTC",
    ip: data.ip,
    source: "ipapi.co"
  };
}



async function fetchLocation(sourceNotes) {
  // If manual override is set in .env, use it directly
  if (process.env.LOCATION_OVERRIDE === "true" && process.env.CITY) {
    sourceNotes.push("Using manual location from .env");
    return {
      city: process.env.CITY,
      region: "",
      countryName: process.env.COUNTRY || "India",
      countryCode: process.env.COUNTRY_CODE || "IN",
      lat: parseFloat(process.env.LATITUDE) || 31.3260,
      lon: parseFloat(process.env.LONGITUDE) || 75.5762,
      timezone: process.env.TIMEZONE || "Asia/Kolkata",
      source: "manual-override"
    };
  }

  try {
    return await fetchLocationFromIpApi();
  } catch (error) {
    sourceNotes.push(`Primary location failed: ${error.message}`);
  }

  try {
    return await fetchLocationFromIpapi();
  } catch (error) {
    sourceNotes.push(`Secondary location failed: ${error.message}`);
  }

  sourceNotes.push("Using last-resort location fallback.");
  return LAST_RESORT_LOCATION;
}

function normalizeWeather(days) {
  return {
    time: days.map((day) => day.date),
    temperature_2m_max: days.map((day) => day.maxTempC),
    days
  };
}

function getFallbackWeather() {
  const { start } = getPastSevenDayRange();
  const temps = [31.6, 32.4, 33.2, 34.1, 35.3, 34.8, 33.7];
  const startDate = new Date(`${start}T00:00:00Z`);

  const days = temps.map((temp, index) => {
    const date = new Date(startDate);
    date.setUTCDate(startDate.getUTCDate() + index);
    const dateString = date.toISOString().slice(0, 10);

    return {
      date: dateString,
      maxTempC: temp,
      dayType: isWeekend(dateString) ? "weekend" : "weekday"
    };
  });

  return normalizeWeather(days);
}

async function fetchWeather(location) {
  const { start, end } = getPastSevenDayRange();
  const params = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    start_date: start,
    end_date: end,
    daily: "temperature_2m_max",
    timezone: "auto"
  });

  const response = await fetchWithTimeout(
    `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`,
    {},
    8000
  );

  if (!response.ok) {
    throw new Error(`Open-Meteo returned HTTP ${response.status}`);
  }

  const data = await response.json();
  const dates = data.daily?.time || [];
  const temperatures = data.daily?.temperature_2m_max || [];

  if (!dates.length || !temperatures.length) {
    throw new Error("Open-Meteo did not return temperature data");
  }

  // Use whatever days we got (may be fewer than 7 near archive boundary)
  const validCount = Math.min(dates.length, temperatures.length);

  const days = [];
  for (let i = 0; i < validCount; i++) {
    if (temperatures[i] !== null && temperatures[i] !== undefined) {
      days.push({
        date: dates[i],
        maxTempC: round(temperatures[i], 1),
        dayType: isWeekend(dates[i]) ? "weekend" : "weekday"
      });
    }
  }

  if (!days.length) {
    throw new Error("Open-Meteo returned no valid temperature readings");
  }

  return normalizeWeather(days);
}

function getWeatherDays(weather) {
  if (Array.isArray(weather?.days)) return weather.days;
  if (Array.isArray(weather)) return weather;
  return [];
}

function buildCalculations(location, weather) {
  const weatherDays = getWeatherDays(weather);
  const tariff = getTariffForCountry(location.countryCode);
  const numDays = weatherDays.length || 7;

  const deviceSummaries = devices.map((device) => {
    const effectiveWatts = device.watts * (device.dutyCycle || 1.0) * (device.quantity || 1);

    const days = weatherDays.map((day, index) => {
      const hours = calculateHours(device.id, day.maxTempC, day.date, index);
      const kwh = (effectiveWatts * hours) / 1000;
      const cost = kwh * tariff.tariffPerKwh;

      return {
        date: day.date,
        maxTempC: day.maxTempC,
        dayType: day.dayType,
        hours,
        kwh: round(kwh, 3),
        cost: round(cost, 2)
      };
    });

    const weeklyKwh = days.reduce((sum, day) => sum + day.kwh, 0);
    const weeklyCost = days.reduce((sum, day) => sum + day.cost, 0);
    const today = days[days.length - 1] || {
      date: null,
      hours: 0,
      kwh: 0,
      cost: 0,
      maxTempC: null,
      dayType: null
    };
    const averageHours = days.length
      ? days.reduce((sum, day) => sum + day.hours, 0) / days.length
      : 0;

    // Compute monthly from daily average × 30.44 (avg days/month) instead of weekly × 4.33
    const dailyAvgKwh = numDays > 0 ? weeklyKwh / numDays : 0;
    const dailyAvgCost = numDays > 0 ? weeklyCost / numDays : 0;
    const monthlyKwh = round(dailyAvgKwh * 30.44, 2);
    const monthlyCost = round(dailyAvgCost * 30.44, 2);

    return {
      ...device,
      effectiveWatts: round(effectiveWatts, 0),
      averageHoursPerDay: round(averageHours, 1),
      weeklyKwh: round(weeklyKwh, 3),
      weeklyCost: round(weeklyCost, 2),
      dailyAvgKwh: round(dailyAvgKwh, 3),
      monthlyKwh,
      monthlyCost,
      today,
      days
    };
  });

  // Rankings: sort by weekly kWh descending
  const rankings = [...deviceSummaries]
    .sort((a, b) => b.weeklyKwh - a.weeklyKwh)
    .map((d, i) => ({
      rank: i + 1,
      id: d.id,
      name: d.name,
      icon: d.icon,
      weeklyKwh: d.weeklyKwh,
      weeklyCost: d.weeklyCost,
      percentOfTotal: 0 // filled below
    }));

  const totalWeeklyKwh = deviceSummaries.reduce((sum, d) => sum + d.weeklyKwh, 0);
  rankings.forEach(r => {
    r.percentOfTotal = totalWeeklyKwh > 0 ? round((r.weeklyKwh / totalWeeklyKwh) * 100, 1) : 0;
  });

  // Savings opportunities: top 3 devices with tips
  const savings = [...deviceSummaries]
    .sort((a, b) => b.monthlyCost - a.monthlyCost)
    .slice(0, 3)
    .map(d => ({
      id: d.id,
      name: d.name,
      icon: d.icon,
      monthlyCost: d.monthlyCost,
      potentialSaving: round(d.monthlyCost * 0.25, 2), // conservative 25% savings estimate
      tip: d.tip
    }));

  // Alerts: spike detection
  const alerts = [];
  deviceSummaries.forEach(d => {
    if (d.days.length >= 2) {
      const lastDay = d.days[d.days.length - 1];
      const prevDay = d.days[d.days.length - 2];
      if (prevDay.kwh > 0 && lastDay.kwh > prevDay.kwh * 1.5) {
        alerts.push({
          type: "spike",
          severity: "warning",
          device: d.name,
          icon: d.icon,
          message: `${d.name} usage spiked ${round((lastDay.kwh / prevDay.kwh - 1) * 100, 0)}% — ${prevDay.kwh} → ${lastDay.kwh} kWh`
        });
      }
    }
  });

  const weeklyCost = deviceSummaries.reduce((sum, d) => sum + d.weeklyCost, 0);
  const hottestDay = weatherDays.reduce(
    (hot, day) => (day.maxTempC > hot.maxTempC ? day : hot),
    weatherDays[0] || { date: null, maxTempC: 0, dayType: null }
  );
  const todayWeather = weatherDays[weatherDays.length - 1] || null;
  const temperatureAverageC = weatherDays.length
    ? round(weatherDays.reduce((sum, day) => sum + day.maxTempC, 0) / weatherDays.length, 1)
    : 0;

  const dailyAvgKwhTotal = numDays > 0 ? totalWeeklyKwh / numDays : 0;
  const monthlyCostTotal = numDays > 0 ? round((weeklyCost / numDays) * 30.44, 2) : 0;

  return {
    tariff,
    devices: deviceSummaries,
    rankings,
    savings,
    alerts,
    totals: {
      weeklyKwh: round(totalWeeklyKwh, 3),
      weeklyCost: round(weeklyCost, 2),
      monthlyCost: monthlyCostTotal,
      monthlyKwh: round(dailyAvgKwhTotal * 30.44, 2),
      averageDailyKwh: round(dailyAvgKwhTotal, 3),
      hottestDay,
      todayWeather,
      temperatureAverageC,
      totalSavingPotential: round(savings.reduce((s, x) => s + x.potentialSaving, 0), 2)
    }
  };
}

async function refreshEnergySnapshot() {
  const sourceNotes = [];
  const previousSnapshot = energySnapshot;
  const location = await fetchLocation(sourceNotes);
  let weather = getFallbackWeather();

  try {
    weather = await fetchWeather(location);
  } catch (error) {
    sourceNotes.push(`Weather refresh failed: ${error.message}`);

    if (previousSnapshot.weather?.time?.length) {
      weather = previousSnapshot.weather;
      sourceNotes.push("Using previous weather snapshot.");
    } else {
      sourceNotes.push("Using fallback weather data.");
    }
  }

  const calculations = buildCalculations(location, weather);

  energySnapshot = {
    location,
    weather,
    devices: calculations.devices,
    tariff: calculations.tariff,
    totals: calculations.totals,
    rankings: calculations.rankings,
    savings: calculations.savings,
    alerts: calculations.alerts,
    generatedAt: new Date().toISOString(),
    sourceNotes
  };

  return energySnapshot;
}

function getEnergySnapshot() {
  return energySnapshot;
}

// --- ROUTES ---

router.get("/energy", (req, res) => {
  res.json({
    success: true,
    data: getEnergySnapshot()
  });
});

router.post("/refresh", async (req, res) => {
  try {
    const snapshot = await refreshEnergySnapshot();

    res.json({
      success: true,
      location: snapshot.location,
      generatedAt: snapshot.generatedAt,
      data: snapshot
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: "Unable to refresh energy data"
    });
  }
});

router.get("/devices", (req, res) => {
  const snapshot = getEnergySnapshot();

  res.json({
    success: true,
    count: snapshot.devices.length || devices.length,
    tariff: snapshot.tariff,
    devices: snapshot.devices.length ? snapshot.devices : devices
  });
});

router.get("/devices/:id", (req, res) => {
  const snapshot = getEnergySnapshot();
  const source = snapshot.devices.length ? snapshot.devices : devices;
  const device = source.find((item) => item.id === req.params.id);

  if (!device) {
    return res.status(404).json({
      success: false,
      error: `Device '${req.params.id}' not found`
    });
  }

  return res.json({
    success: true,
    device
  });
});

module.exports = router;
module.exports.refreshEnergySnapshot = refreshEnergySnapshot;
module.exports.getEnergySnapshot = getEnergySnapshot;
