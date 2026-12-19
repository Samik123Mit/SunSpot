# SunSpot: hyperlocal winter sunlight intelligence

**Team:** The Slayers (Samiksha Mitra, Rupangkan Mazumdar) · **Live demo:** https://main.d2y3v5jq3ucq9s.amplifyapp.com · **Video:** <link> · **Repo:** https://github.com/Samik123Mit/SunSpot

## Inspiration
Winter at IIT Guwahati means a sun that peaks at ~40°, fog until late morning, and four-storey hostels casting 50 m shadows by mid-afternoon. Clothes stay damp, ground-floor rooms stay cold, and nobody knows which lawn still has sun at 3 PM. Weather apps forecast the city, not the light at one spot. *(Add the real survey stats here: N responses, collected Dec 18–20.)*

## What it does
- **Works anywhere:** search any city or use GPS; OpenStreetMap buildings, elevation and local weather load live. IIT Guwahati is the field-validated pilot.
- **Which side & floor?** tap any building for a N/E/S/W × floor winter-sun grid
- **3D shadow map** of campus with a time slider, any date, and a nightly **sun-hours heat map**
- **Balcony planner:** pick your floor; every hostel's south vs north balconies compared ("which side dries clothes?")
- **Hills included** from elevation data
- **Tap any spot:** direct-sun windows, the reason sun is lost ("shadow of Lohit Hostel"), fog/cloud-aware forecast, **clothes-drying score**
- **AR Sun Path scan:** the sun's arc over the live camera; tap or auto-detect the skyline to capture trees and hills that no map has
- **Self-correcting model:** "sunny/shady here" reports update the responsible building's height and the map fixes itself
- **AI assistant** (Strands Agents + Bedrock) that plans sunny study spots and schedules alerts
- **Field validation mode** with a live accuracy scorecard

## How we built it
- **Geometry engine:** SunCalc solar position + 2.5D ray casting (first wall crossing vs ray height). Sunshine requires DNI ≥ 120 W/m² (WMO). Written in Python (Lambda layer, numpy-vectorised heat map) and TypeScript (browser, offline). A parity test over 500 random points gives 100% identical verdicts.
- **AWS:** SAM IaC; API Gateway HTTP API; 4 Lambdas (API, Strands agent, EventBridge-triggered notify, nightly precompute); DynamoDB single-table (learned heights, reports, spots, alerts with TTL); S3 heat maps; EventBridge Scheduler for one-time alerts; SNS delivery; Amplify Hosting; X-Ray tracing.
- **Agent:** 6 tools (sun windows, spot ranking, balcony comparison, weather outlook, saved spots, schedule alert); trace shown in the UI; deterministic fallback so the demo never dead-ends.
- **AR:** getUserMedia + DeviceOrientation, pinhole projection with a heading/pitch basis, "align to sun" compass calibration, sky segmentation by colour distance to a reference sky sample.
- **Data:** OpenStreetMap footprints (43 buildings); heights from `building:levels` where available, otherwise estimated and refined online.

## Accuracy (field validation, Dec 19–20)
*(Fill in from the Field tab CSV.)* N observations at M spots · agreement X% · mean timing error ±Y min · main failure: trees/terrain → solved per spot by AR scan.

## Challenges
- Building heights: most aren't in OSM. Rather than pretend, we flag estimates and built a correction loop that learns from reports.
- Phone compasses drift: we added a one-tap "align to sun" calibration.
- Keeping one engine identical in two languages: solved with a cross-language parity test.

## What's next
Sunny walking routes, rooftop-solar placement scoring, any Indian city via Google Open Buildings 2.5D heights, terrain from DEMs, and voice alerts in Hindi/Assamese via Amazon Polly.

## Built with
Strands Agents · Amazon Bedrock · AWS SAM · AWS Lambda · Amazon API Gateway · Amazon DynamoDB · Amazon S3 · Amazon EventBridge Scheduler · Amazon SNS · AWS Amplify · React · MapLibre GL · OpenStreetMap · Open-Meteo

## AI tools used
Claude (Anthropic) as a coding assistant for code, debugging and docs. Design decisions, device testing and field checks by the team.

## Credits
OpenStreetMap (ODbL), Overture Maps (ODbL/CDLA), Open-Meteo (CC BY 4.0), MapLibre GL (BSD-3), SunCalc (BSD-2), Strands Agents and AWS SAM (Apache-2.0). Full list in README.
