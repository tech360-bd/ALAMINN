/**
 * Alamin AI — Clean-Room Autonomous Workstation Modules
 * =====================================================
 * 100% original TypeScript utilities built specifically for the ALAMINN Next.js
 * platform (zero copied code from external proprietary/desktop repositories).
 *
 * Modules:
 *  1. Hardware Pinout & Circuit Solver (Arduino Uno, Pro Mini, ESP32 + common sensors/actuators)
 *  2. 3D HoloGlobe & Geospatial Radar Engine (Great-circle geodesics, Haversine distance, flight ETA, POI catalog)
 *  3. Autonomous Document Architect (Markdown reports, formula-safe CSV spreadsheets, slide deck outlines)
 *  4. Intent Detector (auto-opens the right interactive HUD panel from natural language)
 */

import { csvCell } from "@/lib/csv";

// ─── 1. Hardware Circuit Solver ──────────────────────────────────────────────

export type MicrocontrollerId = "arduino-uno" | "arduino-pro-mini" | "esp32-devkit";
export type PeripheralId = "dht11" | "hc-sr04" | "sg90-servo" | "ssd1306-oled" | "relay-1ch";

export interface PinWire {
  id: string;
  index: number;
  sourceLabel: string;
  targetLabel: string;
  signalType: "power" | "ground" | "data" | "pwm" | "i2c";
  color: string;
  note: string;
}

export interface CircuitSchematic {
  id: string;
  title: string;
  mcu: {
    id: MicrocontrollerId;
    name: string;
    logicVoltage: "3.3V" | "5V";
    supplyRange: string;
    pins: string[];
  };
  peripheral: {
    id: PeripheralId;
    name: string;
    operatingVoltage: string;
    category: string;
    pins: string[];
  };
  wires: PinWire[];
  safetyNotes: string[];
  firmwareCode: string;
}

const MCU_SPECS: Record<
  MicrocontrollerId,
  { name: string; logicVoltage: "3.3V" | "5V"; supplyRange: string }
> = {
  "arduino-uno": {
    name: "Arduino Uno R3 (ATmega328P)",
    logicVoltage: "5V",
    supplyRange: "5V USB / 7–12V VIN",
  },
  "arduino-pro-mini": {
    name: "Arduino Pro Mini (5V / 16MHz)",
    logicVoltage: "5V",
    supplyRange: "5V VCC / 5–12V RAW",
  },
  "esp32-devkit": {
    name: "ESP32 DevKit V1 (Dual-Core Wi-Fi/BLE)",
    logicVoltage: "3.3V",
    supplyRange: "5V USB / 3.3V Regulated",
  },
};

const PERIPHERAL_SPECS: Record<
  PeripheralId,
  { name: string; operatingVoltage: string; category: string }
> = {
  dht11: {
    name: "DHT11 Temperature & Humidity Sensor",
    operatingVoltage: "3.3V – 5.5V DC",
    category: "Environmental Sensor",
  },
  "hc-sr04": {
    name: "HC-SR04 Ultrasonic Distance Sensor",
    operatingVoltage: "5.0V DC (5V Echo Output)",
    category: "Proximity / Ranging",
  },
  "sg90-servo": {
    name: "SG90 Micro Servo Motor (180°)",
    operatingVoltage: "4.8V – 6.0V DC",
    category: "Actuator / PWM",
  },
  "ssd1306-oled": {
    name: "SSD1306 0.96\" I2C OLED Display (128x64)",
    operatingVoltage: "3.3V – 5.0V DC",
    category: "Display / I2C",
  },
  "relay-1ch": {
    name: "1-Channel Optocoupler Relay Module (5V)",
    operatingVoltage: "5.0V Coil / 3.3V–5V Trigger",
    category: "Power Switching",
  },
};

export const AVAILABLE_MCUS = Object.entries(MCU_SPECS).map(([id, spec]) => ({
  id: id as MicrocontrollerId,
  ...spec,
}));

export const AVAILABLE_PERIPHERALS = Object.entries(PERIPHERAL_SPECS).map(([id, spec]) => ({
  id: id as PeripheralId,
  ...spec,
}));

export function buildCircuitSchematic(
  mcuId: MicrocontrollerId,
  peripheralId: PeripheralId
): CircuitSchematic {
  const mcu = MCU_SPECS[mcuId] ?? MCU_SPECS["arduino-uno"];
  const peripheral = PERIPHERAL_SPECS[peripheralId] ?? PERIPHERAL_SPECS.dht11;
  const isEsp32 = mcuId === "esp32-devkit";
  const vccPin = isEsp32 ? "3V3" : mcuId === "arduino-pro-mini" ? "VCC (5V)" : "5V";

  if (peripheralId === "dht11") {
    const dataPin = isEsp32 ? "GPIO4" : "D2";
    return {
      id: `${mcuId}-${peripheralId}`,
      title: `${peripheral.name} → ${mcu.name}`,
      mcu: { id: mcuId, ...mcu, pins: [vccPin, dataPin, "GND"] },
      peripheral: { id: peripheralId, ...peripheral, pins: ["VCC", "DATA", "GND"] },
      wires: [
        {
          id: "w1",
          index: 1,
          sourceLabel: "VCC",
          targetLabel: vccPin,
          signalType: "power",
          color: "#ef4444",
          note: `Supply ${isEsp32 ? "3.3V" : "5V"} regulated DC power`,
        },
        {
          id: "w2",
          index: 2,
          sourceLabel: "DATA",
          targetLabel: dataPin,
          signalType: "data",
          color: "#06b6d4",
          note: "Single-wire digital signal (use 10kΩ pull-up between VCC and DATA if bare 4-pin sensor)",
        },
        {
          id: "w3",
          index: 3,
          sourceLabel: "GND",
          targetLabel: "GND",
          signalType: "ground",
          color: "#94a3b8",
          note: "Common reference ground",
        },
      ],
      safetyNotes: [
        `Operating logic: ${mcu.logicVoltage}. Never reverse VCC and GND on DHT11 (causes immediate thermal damage).`,
        "Add a 4.7kΩ–10kΩ pull-up resistor from DATA to VCC when using a raw 4-pin DHT11 (3-pin breakout modules already include it).",
        "Minimum sampling interval for DHT11 is 1,000 ms (1 Hz).",
      ],
      firmwareCode: `#include <DHT.h>

#define DHTPIN ${isEsp32 ? "4" : "2"}
#define DHTTYPE DHT11

DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  dht.begin();
  Serial.println("Alamin AI Hardware Telemetry — DHT11 Ready");
}

void loop() {
  delay(2000);
  float humidity = dht.readHumidity();
  float tempC = dht.readTemperature();

  if (isnan(humidity) || isnan(tempC)) {
    Serial.println("[WARN] Failed to read from DHT11 sensor — check DATA pull-up");
    return;
  }

  Serial.print("Temperature: ");
  Serial.print(tempC);
  Serial.print(" °C  |  Humidity: ");
  Serial.print(humidity);
  Serial.println(" %");
}`,
    };
  }

  if (peripheralId === "hc-sr04") {
    const trigPin = isEsp32 ? "GPIO5" : "D9";
    const echoPin = isEsp32 ? "GPIO18 (via divider)" : "D10";
    const supplyPin = isEsp32 ? "VIN (5V)" : vccPin;
    return {
      id: `${mcuId}-${peripheralId}`,
      title: `${peripheral.name} → ${mcu.name}`,
      mcu: { id: mcuId, ...mcu, pins: [supplyPin, trigPin, echoPin, "GND"] },
      peripheral: { id: peripheralId, ...peripheral, pins: ["VCC", "TRIG", "ECHO", "GND"] },
      wires: [
        {
          id: "w1",
          index: 1,
          sourceLabel: "VCC",
          targetLabel: supplyPin,
          signalType: "power",
          color: "#ef4444",
          note: "HC-SR04 requires 5V DC power for reliable ultrasonic transducer excitation",
        },
        {
          id: "w2",
          index: 2,
          sourceLabel: "TRIG",
          targetLabel: trigPin,
          signalType: "data",
          color: "#06b6d4",
          note: "10µs trigger pulse input",
        },
        {
          id: "w3",
          index: 3,
          sourceLabel: "ECHO",
          targetLabel: echoPin,
          signalType: "pwm",
          color: "#a855f7",
          note: isEsp32
            ? "CRITICAL: Use a 1kΩ + 2kΩ voltage divider to step 5V ECHO down to 3.3V before GPIO18!"
            : "5V pulse-width output proportional to acoustic round-trip time",
        },
        {
          id: "w4",
          index: 4,
          sourceLabel: "GND",
          targetLabel: "GND",
          signalType: "ground",
          color: "#94a3b8",
          note: "Common ground",
        },
      ],
      safetyNotes: [
        isEsp32
          ? "VOLTAGE WARNING: ESP32 GPIOs are NOT 5V-tolerant. Step down the HC-SR04 5V ECHO pin with a 1kΩ (series) + 2kΩ (to GND) resistor divider (~3.33V)."
          : "Arduino 5V logic connects directly to TRIG and ECHO without level shifting.",
        "Keep at least 60ms between ultrasonic trigger cycles to prevent acoustic echo collisions.",
      ],
      firmwareCode: `const int TRIG_PIN = ${isEsp32 ? "5" : "9"};
const int ECHO_PIN = ${isEsp32 ? "18" : "10"};

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long durationUs = pulseIn(ECHO_PIN, HIGH, 30000);
  float distanceCm = (durationUs * 0.0343f) / 2.0f;

  Serial.print("Distance: ");
  Serial.print(distanceCm);
  Serial.println(" cm");
  delay(100);
}`,
    };
  }

  if (peripheralId === "sg90-servo") {
    const pwmPin = isEsp32 ? "GPIO13 (PWM)" : "D9 (~PWM)";
    const pwrPin = isEsp32 ? "VIN (5V Ext)" : "5V (Ext Recommended)";
    return {
      id: `${mcuId}-${peripheralId}`,
      title: `${peripheral.name} → ${mcu.name}`,
      mcu: { id: mcuId, ...mcu, pins: [pwrPin, pwmPin, "GND"] },
      peripheral: { id: peripheralId, ...peripheral, pins: ["V+ (Red)", "PWM (Orange)", "GND (Brown)"] },
      wires: [
        {
          id: "w1",
          index: 1,
          sourceLabel: "V+ (Red)",
          targetLabel: pwrPin,
          signalType: "power",
          color: "#ef4444",
          note: "4.8V–6V DC supply (use external 5V≥1A supply if driving under load)",
        },
        {
          id: "w2",
          index: 2,
          sourceLabel: "PWM (Orange)",
          targetLabel: pwmPin,
          signalType: "pwm",
          color: "#f59e0b",
          note: "50Hz PWM control signal (1000µs–2000µs pulse width)",
        },
        {
          id: "w3",
          index: 3,
          sourceLabel: "GND (Brown)",
          targetLabel: "GND",
          signalType: "ground",
          color: "#94a3b8",
          note: "Tie external 5V supply GND and MCU GND together!",
        },
      ],
      safetyNotes: [
        "Stall current of an SG90 can reach ~650mA — avoid powering multiple servos from an onboard 3.3V/5V LDO regulator to prevent brownout resets.",
        "Always connect external power supply GND to the microcontroller GND so the PWM signal has a common reference.",
      ],
      firmwareCode: isEsp32
        ? `#include <ESP32Servo.h>

Servo sg90;
const int SERVO_PIN = 13;

void setup() {
  sg90.setPeriodHertz(50);
  sg90.attach(SERVO_PIN, 500, 2400);
}

void loop() {
  for (int pos = 0; pos <= 180; pos += 5) {
    sg90.write(pos);
    delay(20);
  }
  for (int pos = 180; pos >= 0; pos -= 5) {
    sg90.write(pos);
    delay(20);
  }
}`
        : `#include <Servo.h>

Servo sg90;

void setup() {
  sg90.attach(9);
}

void loop() {
  sg90.write(0);
  delay(1000);
  sg90.write(90);
  delay(1000);
  sg90.write(180);
  delay(1000);
}`,
    };
  }

  if (peripheralId === "ssd1306-oled") {
    const sdaPin = isEsp32 ? "GPIO21 (SDA)" : "A4 (SDA)";
    const sclPin = isEsp32 ? "GPIO22 (SCL)" : "A5 (SCL)";
    return {
      id: `${mcuId}-${peripheralId}`,
      title: `${peripheral.name} → ${mcu.name}`,
      mcu: { id: mcuId, ...mcu, pins: [vccPin, "GND", sclPin, sdaPin] },
      peripheral: { id: peripheralId, ...peripheral, pins: ["VCC", "GND", "SCL", "SDA"] },
      wires: [
        {
          id: "w1",
          index: 1,
          sourceLabel: "VCC",
          targetLabel: vccPin,
          signalType: "power",
          color: "#ef4444",
          note: `Regulated ${isEsp32 ? "3.3V" : "5V"} supply`,
        },
        {
          id: "w2",
          index: 2,
          sourceLabel: "GND",
          targetLabel: "GND",
          signalType: "ground",
          color: "#94a3b8",
          note: "Common ground",
        },
        {
          id: "w3",
          index: 3,
          sourceLabel: "SCL",
          targetLabel: sclPin,
          signalType: "i2c",
          color: "#10b981",
          note: "I2C Clock line (standard address 0x3C)",
        },
        {
          id: "w4",
          index: 4,
          sourceLabel: "SDA",
          targetLabel: sdaPin,
          signalType: "i2c",
          color: "#06b6d4",
          note: "I2C Data line",
        },
      ],
      safetyNotes: [
        "Verify module header pin order before wiring — some SSD1306 clones swap VCC and GND!",
        "Default 7-bit I2C address is usually 0x3C (occasionally 0x3D). Run an I2C scanner if screen stays blank.",
      ],
      firmwareCode: `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(115200);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("SSD1306 allocation failed");
    for (;;);
  }
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 12);
  display.println("ALAMIN AI HUD");
  display.println("System Online");
  display.display();
}

void loop() {}`,
    };
  }

  // relay-1ch
  const inPin = isEsp32 ? "GPIO26" : "D7";
  const relayVcc = isEsp32 ? "VIN (5V)" : vccPin;
  return {
    id: `${mcuId}-${peripheralId}`,
    title: `${peripheral.name} → ${mcu.name}`,
    mcu: { id: mcuId, ...mcu, pins: [relayVcc, inPin, "GND"] },
    peripheral: { id: peripheralId, ...peripheral, pins: ["VCC", "IN", "GND"] },
    wires: [
      {
        id: "w1",
        index: 1,
        sourceLabel: "VCC",
        targetLabel: relayVcc,
        signalType: "power",
        color: "#ef4444",
        note: "5V DC required to energize mechanical relay coil",
      },
      {
        id: "w2",
        index: 2,
        sourceLabel: "IN",
        targetLabel: inPin,
        signalType: "data",
        color: "#10b981",
        note: "Digital control trigger (many opto-relays are Active-LOW)",
      },
      {
        id: "w3",
        index: 3,
        sourceLabel: "GND",
        targetLabel: "GND",
        signalType: "ground",
        color: "#94a3b8",
        note: "Common DC ground",
      },
    ],
    safetyNotes: [
      "MAINS ISOLATION WARNING: Keep high-voltage AC wiring strictly isolated on the screw-terminal side (COM / NO / NC) and never touch exposed PCB traces while energized.",
      "Most optocoupler relay modules are Active-LOW (LOW = relay ON, HIGH = relay OFF).",
    ],
    firmwareCode: `const int RELAY_PIN = ${isEsp32 ? "26" : "7"};

void setup() {
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, HIGH); // Start OFF for active-low relay
}

void loop() {
  digitalWrite(RELAY_PIN, LOW);  // Energize relay
  delay(3000);
  digitalWrite(RELAY_PIN, HIGH); // De-energize relay
  delay(3000);
}`,
  };
}

export function detectCircuitFromPrompt(prompt: string): {
  matched: boolean;
  mcu: MicrocontrollerId;
  peripheral: PeripheralId;
} {
  const lower = prompt.toLowerCase();
  const hasCircuitIntent =
    /\b(arduino|esp32|dht11|hc-?sr04|ultrasonic|servo|sg90|oled|ssd1306|relay|pinout|circuit|wire|wiring|schematic|microcontroller|gpio)\b/i.test(
      lower
    );

  let mcu: MicrocontrollerId = "arduino-uno";
  if (lower.includes("esp32")) mcu = "esp32-devkit";
  else if (lower.includes("pro mini")) mcu = "arduino-pro-mini";

  let peripheral: PeripheralId = "dht11";
  if (/hc-?sr04|ultrasonic|distance/.test(lower)) peripheral = "hc-sr04";
  else if (/servo|sg90/.test(lower)) peripheral = "sg90-servo";
  else if (/oled|ssd1306|display|i2c/.test(lower)) peripheral = "ssd1306-oled";
  else if (/relay/.test(lower)) peripheral = "relay-1ch";

  return { matched: hasCircuitIntent, mcu, peripheral };
}

// ─── 2. Geospatial HoloGlobe & Route Solver ──────────────────────────────────

export interface GeoHub {
  code: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  timezone: string;
  pois: Array<{ name: string; category: "Hospital" | "Airport" | "University" | "Tech Hub"; detail: string }>;
}

export const GLOBAL_GEO_HUBS: GeoHub[] = [
  {
    code: "DAC",
    city: "Dhaka",
    country: "Bangladesh",
    lat: 23.8103,
    lon: 90.4125,
    timezone: "Asia/Dhaka (UTC+6)",
    pois: [
      { name: "Hazrat Shahjalal International Airport", category: "Airport", detail: "Primary international aviation hub (DAC)" },
      { name: "Evercare & Square Hospitals", category: "Hospital", detail: "24/7 tertiary emergency & cardiac care" },
      { name: "University of Dhaka & BUET", category: "University", detail: "Premier academic & engineering research zone" },
      { name: "Gulshan / Banani Executive Corridor", category: "Tech Hub", detail: "Enterprise headquarters & diplomatic zone" },
    ],
  },
  {
    code: "LHR",
    city: "London",
    country: "United Kingdom",
    lat: 51.5074,
    lon: -0.1278,
    timezone: "Europe/London (UTC+0/+1)",
    pois: [
      { name: "London Heathrow Airport", category: "Airport", detail: "Global trans-Atlantic & Eurasian hub (LHR)" },
      { name: "St Thomas' & UCLH Hospitals", category: "Hospital", detail: "Central NHS emergency & teaching hospitals" },
      { name: "UCL / Imperial College London", category: "University", detail: "Russell Group global research institutions" },
      { name: "King's Cross Knowledge Quarter", category: "Tech Hub", detail: "AI & life-sciences innovation cluster" },
    ],
  },
  {
    code: "JFK",
    city: "New York",
    country: "United States",
    lat: 40.7128,
    lon: -74.006,
    timezone: "America/New_York (UTC-5/-4)",
    pois: [
      { name: "John F. Kennedy International Airport", category: "Airport", detail: "International gateway (JFK)" },
      { name: "NYU Langone & Mount Sinai", category: "Hospital", detail: "Level-1 trauma & academic medical centers" },
      { name: "Columbia University & NYU", category: "University", detail: "Research & graduate admissions hubs" },
      { name: "Silicon Alley / Midtown", category: "Tech Hub", detail: "Global finance & enterprise AI corridor" },
    ],
  },
  {
    code: "DXB",
    city: "Dubai",
    country: "United Arab Emirates",
    lat: 25.2048,
    lon: 55.2708,
    timezone: "Asia/Dubai (UTC+4)",
    pois: [
      { name: "Dubai International Airport", category: "Airport", detail: "Super-connector aviation hub (DXB)" },
      { name: "Cleveland Clinic / Rashid Hospital", category: "Hospital", detail: "Emergency & specialist medical center" },
      { name: "Dubai Knowledge Park", category: "University", detail: "International branch-campus hub" },
      { name: "DIFC Innovation Hub", category: "Tech Hub", detail: "MENA FinTech & AI venture center" },
    ],
  },
  {
    code: "SIN",
    city: "Singapore",
    country: "Singapore",
    lat: 1.3521,
    lon: 103.8198,
    timezone: "Asia/Singapore (UTC+8)",
    pois: [
      { name: "Singapore Changi Airport", category: "Airport", detail: "Asia-Pacific aviation & cargo hub (SIN)" },
      { name: "Singapore General Hospital", category: "Hospital", detail: "Flagship tertiary acute care center" },
      { name: "NUS & NTU Singapore", category: "University", detail: "Top-ranked Asian STEM research campuses" },
      { name: "one-north / Fusionopolis", category: "Tech Hub", detail: "Deep-tech, R&D & AI compute district" },
    ],
  },
  {
    code: "SYD",
    city: "Sydney",
    country: "Australia",
    lat: -33.8688,
    lon: 151.2093,
    timezone: "Australia/Sydney (UTC+10/+11)",
    pois: [
      { name: "Sydney Kingsford Smith Airport", category: "Airport", detail: "Primary Oceania gateway (SYD)" },
      { name: "Royal Prince Alfred Hospital", category: "Hospital", detail: "Major metropolitan teaching hospital" },
      { name: "University of Sydney & UNSW", category: "University", detail: "Group of Eight international study hubs" },
      { name: "Tech Central Sydney", category: "Tech Hub", detail: "Innovation & startup precinct" },
    ],
  },
  {
    code: "YYZ",
    city: "Toronto",
    country: "Canada",
    lat: 43.6532,
    lon: -79.3832,
    timezone: "America/Toronto (UTC-5/-4)",
    pois: [
      { name: "Toronto Pearson International Airport", category: "Airport", detail: "Primary Canadian hub (YYZ)" },
      { name: "Toronto General Hospital (UHN)", category: "Hospital", detail: "Leading research & acute hospital" },
      { name: "University of Toronto", category: "University", detail: "Global AI & graduate research campus" },
      { name: "MaRS Discovery District", category: "Tech Hub", detail: "Vector Institute & deep-tech hub" },
    ],
  },
  {
    code: "NRT",
    city: "Tokyo",
    country: "Japan",
    lat: 35.6762,
    lon: 139.6503,
    timezone: "Asia/Tokyo (UTC+9)",
    pois: [
      { name: "Haneda / Narita International", category: "Airport", detail: "East Asia international gateways" },
      { name: "St. Luke's International Hospital", category: "Hospital", detail: "Bilingual emergency care center" },
      { name: "University of Tokyo (UTokyo)", category: "University", detail: "Flagship robotics & science university" },
      { name: "Shibuya / Otemachi", category: "Tech Hub", detail: "Enterprise robotics & cloud corridor" },
    ],
  },
];

export interface FlightRouteMetrics {
  origin: GeoHub;
  destination: GeoHub;
  distanceKm: number;
  distanceNm: number;
  estimatedFlightHours: number;
  bearingDeg: number;
  waypoints: Array<{ lat: number; lon: number; t: number }>;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;

/** Computes spherical Haversine distance, initial bearing, and great-circle slerp waypoints. */
export function computeGreatCircleRoute(
  originCode: string,
  destinationCode: string,
  steps = 48
): FlightRouteMetrics {
  const origin =
    GLOBAL_GEO_HUBS.find((h) => h.code === originCode) ?? GLOBAL_GEO_HUBS[0];
  const destination =
    GLOBAL_GEO_HUBS.find((h) => h.code === destinationCode) ?? GLOBAL_GEO_HUBS[1];

  const lat1 = origin.lat * DEG_TO_RAD;
  const lon1 = origin.lon * DEG_TO_RAD;
  const lat2 = destination.lat * DEG_TO_RAD;
  const lon2 = destination.lon * DEG_TO_RAD;

  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const centralAngle = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  const distanceKm = Math.round(EARTH_RADIUS_KM * centralAngle);
  const distanceNm = Math.round(distanceKm * 0.539957);
  // Commercial jet block-time estimate: ~840 km/h cruise + 0.45h taxi/climb/approach
  const estimatedFlightHours =
    distanceKm === 0 ? 0 : Number((distanceKm / 840 + 0.45).toFixed(1));

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const bearingDeg = Math.round(((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360);

  const waypoints: Array<{ lat: number; lon: number; t: number }> = [];
  const sinTotal = Math.sin(centralAngle);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (sinTotal < 1e-6) {
      waypoints.push({ lat: origin.lat, lon: origin.lon, t });
      continue;
    }
    const A = Math.sin((1 - t) * centralAngle) / sinTotal;
    const B = Math.sin(t * centralAngle) / sinTotal;
    const vx = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
    const vy = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
    const vz = A * Math.sin(lat1) + B * Math.sin(lat2);
    const lat = Math.atan2(vz, Math.sqrt(vx * vx + vy * vy)) * RAD_TO_DEG;
    const lon = Math.atan2(vy, vx) * RAD_TO_DEG;
    waypoints.push({ lat, lon, t });
  }

  return {
    origin,
    destination,
    distanceKm,
    distanceNm,
    estimatedFlightHours,
    bearingDeg,
    waypoints,
  };
}

export function detectGeoRouteFromPrompt(prompt: string): {
  matched: boolean;
  originCode: string;
  destinationCode: string;
} {
  const lower = prompt.toLowerCase();
  const hasGeoIntent =
    /\b(flight|route|globe|radar|map|distance|poi|hospitals?|airport)\b/i.test(lower);

  const found: string[] = [];
  for (const hub of GLOBAL_GEO_HUBS) {
    if (
      lower.includes(hub.city.toLowerCase()) ||
      new RegExp(`\\b${hub.code.toLowerCase()}\\b`).test(lower)
    ) {
      found.push(hub.code);
    }
  }

  return {
    matched: hasGeoIntent && found.length >= 1,
    originCode: found[0] ?? "DAC",
    destinationCode: found[1] ?? (found[0] === "LHR" ? "JFK" : "LHR"),
  };
}

// ─── 3. Autonomous Document Architect ────────────────────────────────────────

export type DeliverableFormat = "executive-report" | "roadmap-csv" | "slide-deck";

export interface GeneratedDeliverable {
  format: DeliverableFormat;
  filename: string;
  mimeType: string;
  title: string;
  content: string;
  previewRows?: string[][];
}

export function buildAutonomousDeliverable(input: {
  format: DeliverableFormat;
  topic: string;
  contextNotes?: string;
}): GeneratedDeliverable {
  const cleanTopic = input.topic.trim() || "Strategic AI Operations Initiative";
  const slug = cleanTopic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "alamin-ai-deliverable";
  const dateIso = new Date().toISOString().slice(0, 10);
  const notes = input.contextNotes?.trim();

  if (input.format === "roadmap-csv") {
    const headers = [
      "Phase",
      "Workstream",
      "Deliverable",
      "Owner Role",
      "Target Window",
      "Governance Gate",
      "Status",
    ];
    const rows: string[][] = [
      [
        "Phase 1",
        `${cleanTopic} — Discovery & Baseline`,
        "Scope charter, KPI baseline & risk register",
        "Executive Lead",
        "Weeks 1–2",
        "Owner Scope Sign-off",
        "Ready",
      ],
      [
        "Phase 2",
        "Architecture & Data Readiness",
        "Schema mapping, RBAC matrix & provider verification",
        "Systems Architect",
        "Weeks 3–4",
        "Security & Privacy Check",
        "Planned",
      ],
      [
        "Phase 3",
        "Pilot Implementation",
        "Alamin AI workflow integration & sandbox validation",
        "AI Engineering",
        "Weeks 5–7",
        "Disposable Test Suite Pass",
        "Planned",
      ],
      [
        "Phase 4",
        "Operator Training & Controlled Rollout",
        "SOP handbook, audit telemetry & approval queue rehearsal",
        "Operations Manager",
        "Weeks 8–9",
        "Owner Release Approval",
        "Planned",
      ],
      [
        "Phase 5",
        "Post-Launch Optimization",
        "30-day ROI review, latency tuning & memory curation",
        "Analytics Lead",
        "Weeks 10–12",
        "Quarterly Executive Audit",
        "Scheduled",
      ],
    ];
    if (notes) {
      rows.push([
        "Notes",
        "Operator Context",
        notes.replace(/\s+/g, " ").slice(0, 240),
        "Operator",
        dateIso,
        "Informational",
        "Logged",
      ]);
    }

    const csvLines = [headers, ...rows].map((row) =>
      row.map((cell) => csvCell(cell)).join(",")
    );

    return {
      format: "roadmap-csv",
      filename: `${slug}-roadmap-${dateIso}.csv`,
      mimeType: "text/csv;charset=utf-8",
      title: `${cleanTopic} — Structured Execution Roadmap (.csv)`,
      content: csvLines.join("\r\n"),
      previewRows: [headers, ...rows],
    };
  }

  if (input.format === "slide-deck") {
    const content = `# ${cleanTopic}
**Prepared by Alamin AI Autonomous Document Architect** · ${dateIso}

---

## Slide 1 — Executive Vision & Objective
- **Initiative:** ${cleanTopic}
- **Core Outcome:** Convert strategic intent into measurable, auditable operational throughput.
- **Governance Principle:** AI proposes and drafts; authorized human operators review and approve external side effects.

---

## Slide 2 — Operational Architecture
- **Unified Command Layer:** Alamin AI Personal Intelligence OS (Safe Agent Execution Timeline, Encrypted Memory, Consent-Verified Meetings, Accountability, Remote MCP).
- **Multi-Provider Resilience:** Automatic failover across configured cloud and self-hosted LLM gateways.
- **Data Integrity:** Tenant-isolated records, AES-256-GCM encrypted provider secrets, and full audit trails.

---

## Slide 3 — Phased Delivery Milestones
1. **Weeks 1–2:** Baseline audit, stakeholder alignment, and KPI definition.
2. **Weeks 3–5:** Core workflow automation, knowledge indexing, and RBAC validation.
3. **Weeks 6–8:** Controlled pilot launch with human-in-the-loop approval gates.
4. **Weeks 9–12:** Scale-up, telemetry optimization, and executive ROI review.

---

## Slide 4 — Risk Controls & Next Decisions
- **Security & Compliance:** Zero unapproved outbound communications; strict SSRF and CSRF boundaries.
- **Immediate Action Items:**
  - Confirm priority KPIs and target timeline.
  - Assign workstream owners in the Command Center.
${notes ? `  - **Operator Context:** ${notes}` : ""}
`;
    return {
      format: "slide-deck",
      filename: `${slug}-deck-${dateIso}.md`,
      mimeType: "text/markdown;charset=utf-8",
      title: `${cleanTopic} — Executive Presentation Deck (.md)`,
      content,
    };
  }

  const content = `# Executive Brief: ${cleanTopic}

**Date:** ${dateIso}  
**Generated via:** Alamin AI Command Center (ALAMINN Canonical Agent Workspace)  
**Classification:** Internal Draft — Pending Human Review

---

## 1. Executive Summary
This brief outlines a structured execution framework for **${cleanTopic}**, designed for deployment across ALAMINN's web and VPS infrastructure with strict role-based access control, provider failover, and auditability.

${notes ? `### Operator Context & Inputs\n> ${notes}\n` : ""}
## 2. Strategic Pillars
1. **Operational Velocity:** Automate repetitive research, drafting, and triage while keeping high-impact decisions under owner control.
2. **Resilient Intelligence:** Route workloads across configured providers (UnoRouter, Gemini, Groq, OpenRouter, Ollama, and Grounded Local synthesis) with automatic rate-limit recovery.
3. **Verifiable Governance:** Bind outbound actions, publications, and external integrations to explicit approval records and immutable audit logs.

## 3. Recommended 30-60-90 Day Plan
| Horizon | Focus Area | Key Deliverable | Verification Metric |
| :--- | :--- | :--- | :--- |
| **Days 1–30** | Foundation & Knowledge Grounding | Curated reference documents, saved memories & baseline KPIs | 100% critical SOPs indexed |
| **Days 31–60** | Governed Workflow Execution | Automated draft generation for CRM, Higher Study & executive ops | Turnaround time reduced ≥40% |
| **Days 61–90** | Scale & Continuous Audit | Cross-channel insights, cost/latency tuning & quarterly governance review | Zero unapproved external actions |

## 4. Immediate Next Steps
- Review and refine the assumptions in this draft against live organizational metrics.
- Queue any follow-up content or research tasks in the **AI Assistant** or **Approvals** workspace.
`;

  return {
    format: "executive-report",
    filename: `${slug}-brief-${dateIso}.md`,
    mimeType: "text/markdown;charset=utf-8",
    title: `${cleanTopic} — Executive Strategy Brief (.md)`,
    content,
  };
}
