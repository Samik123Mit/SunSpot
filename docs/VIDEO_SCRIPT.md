# Demo video script (2:50 max)

Record the phone with a screen recorder plus one handheld shot of the phone in use outdoors. Laptop parts: OBS at 1080p. Voiceover recorded separately, calm and fast.

| Time | Shot | Voiceover |
|---|---|---|
| 0:00–0:12 | Close-up: damp clothes on a shaded hostel balcony, then a student shivering on the north side of a building while the lawn opposite is sunlit | "It's December at IIT Guwahati. The sun peaks at just 40 degrees, fog eats the morning, and our clothes stay damp for days." |
| 0:12–0:22 | Weather app saying "Sunny" next to the shaded balcony | "Weather apps say the city is sunny. They can't tell you whether *your* balcony is." |
| 0:22–0:28 | SunSpot logo, map loads in 3D | "SunSpot is hyperlocal sunlight intelligence, built on AWS." |
| 0:28–0:50 | Press Play: shadows sweep across campus. Switch to Dec 21. Toggle **Sun hours** heat map | "Every building is ray-cast against the sun's exact position. Here's the whole day... and here are direct-sun hours for every 12-metre patch of campus, computed nightly by Lambda." |
| 0:50–1:10 | Tap a lawn: ribbon, windows, "shadow of Lohit Hostel 25 min", drying score | "Tap any spot: when it gets sun, why it loses it, and a clothes-drying score from fog, humidity and wind forecasts." |
| 1:10–1:40 | **Outdoors, real phone:** AR scan of a balcony, sun arc over the camera, tap Auto skyline, result "11:20–2:40", Save | "Maps can't see trees or hills. So scan the sky: SunSpot draws today's sun path on your camera, detects the skyline, and tells you exactly when this balcony gets sun." |
| 1:40–2:00 | Ask tab: "Find me a sunny spot to study 2 to 4 pm within 10 min" → answer + tool trace + Show on map; then "Remind me before the sun hits my balcony" → phone buzzes | "Our Strands agent on Amazon Bedrock calls the geometry engine as tools, ranks spots by sun minutes and walking time, and schedules an EventBridge alert." |
| 2:00–2:25 | Field tab: report "Sunny here" at a spot the model got wrong → building flashes, height 14.7 → 11.2 m, shadow shrinks. Scorecard: N obs, agreement %, ±X min | "And it learns. When we report what we see, it figures out which building it got wrong and corrects its height. We validated at N campus spots: X% agreement, ±Y minutes timing error." *(use your real numbers)* |
| 2:25–2:40 | Architecture diagram from README | "Strands Agents and SAM, Lambda, API Gateway, DynamoDB, S3, EventBridge Scheduler, SNS and Amplify. About $20 a month for a thousand users." |
| 2:40–2:50 | Map zooms out, tagline | "Pilot campus today, any city with building data tomorrow. SunSpot: find your sun." |

**Tips:** captions on (judges watch muted), no intro slides, real footage beats mockups, keep every shot under 8 s, export 1080p.
