// FILE: data/devices.js
const devices = [
  {
    id: "ac",
    name: "Air Conditioner",
    shortName: "AC",
    icon: "❄️",
    watts: 1500,
    dutyCycle: 1.0,
    quantity: 1,
    location: "Living Room",
    category: "Cooling",
    standardBasis: "IEEE 1459 power calculation model; typical residential 1.5 ton AC load rating",
    tip: "Set AC to 24°C instead of 18°C to save up to 30% energy. Use timer mode at night."
  },
  {
    id: "fan",
    name: "Ceiling Fan",
    shortName: "Fan",
    icon: "🌀",
    watts: 75,
    dutyCycle: 1.0,
    quantity: 1,
    location: "Bedroom",
    category: "Cooling",
    standardBasis: "IEEE 1459 power calculation model; typical residential ceiling fan load rating",
    tip: "Use fans alongside AC to distribute cool air — lets you raise AC temp by 2-3°C."
  },
  {
    id: "fridge",
    name: "Refrigerator",
    shortName: "Fridge",
    icon: "🧊",
    watts: 150,
    dutyCycle: 0.33,
    quantity: 1,
    location: "Kitchen",
    category: "Kitchen",
    standardBasis: "IEEE 1459 power calculation model; compressor duty cycle ~33% for modern refrigerators",
    tip: "Keep fridge at 3-5°C, freezer at -18°C. Avoid opening door frequently."
  },
  {
    id: "tv",
    name: "Television",
    shortName: "TV",
    icon: "📺",
    watts: 120,
    dutyCycle: 1.0,
    quantity: 1,
    location: "Living Room",
    category: "Entertainment",
    standardBasis: "IEEE 1459 power calculation model; typical LED television load rating",
    tip: "Enable auto-brightness and sleep timer. Streaming uses less power than cable boxes."
  },
  {
    id: "light",
    name: "LED Lights",
    shortName: "Lights",
    icon: "💡",
    watts: 10,
    dutyCycle: 1.0,
    quantity: 5,
    location: "All Rooms",
    category: "Lighting",
    standardBasis: "IEEE 1459 power calculation model; 5× 10W residential LED lamps across rooms",
    tip: "Switch to smart bulbs with motion sensors. Use warm white (2700K) at night for lower consumption."
  },
  {
    id: "washer",
    name: "Washing Machine",
    shortName: "Washer",
    icon: "🫧",
    watts: 500,
    dutyCycle: 0.75,
    quantity: 1,
    location: "Utility Room",
    category: "Appliance",
    standardBasis: "IEEE 1459 power calculation model; cycle-averaged load (wash+spin, not constant draw)",
    tip: "Wash with cold water and full loads only. Use quick-wash mode for lightly soiled clothes."
  }
];

const countryTariffs = {
  IN: { currency: "INR", symbol: "₹", tariffPerKwh: 7.5, label: "India average residential slab estimate" },
  US: { currency: "USD", symbol: "$", tariffPerKwh: 0.17, label: "United States average residential estimate" },
  GB: { currency: "GBP", symbol: "£", tariffPerKwh: 0.29, label: "United Kingdom residential estimate" },
  CA: { currency: "CAD", symbol: "C$", tariffPerKwh: 0.19, label: "Canada average residential estimate" },
  AU: { currency: "AUD", symbol: "A$", tariffPerKwh: 0.32, label: "Australia average residential estimate" },
  DE: { currency: "EUR", symbol: "€", tariffPerKwh: 0.41, label: "Germany residential estimate" },
  FR: { currency: "EUR", symbol: "€", tariffPerKwh: 0.25, label: "France residential estimate" },
  JP: { currency: "JPY", symbol: "¥", tariffPerKwh: 31, label: "Japan residential estimate" },
  SG: { currency: "SGD", symbol: "S$", tariffPerKwh: 0.31, label: "Singapore residential estimate" },
  AE: { currency: "AED", symbol: "AED ", tariffPerKwh: 0.34, label: "United Arab Emirates residential estimate" }
};

const defaultTariff = {
  currency: "USD",
  symbol: "$",
  tariffPerKwh: 0.17,
  label: "Default residential estimate"
};

function getTariffForCountry(countryCode = "") {
  return countryTariffs[countryCode.toUpperCase()] || defaultTariff;
}

module.exports = {
  devices,
  countryTariffs,
  defaultTariff,
  getTariffForCountry
};
