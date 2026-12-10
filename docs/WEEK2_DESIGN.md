# GreenWeekend — Week 2: Design

Figma file: [`greenweekend`](https://www.figma.com/design/8YptX10PyxABNaa03oBhxT/greenweekend?node-id=0-1) (owner: Basiev David). This document is the part of the design that lives in the repository: style, app diagram, data structure and stack.

## 1. Style

| | Value | Why it suits our user |
|---|---|---|
| Logo | White sprout on a Forest rounded square ([logo.svg](design/logo.svg)) | Simple, readable as a small app icon, says "plants" without words. |
| Forest | `#1F4E3D` | Main colour: buttons, active tab, app icon. Calm, "garden", high contrast with white text. |
| Soft Mint | `#E8EFEA` | Selected chips, info cards, segmented control background. |
| Canvas | `#F5F5F2` | Screen background. Warm off-white is easier on the eyes outdoors than pure white. |
| Terracotta | `#C84B31` | Problems: alerts, "too hot", offline banner. Reads as "warning" like clay pots, not as an alarm. |
| Amber | `#D97706` | Limits on charts, "close to the limit". |
| OK green | `#2D6A4F` | "Saved", values inside the normal range. |
| Charcoal / Muted | `#18181B` / `#6B7280` | Main text / secondary text. |

- **Five main colours:** Forest, Soft Mint, Canvas, Terracotta, Amber. OK green, Charcoal and Muted are status and text colours (the course asks for 3–5 colours; the Figma design system lists all eight as tokens).
- Font: **Plus Jakarta Sans** 500/600/700 with tabular numbers, so readings do not jump when they change.
- Radii: cards 20, inputs and small cards 12, pills 999. Spacing scale 4/8/12/16/20/24.
- Tone of text: short sentences for beginners ("Soil is dry: 20 %. Water until it recovers, then stop."), no jargon.

Our user is a family that visits the dacha on weekends and is not a farmer. The style is calm and green so the app feels like a garden notebook, and only real problems use the warm warning colours.

## 2. Screens

![Figma file: Frame 3 with all the screens, and the GreenWeekend Design System UI Kit next to it](design/figma-overview.png)

The Figma file has more than 30 screens in *Frame 3* (main screens, sign-in and create-account, empty states, one page for each crop). Next to it is the *GreenWeekend Design System UI Kit*: colour tokens, typography scale, spacing, grid and radii, cards and components. Main screens: Login / Sign up, Pair greenhouse (code `DW-12`), Home (dashboard), Sensor detail, Controls, Automatic rules, History (charts), Alerts, Settings, Plant guide, Crop detail, Season calendar, Reminders, Harvest calculator, Photo diary, Add entry, Offline state.

Key scenarios in the prototype:
1. Sign in → Home shows the four readings and their state.
2. Home → Controls → turn irrigation on → "Saved".
3. Home → History → switch Day / Week.
4. Alert banner → "Show me" → the screen for that reading; Settings → change a limit.

## 3. App diagram

```mermaid
flowchart LR
  subgraph Phone["Phone app (React + Capacitor)"]
    UI["Screens<br/>app/src/screens"]
    Store["State + automation<br/>store/useStore.ts<br/>lib/automation.ts"]
    Data["Data layer<br/>services/firebaseApi.ts"]
    Cache[("Offline cache<br/>Firestore persistence")]
  end
  subgraph Cloud["Firebase"]
    Auth["Authentication<br/>email + password"]
    FS[("Cloud Firestore<br/>greenhouses/{uid}<br/>users/{uid}")]
  end
  Console["Firebase console<br/>(instructor edits values)"]

  UI -- "tap Water" --> Store
  Store -- "devices.irrigation = true" --> Data
  Data -- "updateDoc" --> FS
  FS -- "onSnapshot (live)" --> Data
  Data -- "new greenhouse" --> Store
  Store -- "re-render" --> UI
  Data <--> Cache
  Data -- "sign in / sign up" --> Auth
  Console -- "metrics.soilMoisture = 20" --> FS
```

What happens when the user presses **Water** (Controls → Irrigation):
1. `Controls` calls `setDevice("irrigation", true)` in `store/useStore.ts`.
2. The store updates the screen at once and shows "Saving…".
3. The data layer writes one field: `updateDoc(greenhouses/{uid}, { "devices.irrigation": true })`.
4. When Firestore confirms the write the button shows "✓ Saved to the greenhouse · time".
5. Firestore sends the new document to every phone signed in to this greenhouse through `onSnapshot`, so all of them show "Irrigation · On".

In Automatic mode the same write is made by the app itself: every snapshot (for example a value changed in the console) runs the rules in `lib/automation.ts`.

## 4. Data structure (Cloud Firestore)

One document per user. Security rules let a user read and write only documents whose id is their own uid.

`users/{uid}`

| Field | Type | Example |
|---|---|---|
| name | string | "Dias" |
| email | string | "user@example.com" |
| createdAt | number (ms) | 1796805850357 |

`greenhouses/{uid}`

| Field | Type | Example / meaning |
|---|---|---|
| name, code | string | "Dacha No. 12", "DW-12" |
| mode | "manual" \| "auto" | Automatic runs the rules |
| metrics | map | `airTempC` 24.5, `humidity` 61, `soilMoisture` 42, `lightKlx` 16.2, `updatedAt` ms |
| devices | map | `irrigation` false, `ventilation` false, `lighting` false |
| thresholds | map | `minSoil` 30, `maxSoil` 45, `minTempC` 10, `maxTempC` 30, `minHumidity` 40, `maxHumidity` 85, `minLightKlx` 2 |
| schedule | map | `days` [5, 6, 0], `time` "08:00" (weekend watering) |
| unit | "C" \| "F" | Temperatures are stored in °C and converted on screen |
| notifications | boolean | Phone notifications for alerts |
| history | array of 168 maps | Hourly points for 7 days: `t`, `tempC`, `soil`, `humidity`, `lightKlx`; test data has a 45 °C spike and 18 % soil |
| alerts | array of maps | `id`, `key`, `kind` (heat, dry, …), `status` active/resolved, `at`, `resolvedAt`, `value`, `limit` |
| reminders | array of maps | Plant Guide: `id`, `title`, `kind` (watering/planting/harvest), `when`, `done` |
| photos | array of maps (max 6) | Photo diary: `image` (JPEG data URL ≤ ~80 KB), `cropId`, `status`, `note`, `at` |
| estimate | map or null | Harvest calculator: `cropId`, `plants`, `at` |

## 5. Stack

| Tool | Why |
|---|---|
| React 19 + TypeScript + Vite | The team already knows web development; TypeScript catches wrong field names in the data model before the app runs; Vite builds in seconds. |
| Tailwind CSS 4 | The Figma colours, radii and spacing become reusable classes, so every screen has the same style. |
| Zustand | Small state store; the greenhouse from Firestore lives in one place and every screen reads from it. |
| Capacitor 7 (Android) | Turns the same code into a real Android app (APK) and gives native network status and notifications. |
| Firebase Auth + Cloud Firestore | Login without our own server, live updates with `onSnapshot`, an offline cache on the phone, and a console where values can be changed by hand for the demo. |
| GitHub Actions | Builds the APK on every push, with the Firebase keys kept in repository secrets instead of Git. |
