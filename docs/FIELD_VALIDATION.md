# Field validation protocol (Sat + Sun)

Goal: one honest accuracy number for the video and writeup.

## Spots (pick 6–8, mixed)
- 2 lawns south of hostels (should be sunny most of the day)
- 2 spots on the north side of tall buildings (should be shaded at noon)
- 2 "edge" spots where the model predicts a shadow edge passing between 14:00–16:00 (best test of timing)
- 1–2 balconies/rooftops you can scan with AR

Before going out: tap each spot on the map, note the predicted windows, and take a screenshot.

## Rounds
Visit every spot at **10:00, 12:00, 14:00, 15:30** (± 10 min). At each:
1. Open the **Field** tab (GPS on, wait for accuracy under 15 m).
2. Tap **Sunny now** or **Shady now**. Direct sun = a crisp shadow of your hand.
3. Take a photo with the time visible (phone camera timestamp).

For edge spots, wait for the shadow to cross and tap **Sun just arrived / Sun just left**. That gives the timing error in minutes.

## Report
Download the CSV from Field. In the writeup and video, show:
- **Agreement %** (sun/shade states), with N observations
- **Mean absolute timing error** for transitions (minutes)
- 2–3 failures and their cause (e.g. tree, estimated height), plus how the self-correction fixed them (before/after)

Report the real numbers even if they're imperfect. Judges trust a measured 85% more than an unmeasured "accurate".
