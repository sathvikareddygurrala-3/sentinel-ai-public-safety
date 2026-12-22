# Sentinel AI — AI-Powered Multimodal Public Safety and Emergency Detection System

**Detect Early. Alert Smartly. Protect Lives.**

Sentinel AI is a full-stack emergency operations platform. It combines audio, video/image, text, location and IoT sensor signals into one incident picture. A correlation engine merges nearby signals that arrive in the same time window. Each signal keeps its own confidence, and the combined risk score is calculated and explained separately.

> **Simulation notice**
> This build is a demonstration platform. All AI detection modules use explainable **rule-based fallbacks**, not validated machine-learning models. Sensors can be simulated, and notifications are **simulated test records** shown in-app only. The platform **never** calls or alerts real emergency services automatically. A human must verify every incident before any simulated dispatch is recorded.

---

## 1. Project Overview

- **Multimodal detection**: text reports, audio uploads, video/image uploads, a simulated camera/audio wall and ESP32-style IoT sensors.
- **Correlation engine**: merges signals from the same place and time (default: 180 s, 300 m) into one incident.
- **Human verification**: responders and administrators verify, reject or mark incidents as false alarms. AI never escalates on its own.
- **Role-based access**: Citizen, Police Officer, Emergency Response Team, Administrator.
- **Citizen services**: one-tap SOS with a cancel window, silent SOS with trusted contacts, community hazard reports, safe-route / nearby service information and an emergency map.
- **Responder workflows**: live dashboard, incident queue, incident detail with risk breakdown and timeline, evidence vault, status updates and response-time tracking.
- **IoT network**: optional MQTT bridge for real ESP32 devices and a built-in simulator for realistic demo data.
- **Analytics**: incident trends, category/risk/status charts, response-time metrics, feedback summary and privacy-protected heat cells.
- **Administration**: alert rules, notification templates, users and roles, emergency contact directory and audit logs.
- **Demo Lab**: eight one-click scenarios that create clearly labelled simulated data.

## 2. Technology Stack

| Layer | Tools |
|---|---|
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS 3, React Router 6, Leaflet, Recharts, Lucide icons |
| Backend | Node.js (ES modules), Express 4, `ws` WebSocket server, `multer` for uploads, `helmet`, `cors` |
| Database | SQLite through the Node.js built-in `node:sqlite` module (`DatabaseSync`) — no native build step |
| Auth | JWT bearer tokens + bcrypt password hashing, role-based middleware |
| Realtime | WebSocket at `/ws?token=<jwt>`; REST polling as a safety net |
| IoT | HTTP telemetry endpoint and optional MQTT bridge (`mqtt` package) |
| Maps | OpenStreetMap tiles via Leaflet; nearby facilities from OpenStreetMap Overpass API with a configured fallback |

Node.js **22.5 or newer** is required for `node:sqlite`. This build was tested on Node 26.

## 3. Project Architecture

```
.
├── index.html
├── package.json
├── vite.config.ts             # Vite dev server on 5173, proxies /api and /ws to 4000
├── tailwind.config.js
├── .env.example
├── data/                      # SQLite database file (sentinel.db) is created here
├── server/
│   ├── index.js               # Express app, REST routes, static serving of dist/, startup
│   ├── db.js                  # SQLite connection, schema, helpers
│   ├── config.js              # Role definitions, default config, validation
│   ├── scoring.js             # Risk scoring, thresholds, service mapping, distance helpers
│   ├── ai.js                  # Rule-based text/audio/video engines and sample presets
│   ├── correlation.js         # Signal ingestion, incident creation/merge, queries
│   ├── notifications.js       # Simulated dispatch and trusted-contact notifications
│   ├── sensors.js             # Device registry, telemetry ingestion, simulator
│   ├── mqttBridge.js          # Optional MQTT → telemetry bridge
│   ├── realtime.js            # WebSocket hub with role/owner filtering
│   ├── auth.js                # JWT/bcrypt middleware, audit helper
│   ├── seed.js                # Demo users, incidents, sensors, contacts
│   └── uploads/               # Private upload storage (served only through authenticated routes)
└── src/
    ├── main.tsx, App.tsx      # React entry, providers, lazy routes, role gates
    ├── index.css              # Tailwind layers and design tokens
    ├── context/AppProviders.tsx # Auth, toast and realtime providers
    ├── components/            # Layout, MapView, IncidentRow, reusable UI pieces
    ├── lib/                   # API client, types, constants, utilities, browser helpers
    └── pages/                 # Landing, Auth, Citizen, Detection, Dashboard, EmergencyMap,
                               # Sensors, Incidents, IncidentDetail, Responder, Analytics,
                               # Settings, DemoLab
```

### Request flow

1. A signal arrives from a text report, audio/video upload, simulated sample, SOS or sensor.
2. The matching rule-based module produces category, confidence and explanation.
3. `correlation.js` looks for an open incident within the configured time window and distance.
4. If a match exists, the signal is merged into that incident. Otherwise a new pending incident is created.
5. Combined risk is recomputed from all signals using source weights and rule adjustments. The breakdown is stored with the incident.
6. WebSocket events (`incident:new`, `incident:update`, `notification:new`, `sensor:update`, `sensor:status`, `community:new`) refresh every open dashboard.
7. A human verifies the incident. Verification creates **simulated test notifications** for the suggested services. The responder then acknowledges, starts and resolves the incident with notes.

### Database tables (main)

`users`, `roles`, `incidents`, `signals`, `incident_history`, `uploads`, `evidence`, `feedback`, `notifications`, `sensor_devices`, `sensor_readings`, `sensor_events`, `emergency_contacts`, `trusted_contacts`, `community_reports`, `analyses`, `text_reports`, `location_records`, `audit_logs`, `alert_config`. See `server/db.js` for the full schema.

## 4. Installation

Requirements: Node.js 22.5+ (tested on 26), npm.

```bash
npm install
cp .env.example .env      # optional; defaults work for local development
npm run seed              # optional: reset the database to the demo seed
```

`npm run seed` recreates the demo database. The server also seeds automatically on first start if the database is empty.

## 5. Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Backend port. In this environment a `PORT` value may already be set by the shell; start explicitly with `PORT=4000` if needed. |
| `JWT_SECRET` | development default | Signing secret for login tokens. **Set a long random value in any shared environment.** |
| `DB_PATH` | `./data/sentinel.db` | SQLite database file location. |
| `RETENTION_DAYS` | `30` | Retention reference for non-evidence uploads (retention values in Admin Settings drive cleanup). |
| `MQTT_URL` | unset | Enables the optional MQTT bridge, e.g. `mqtt://broker.example.com:1883`. |
| `MQTT_USERNAME`, `MQTT_PASSWORD` | unset | Optional MQTT credentials. |
| `MQTT_TOPIC` | `sentinel/+/telemetry` | Subscription topic. The device key is the second topic segment. |
| `OVERPASS_URL` | public Overpass API | Optional override for nearby facility lookup. |
| `SIMULATION_MODE` | `true` | Kept on. Notifications stay simulated. |

## 6. How to Start Frontend and Backend

### Production-style (one server)

```bash
npm run build          # type check + build the React client into dist/
PORT=4000 npm start    # serves API, WebSocket and the built frontend at http://127.0.0.1:4000
```

Open `http://127.0.0.1:4000`.

### Development (hot reload)

```bash
PORT=4000 npm run dev
```

This starts the backend on `127.0.0.1:4000` and Vite on `127.0.0.1:5173` with proxies for `/api` and `/ws`. Open `http://127.0.0.1:5173`.

If port 4000 is busy, stop the other process first. The frontend expects the backend on 4000 in both modes.

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | Backend + Vite dev server together |
| `npm run server` | Backend only |
| `npm run client` | Vite dev server only |
| `npm run build` | Type check (`tsc --noEmit`) and production build |
| `npm start` | Backend serving the built client |
| `npm run seed` | Reset database to demo seed data |

## 7. Demo Login Credentials

| Role | Name | Email | Password | Home page |
|---|---|---|---|---|
| Administrator | Maya Sharma | `admin@sentinel.demo` | `Admin@123` | `/dashboard` |
| Police Officer | Arjun Verma | `police@sentinel.demo` | `Police@123` | `/responder` |
| Emergency Response Team | Dr. Nisha Rao | `responder@sentinel.demo` | `Responder@123` | `/responder` |
| Citizen | Rohan Mehta | `citizen@sentinel.demo` | `Citizen@123` | `/citizen` |
| Citizen (second demo user) | Priya Nair | `priya@sentinel.demo` | `Citizen@123` | `/citizen` |

The sign-in page also has buttons that fill these demo credentials. New citizens can register from `/register`.

### What each role can do

- **Citizen**: SOS (normal and silent), trusted contacts, hazard reports, text/audio/video detection, public map, own incidents.
- **Police / Response Team**: dashboard, incident list and detail, verify/reject/false-alarm, acknowledge/start/resolve, evidence, sensors, analytics, demo scenarios, responder desk, detection, map.
- **Administrator**: everything above plus settings, users and roles, emergency contacts, alert rules, templates, sensor registration, audit logs and incident feedback.

## 8. How to Run the 8 Demo Scenarios

Sign in as **admin**, **police** or **responder**. Open **Demo Scenarios** (`/demo`) in the sidebar. Run a single scenario or press **Run all 8 scenarios**. Every scenario writes simulated data to the real database and shows each step plus the resulting incident.

You can also call the API directly:

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@sentinel.demo","password":"Admin@123"}' | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).token))")

curl -X POST http://127.0.0.1:4000/api/demo/scenarios/road_accident \
  -H "Authorization: Bearer $TOKEN"
```

| # | Key | Title | What happens |
|---|---|---|---|
| 1 | `road_accident` | Road Accident | Simulated impact sensor + simulated traffic-camera event at MG Road Junction merge into one Critical accident incident (pending verification). |
| 2 | `physical_fight` | Possible Physical Fight | Simulated shouting audio + simulated camera fight event at Bus Stop, Sector 7 merge into one High violence incident (pending verification). |
| 3 | `fire_detection` | Fire Detection | Simulated smoke sensor at City Market Building crosses its threshold and creates a fire incident (pending verification). |
| 4 | `medical_sos` | Medical Emergency (SOS) | Demo citizen SOS at Hitech City Metro Station is confirmed; verified and dispatched with simulated medical test notifications. |
| 5 | `crowd_panic` | Crowd Panic | Simulated camera event at City Center Plaza creates a High crowd-surge review alert. |
| 6 | `gas_leak` | Gas Leakage | Simulated gas sensor at Industrial Estate Sector 4 creates a High gas-leak incident mapped to fire and police response. |
| 7 | `silent_sos` | Silent Emergency | Demo citizen silent SOS at Lakeview Apartments; verified immediately, hidden from the public map, simulated police dispatch and trusted-contact alerts recorded. |
| 8 | `multi_signal` | Multiple Signal Correlation | Simulated audio, video and impact sensor at Riverside Market, Gate 2 merge into one incident with 3 independent source types and Critical combined risk. |

After a run, check: the incident detail risk breakdown, the responder desk, the notification bell, the live dashboard and the map. The test suite in this repository confirmed all 8 scenarios, SOS cancel/confirm, incident workflow, sensors and WebSocket events.

> Demo scenarios **add** incidents to the database. Run `npm run seed` to reset to clean seed data.

## 9. ESP32 and MQTT Integration

### Register a device

1. Sign in as **admin** and open **Sensor Monitoring** (`/sensors`).
2. Press **Add device**. Leave **Simulated device** unchecked for real hardware.
3. After registration the device key is shown once. Copy it. Administrators can see it again on the device page.

### HTTP telemetry (works without MQTT)

Send JSON to `POST /api/iot/telemetry` with the header `X-Device-Key: <device key>`.

```bash
curl -X POST http://127.0.0.1:4000/api/iot/telemetry \
  -H "Content-Type: application/json" \
  -H "X-Device-Key: YOUR_DEVICE_KEY" \
  -d '{"accelerometer":{"x":0.02,"y":0.01,"z":0.99},"gyro":{"x":0,"y":0,"z":0},"vibration":0.1,"smoke_ppm":40,"gas_ppm":30,"temperature":29,"latitude":17.4125,"longitude":78.4712,"panic":0}'
```

Accepted fields (send at least one): `accelerometer` (`x`, `y`, `z`), `gyro` (`x`, `y`, `z`), `accelerometer_x/y/z`, `gyro_x/y/z`, `vibration` or `vibration_level`, `smoke_ppm` or `smoke`, `gas_ppm` or `gas`, `temperature` or `temperature_c`, `latitude`/`longitude` or `lat`/`lng`, `panic`.

- Readings that cross the device thresholds create a signal and an incident marked as hardware input (`isSimulated: false`).
- A hardware device shows `online` after its first reading and turns `offline` after 60 seconds with no telemetry.
- Thresholds can be changed by an admin on the device page.

Example ESP32 sketch outline (Arduino ESP32):

```cpp
#include <WiFi.h>
#include <HTTPClient.h>

const char* SSID = "YOUR_WIFI";
const char* PASS = "YOUR_PASSWORD";
const char* URL  = "http://YOUR_SERVER_IP:4000/api/iot/telemetry";
const char* KEY  = "YOUR_DEVICE_KEY";

void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) delay(500);
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(URL);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Key", KEY);
    // Replace with real sensor readings (MPU6050, MQ-2, MQ-135, temperature, panic button ...)
    String body = "{\"accelerometer\":{\"x\":0.02,\"y\":0.01,\"z\":0.99},\"vibration\":0.1,\"smoke_ppm\":40,\"gas_ppm\":30,\"temperature\":29}";
    int code = http.POST(body);
    Serial.println(code);
    http.end();
  }
  delay(5000);
}
```

### Optional MQTT bridge

Set these variables before starting the server, then restart it:

```
MQTT_URL=mqtt://broker.example.com:1883
MQTT_USERNAME=optional-user
MQTT_PASSWORD=optional-password
MQTT_TOPIC=sentinel/+/telemetry
```

Publish a JSON payload (same fields as HTTP) to `sentinel/<deviceKey>/telemetry`. The bridge looks up the device by key and stores the reading as hardware data. If `MQTT_URL` is unset, the bridge stays off.

### Simulated devices

Simulated devices are marked **Simulated data** and send baseline readings every 6 seconds. On the device page you can press **Impact**, **Vibration**, **Smoke**, **Gas**, **Panic** or **Normal reading** to trigger a simulated event. No physical device is needed for the demo.

## 10. API Reference (summary)

All `/api/*` routes except `/api/health`, `/api/auth/register`, `/api/auth/login` and `/api/iot/telemetry` require `Authorization: Bearer <token>`.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| Incidents | `GET /api/incidents` (filters: `q`, `category`, `risk`, `status`, `verification`, `from`, `to`, `mine`, `assigned=me`, `scope=map`), `GET /api/incidents/:id`, `PATCH /api/incidents/:id/verify`, `PATCH /api/incidents/:id/status`, `POST /api/incidents/:id/feedback`, `POST /api/incidents/:id/evidence` |
| Evidence | `GET /api/evidence/:id/download`, `GET /api/uploads/:id/download` (authenticated) |
| Analysis | `POST /api/analysis/text`, `POST /api/analysis/audio`, `POST /api/analysis/video`, `POST /api/analysis/sample`, `GET /api/analyses` |
| SOS | `POST /api/sos`, `POST /api/sos/:id/confirm`, `POST /api/sos/:id/cancel` |
| Sensors | `GET /api/sensors`, `GET /api/sensors/:id`, `POST /api/sensors`, `PATCH /api/sensors/:id`, `POST /api/sensors/:id/simulate`, `GET /api/sensors/:id/readings`, `GET /api/sensors/:id/events`, `POST /api/iot/telemetry` |
| Citizen | `GET/POST/DELETE /api/trusted-contacts`, `GET/POST /api/community-reports`, `PATCH /api/community-reports/:id` |
| Places | `GET /api/contacts`, `POST/PATCH/DELETE /api/contacts`, `GET /api/facilities/nearby?lat=&lng=&radius=` |
| Alerts | `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all` |
| Analytics / admin | `GET /api/analytics/overview`, `GET /api/audit-logs`, `GET/PUT /api/config`, `GET/POST/PATCH /api/users`, `GET /api/roles` |
| Demo | `GET /api/demo/scenarios`, `POST /api/demo/scenarios/:key` |

## 11. Scoring, Correlation and Safety Rules

- **Source weights** (tunable in Admin Settings): audio 0.80, video 0.85, sensor 0.90, text 0.70, SOS 0.95.
- **Risk bands**: critical ≥ 88, high ≥ 65, medium ≥ 40 (else low).
- **Combined risk** is a weighted, rule-adjusted score. It is shown separately from each signal's confidence. Example rules: corroboration from multiple independent source types raises the score; conflicting or weak evidence lowers it.
- **Correlation window**: 180 seconds and 300 metres by default. Both are tunable.
- **SOS**: a short cancellation window (default 10 seconds) opens first. The user can confirm immediately or cancel. If the timer ends without a cancel, the SOS is auto-confirmed. Silent SOS is verified but kept off the public map; trusted-contact alerts are recorded as simulated.
- **Human control**: AI signals stay `pending_verification` until a responder or admin verifies them. Reject and false-alarm actions close the incident without any dispatch.
- **No automatic external alerts**: templates, dispatch records and trusted-contact messages are simulated. SMS, email, voice and messaging providers are permanently off in this build.
- **Privacy**: no facial recognition; uploads are stored with random file names and served only through authenticated download; heat cells aggregate incidents into approximate 1.1 km areas; browser location is read only after an explicit user action.

## 12. Verification Performed

- `npm run build` (`tsc --noEmit` + `vite build`) passes.
- API integration checks (67 checks) passed: login for all four roles, all 8 demo scenarios, SOS create/cancel/confirm, silent SOS privacy, text/sample analysis, incident verify → acknowledge → in-progress → resolve, admin feedback, sensor list/simulation, analytics, notifications, config read/write, users/roles, audit logs, contacts, nearby facilities, role restrictions, WebSocket events and serving of all frontend routes.
- Media checks (13 checks) passed: audio upload, video/image upload, unsupported type rejection, evidence upload + authenticated download, ESP32 telemetry accept/reject rules.
- UI pages were exercised against the live backend. Pages that need a browser-only feature (browser GPS prompt, map tile loading, clipboard copy, browser notifications) depend on browser permissions and the network.

## 13. Limitations

- Detection is rule-based and explainable; it is **not** a trained AI model and must not be used for real safety decisions.
- Uploaded audio/video is not truly "understood" in this build. Use the simulated sample wall to test specific categories.
- Nearby facilities use the public OpenStreetMap Overpass API when reachable; otherwise the configured fallback contacts are used.
- Map tiles load from OpenStreetMap and need internet access.
- The database is SQLite, suitable for a single-server demo, not for multi-instance production use.
## 🌐 Live Demo

**Project Name:** Sentinel AI – Public Safety and Emergency Detection System

**Live Website:** https://sentinel-ai-public-safety.onrender.com

**GitHub Repository:** https://github.com/sathvikareddygurrala-3/sentinel-ai-public-safety

### 🚀 Deployment
The application is deployed using Render.

### ⚠️ Disclaimer
This is a demonstration platform. Emergency detections and notifications are simulated and should not be used as a replacement for real emergency services.
