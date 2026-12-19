# ☀️ SunSpot: find your sun

**Hyperlocal winter sunlight intelligence, for any street on Earth.** Weather apps tell you the *city* is sunny. SunSpot tells you whether **your balcony, hostel lawn or rooftop** gets direct sun, when, and for how long. It also learns from you when it's wrong.

**Live app:** https://main.d2y3v5jq3ucq9s.amplifyapp.com · **Demo video:** _coming_ · **API:** https://2xh45dbfqf.execute-api.ap-south-1.amazonaws.com/health

Built by **team The Slayers** (Samiksha Mitra, Rupangkan Mazumdar) for **AWS Winter Hacks 2026** (WeMakeDevs × AWS Builder Center). Pilot campus: **IIT Guwahati**.

![SunSpot map](docs/img/map.png)

## The problem

In winter, days are short, fog sits until late morning, and dense buildings throw long shadows (the sun peaks at only ~40° in Guwahati in December). People in hostels and ground-floor rooms struggle to:

- dry clothes (damp laundry for days is a real winter complaint),
- find a warm, sunny spot to study or sit,
- plan time outdoors at all.

Weather apps forecast the sky over a city, not the light falling on one spot.

## What SunSpot does

| Feature | What it does |
|---|---|
| **Explore anywhere** | Search any city or use GPS (the map flies to you on first fix): worldwide 3D buildings from Overture Maps (PMTiles on Amazon S3) with OpenStreetMap fallback, hills from elevation data, weather and local time zone switch automatically. Hemisphere-aware (shortest day = Dec 21 or Jun 21). |
| **Which side & floor?** | Tap any building: a N/E/S/W × floor grid of winter sun hours for balconies, for flat-hunting or drying clothes. |
| **Live shadow map** | 3D campus with real-time building shadows. Scrub or play the day, pick any date (solstice included). |
| **Tap any spot** | Direct-sun windows, a 24h sun/shade ribbon, *why* sun is lost ("shadow of Lohit Hostel, 25 min"), and a fog/cloud-aware forecast. |
| **Clothes-drying score** | 0–100 from direct-sun minutes + humidity + wind (Open-Meteo). |
| **Balcony planner** | Pick ground / floor 1 / 2 / 3: the ray starts at your height. Every hostel has south- and north-side balconies modelled per floor; ask "Which side of Lohit is best to dry clothes?" |
| **Hills included** | Terrain horizon from a 4,026-point elevation grid (Copernicus DEM via Open-Meteo): the hills west and south of campus clip early-morning and late-afternoon sun. |
| **Share card** | One tap makes a 1080×1350 card ("My balcony: 3h 20m of sun") for WhatsApp/Instagram. |
| **AR Sun Path scan** | Point your phone at the skyline: today's sun arc is drawn over the camera view. Tap obstacle tops, or use **Auto skyline** (sky segmentation on the camera frame). Captures trees, hills and water tanks that no map has. Laptop fallback: sky editor. |
| **Self-correcting model** | Report "sunny / shady here". If the model disagrees, it works out which building is responsible and updates its height, and the map visibly corrects itself. If no building can explain it, it flags an unmapped obstacle (tree/hill) and suggests a scan. |
| **AI assistant** | *Strands Agents + Amazon Bedrock* with geometry tools: "Find a sunny spot to study 2–4 pm within 10 min", "When does my balcony get sun tomorrow? Remind me." Shows its tool trace. |
| **Smart alerts** | EventBridge Scheduler → Lambda → SNS: "Sun on your balcony in 10 min." |
| **Sun-hours heat map** | Hours of direct sun per 12 m cell for the whole campus, precomputed nightly by Lambda (or on-device). |
| **My Sun (daylight tracker)** | Strava-style: daily goal of direct-sun minutes, progress ring, streaks, sunlight energy (Wh/m²), week chart. Start a session outdoors and the engine + forecast check every minute whether you're really in the sun. Wellness only, not medical advice. |
| **One-tap check** | "Is your spot in direct sun right now? Yes / No" feeds the self-correcting model. |
| **Optional sign-in** | Amazon Cognito, email first, mobile optional. Syncs your sun log and goal via a JWT-protected /me API. The app works fully without an account. |
| **Field validation mode** | Log sunny/shady/"sun just arrived" at real spots. Live scorecard: agreement %, timing error in minutes, CSV export. |

## How it works

```mermaid
flowchart LR
  subgraph Client["React PWA (AWS Amplify Hosting)"]
    MAP["MapLibre 3D map<br/>shadow union, heat map"]
    AR["AR scan<br/>camera + orientation + sky segmentation"]
    ENG["TS shadow engine<br/>(100% parity with Lambda)"]
  end
  subgraph AWS
    API["API Gateway (HTTP)"]
    FN["Lambda: API<br/>sun / reports / spots / alerts"]
    AG["Lambda: Agent<br/>Strands Agents"]
    BR["Amazon Bedrock<br/>Nova Pro"]
    DDB[("DynamoDB<br/>heights, reports, spots, alerts")]
    S3[("S3<br/>heat maps")]
    PRE["Lambda: nightly precompute"]
    SCH["EventBridge Scheduler"]
    NOT["Lambda: notify"]
    SNS["SNS"]
    COG["Amazon Cognito<br/>optional sign-in"]
    ME["Lambda: me<br/>sun log sync (JWT)"]
    L["Lambda Layer:<br/>solar + ray-casting engine (numpy)"]
  end
  OM["Open-Meteo<br/>DNI, cloud, visibility"]
  OSM["OpenStreetMap footprints"]
  Client --> API --> FN --> DDB
  Client -.sign in.-> COG
  API --> ME --> DDB
  API --> AG --> BR
  AG --> DDB
  AG --> SCH
  FN --> SCH --> NOT --> SNS
  PRE --> S3 --> FN
  FN -.-> OM
  AG -.-> OM
  OSM -.build.-> L
  L -.-> FN & AG & PRE
```

**Core algorithm.** Solar position uses the SunCalc algorithm (~0.1° accuracy). Buildings are 2.5D prisms (footprint + height). A point at height *z* (balcony floor) is in direct sun iff the sun is above the terrain horizon at that azimuth and a ray toward the sun clears every building: at the first wall it crosses (distance *t*), the ray height *z + t·tan(altitude)* must exceed the roof. The terrain horizon is the max of atan(Δh/d) over a DEM march out to 9 km, every 5° of azimuth. Shadows on the map are the union of each footprint swept along the shadow vector. **Real sun** additionally requires direct normal irradiance ≥ 120 W/m² (the WMO sunshine definition), so fog and cloud remove minutes.

**Self-correction.** On a disagreement report, the responsible building's height moves toward the value that would make the observation true: *h ← h + 0.7·(target − h)*, but only for physically plausible errors (otherwise the obstacle is classed as unmapped). Learned heights live in DynamoDB and feed every later prediction and the nightly heat map.

**Same engine twice.** The engine runs in Python (Lambda layer) and TypeScript (browser, offline). A parity test checks 500 random campus points × times × floor heights, with terrain: **100% identical verdicts, sun angle within 0.01°**.

## AWS services used

| Service | Role |
|---|---|
| **Strands Agents** (AWS open source) | Agent loop with 6 tools: sun windows, spot ranking, balcony comparison, weather, saved spots, alert scheduling |
| **Amazon Bedrock** (Nova Pro, configurable) | LLM behind the agent |
| **AWS SAM** (AWS open source) | Whole backend as IaC, one-command deploy |
| **AWS Lambda** (×5) + **2 Layers** | API, agent, user data (/me), notify, nightly precompute; shared numpy engine layer + agent deps layer |
| **Amazon Cognito** | Optional email sign-in (mobile optional); JWT authorizer on /me routes |
| **Amazon API Gateway** (HTTP API) | REST endpoints + CORS + Cognito JWT authorizer |
| **Amazon DynamoDB** | Single-table: learned heights, reports, spots, alerts (TTL), signed-in users' sun sessions |
| **Amazon S3** | Precomputed sun-hours heat maps (lifecycle 14 days) |
| **Amazon EventBridge Scheduler** | One-time "sun is coming" alerts + nightly cron |
| **Amazon SNS** | Alert delivery (email; extendable to SMS/push) |
| **AWS Amplify Hosting** | PWA hosting over HTTPS (required for camera + sensors) |
| **AWS X-Ray / CloudWatch** | Tracing + structured metric logs |

**Cost estimate (1,000 active users/month):** Lambda, API Gateway, DynamoDB, S3, SNS and EventBridge all stay in or near the free tier (< $2). Bedrock Nova Pro at ~15k tokens per question costs roughly 1–2 ¢/question, so ~$15 for 1,000 questions. Amplify hosting is about $1. **Total ≈ $20/month**, well within the team's $225 credits. (Approximate. Check current Bedrock pricing.)

## Run it

**Frontend only (demo mode, fully on-device):**
```bash
cd frontend && npm ci && npm run dev
```
Everything except the Bedrock agent and server alerts works offline. The assistant falls back to an on-device planner with the same tools.

**Full AWS deploy:** see [docs/DEPLOY.md](docs/DEPLOY.md) (≈15 min).

**Tests:**
```bash
cd backend && python3 -m pytest -q tests     # engine, shadows, self-correction, heat map
cd frontend && npx vitest run                # TS engine + Python parity
```

## Data and honesty

- Building footprints: © OpenStreetMap contributors (ODbL), 45 IITG buildings (+ Dhansiri and Married Scholars hostels from OSM outlines). Heights: named buildings are ground + 3 floors (team-reported, 14.7 m); 13 small unnamed ones are **estimated** and flagged in the UI. The self-correction loop and field validation exist because heights are approximate. Missing buildings (Core 1–4, KV School, ...) are being pinned by the team.
- Terrain: Copernicus DEM GLO-90 via the Open-Meteo Elevation API (~220 m grid). Trees and small structures are captured per spot by the AR scan.
- Weather: Open-Meteo (no key).
- Vitamin D: SunSpot gives general awareness only. No diagnosis, dosing or medical claims.

## Credits and licences

| Used | Licence |
|---|---|
| OpenStreetMap data (buildings, places) | ODbL 1.0, © OpenStreetMap contributors |
| Overture Maps buildings (PMTiles on Amazon S3) | ODbL / CDLA-Permissive-2.0, © Overture Maps Foundation |
| Open-Meteo weather + elevation API (Copernicus DEM GLO-90) | CC BY 4.0 |
| OpenFreeMap / CARTO basemap tiles | © OpenMapTiles, © CARTO |
| MapLibre GL JS | BSD-3-Clause |
| SunCalc algorithm (solar position) | BSD-2-Clause, Vladimir Agafonkin |
| polygon-clipping, pmtiles, amazon-cognito-identity-js | MIT / BSD / Apache-2.0 |
| Strands Agents SDK, AWS SAM | Apache-2.0 |

## AI tools used

Built with help from **Claude (Anthropic)** as a coding assistant for code generation, debugging and documentation. All design decisions, testing on real devices and field checks were done by the team.

## Repo map

```
frontend/   React + Vite PWA (MapLibre, TS shadow engine, AR scan, chat, field mode)
backend/    AWS SAM app: template.yaml, engine layer (Python), 4 Lambda functions, tests
scripts/    fetch_osm.py (any campus/bbox), build_data.py (heights + spots)
data/raw/   OSM extract for IIT Guwahati
docs/       DEPLOY, WRITEUP, VIDEO_SCRIPT, FIELD_VALIDATION, SURVEY
```

## Roadmap

Sunny walking routes · rooftop-solar placement scoring · Google Open Buildings 2.5D heights where OSM lacks them · elderly-care sun reminders · Hindi/Assamese voice via Amazon Polly.
