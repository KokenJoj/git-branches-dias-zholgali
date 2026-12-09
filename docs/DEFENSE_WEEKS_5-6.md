# Defense cheat sheet — weeks 5–6

Same format as [DEFENSE_WEEKS_1-4.md](DEFENSE_WEEKS_1-4.md): what to show, then answers to the likely questions. Weeks 1–4 are checked again at every defense, so keep that sheet open too.

Before the defense:
- Install the latest APK (GitHub → Releases → `latest-apk` → `GreenWeekend.apk`), sign in, check Home says "Live".
- Open the Firebase console → Firestore → `greenhouses` → your uid. Set normal values: `metrics.soilMoisture` 42, `metrics.airTempC` 24, `mode` "auto".
- Settings → Notifications on (Android asks for permission once).

Owners: **Dias** — automation and modes (M4), APK; **Adelya** — Firestore data, rules, offline cache (M8); **Gaukhar** — charts (M6), Plant Guide, docs; **David** — alert and settings screens, design (M5, M7 UI).

---

## Week 5 — Automation, alerts, history (M4–M8)

**Show (the five defense steps)**

| # | Do | Expected on the phone |
|---|---|---|
| 1 | Controls → **Automatic**. Instructor sets `metrics.soilMoisture = 20` in the console. | In 1–2 s: "Irrigation · On, Controlled by Automatic", alert "Soil is dry: 20 %", notice "Automatic watering is on". Console: `devices.irrigation` became `true` by itself. Then set soil to 46 → irrigation turns off by itself. |
| 2 | Instructor sets `metrics.airTempC = 45`. | Red banner on Home "Too hot: air is 45.0 °C", pop-up at the top and an Android notification; vents open by themselves. Tap → opens the temperature screen. When set back to 24 the alert moves to "Resolved". |
| 3 | History → **Day · 24 h** / **Week · 7 days**. | 4 charts (temperature, soil, humidity, light) with axes, units and dashed limit lines; caption "24 hourly readings · last 24 hours" / "168 hourly readings · last 7 days". °F if the unit is °F. |
| 4 | Settings → soil "Start below" 30 → **50**, "Stop at" **60** → Save. Soil in the console is 42. | "✓ Saved … Automatic uses the new limits now." Irrigation turns on at once because 42 < 50 — no restart. Put 30/45 back afterwards. |
| 5 | Turn off Wi-Fi and mobile data. Then turn them on. | "No internet connection · showing data from …", Home says "Not live · last synced …", device switches are paused. When back: "Back online · live data again", values are live again. |

**Questions**

- *Where in the code is the automatic rule checked?*
  `app/src/lib/automation.ts` → `evaluateRules()`. It is called through `runEngine()` from `runEngineFor()` in `app/src/store/useStore.ts`, and that runs on **every Firestore snapshot** (`applySnapshot`) — so also when the instructor edits the console — and every 30 s for the watering schedule. Rule: soil < `minSoil` → irrigation on; soil ≥ `maxSoil` → off; between them it keeps its state (no on/off flicker). Air > `maxTempC` → vents open; they close at `maxTempC − 4 °C`.
- *Why doesn't the app write in a loop when it reacts to its own write?*
  It writes only fields that actually change (`devices.irrigation`, `alerts`). The snapshot caused by our own write gives the same result, so nothing is written again.
- *What happens if the user sets a threshold of −50 %?*
  Three layers: (1) the Settings form checks every field with `validateThresholdDraft()` in `app/src/lib/thresholds.ts` → red message "Soil moisture can't be negative. Use 0–100 %." and "Nothing was saved"; also "Stop watering must be higher than start watering", min < max, temperatures −20…60 °C. (2) `firestore.rules` → `validThresholds()` rejects such a write on the server (PERMISSION_DENIED), even from a modified app. (3) If someone types −50 directly in the console, `sanitizeThresholds()` ignores it and uses safe defaults, and Settings shows "Saved limits were not valid".
- *How does the app notice that the internet is back?*
  The `@capacitor/network` plugin sends a `networkStatusChange` event (in a browser: the `online`/`offline` events) → `setOnline(true)` in the store → the green "Back online" banner. Firestore reconnects by itself, sends a fresh snapshot (no longer `fromCache`), uploads queued writes, and automation runs again on the fresh data.
- *What does the app show offline?*
  The last data from the Firestore offline cache with "last synced …", so old values are never shown as current. Controls are disabled so nothing is switched by mistake. Automation pauses until live data returns.
- *How do you avoid duplicate alerts?*
  `syncAlerts()` keeps one active alert per key (`heat`, `dry`, …). If the condition is still true nothing new is added; when the value is back in range the alert gets `status: "resolved"` and `resolvedAt`. Only new alerts make a pop-up and a notification.
- *Where do the charts get data?*
  `history` in the greenhouse document (168 hourly points). `app/src/lib/series.ts` takes the last 24 or 168 points; `app/src/components/Charts.tsx` draws them with axes, units and the user's limits.
- *Does automation work when the app is closed?*
  No. By the project rules we have no server or Cloud Functions, so the rules run inside the app while it is open. This is written in the README as a limitation.

---

## Week 6 — Extra feature and final defense

**Presentation (2 min, ≤ 8 slides):** user's problem → our solution (app + Plant Guide, track: beginners + water saving) → demo → what we would add next.

**Live demo (4 min)**
1. Sign in → Home with live readings and today's tip.
2. Controls: Manual switches with "Saved"; Automatic waters at soil 20 (console).
3. Alert at 45 °C → tap → sensor screen; History Day/Week.
4. Settings: change a limit, automation uses it.
5. Plant Guide: crop card (normal ranges), season calendar → add to reminders, harvest calculator, photo diary (add a photo, tag "Yellow leaves"). Close and reopen the app — everything is still there (saved in Firestore).

**Stress test (2 min) — the app must not crash**
- Internet off → banner, last data, controls paused; on → recovers. Fast on/off several times is fine.
- Out-of-range values in the console (`airTempC` 999, `humidity` −5, a text such as "abc") → alerts appear; a non-number is shown as "—", never as a fake value.
- Settings with −50 % → red message, nothing saved.

**Where the track is visible**
- Beginners: plain-language alerts with what to do, "today's tip" on Home, crop cards with normal ranges, reminders.
- Water saving: watering stops at the upper soil limit, the weekend schedule is skipped when soil is already moist, tips say when **not** to water.

**Questions**
- *Why did you build this extra feature?* — Our users are beginners who come only on weekends. Numbers alone do not tell them what to do; the guide, reminders and diary turn the readings into a weekend to-do list.
- *What was the hardest part and how did you solve it?* — Automation without a server: the rules must run on every database change, also changes made in the console, without writing in a loop. We run them on every Firestore snapshot and write only fields that change. Second: photos in Firestore — a document holds at most 1 MiB, so each photo is shrunk to 800 px JPEG (~80 KB max) and the diary keeps 6 photos.
- *What would you improve with one more week?* — Run the rules on a server (Cloud Functions) so automation works with the phone off, push notifications from the server, photos in Firebase Storage instead of the document, and a shared greenhouse for several family accounts.
- *How do you install the app?* — Download `GreenWeekend.apk` from GitHub Releases, allow "Install unknown apps" for the browser, open the file. It is built by GitHub Actions on every push.
