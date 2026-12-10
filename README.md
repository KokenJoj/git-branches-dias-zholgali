# GreenWeekend

GreenWeekend helps weekend dacha owners keep their greenhouse healthy between Friday and Sunday visits.

**Download the Android app:** [GreenWeekend.apk (latest build)](https://github.com/KokenJoj/git-branches-dias-zholgali/releases/download/latest-apk/GreenWeekend.apk) · [all releases](https://github.com/KokenJoj/git-branches-dias-zholgali/releases)

**Demo video:** _link will be added here (Google Drive)._

**Design (Figma):** [greenweekend — clickable prototype](https://www.figma.com/design/8YptX10PyxABNaa03oBhxT/greenweekend?node-id=0-1) (owner: Basiev David)

[![All Figma screens and the design system](docs/design/figma-overview.png)](docs/WEEK2_DESIGN.md#2-screens)

_The picture above is a screenshot of the Figma file: 30+ screens plus the design system. It is stored in the repository, so the design is in Git even if the Figma link is closed._

> Branches: `main` and [`greenweekend`](https://github.com/KokenJoj/git-branches-dias-zholgali/tree/greenweekend) hold the same project. The team works on `greenweekend`, and every push to it builds a new APK.

## Documents by week

| Week | What it covers | Where |
|------|----------------|-------|
| 1 | Idea, target user, extra feature, features M1–M8, team | [PROJECT_CHARTER.md](docs/PROJECT_CHARTER.md), [Week1_Project_Charter.pdf](Week1_Project_Charter.pdf) |
| 2 | Figma prototype, logo, colours and font, app diagram, data structure, stack | [Figma](https://www.figma.com/design/8YptX10PyxABNaa03oBhxT/greenweekend?node-id=0-1), [WEEK2_DESIGN.md](docs/WEEK2_DESIGN.md), [logo.svg](docs/design/logo.svg) |
| 3–4 | App skeleton, Firestore data, login, live dashboard, device control | `app/` (code), [firestore.rules](firestore.rules), [DEFENSE_WEEKS_1-4.md](docs/DEFENSE_WEEKS_1-4.md) |
| 5–6 | Automation, alerts, history, settings, offline, Plant Guide, APK | `app/` (code), [Releases](https://github.com/KokenJoj/git-branches-dias-zholgali/releases), [DEFENSE_WEEKS_5-6.md](docs/DEFENSE_WEEKS_5-6.md) |

## Team

| Name | Role |
|------|------|
| Zholgali Dias | Team lead, control and automation |
| Basiev David | Design (Figma, logo, style) |
| Umbetalieva Adelya | Data and Firebase |
| Marat Gaukhar | Plant Guide, charts, documents |

## What the app does

- **M1 Login** — email and password (Firebase Auth); each user sees only their own greenhouse.
- **M2 Dashboard** — air temperature, humidity, soil moisture, light, live from Firestore.
- **M3 Control** — irrigation, ventilation, lighting with "Saved" confirmation.
- **M4 Modes** — Manual and Automatic. Automatic waters below the lower soil limit and stops at the upper one; vents open above the temperature limit and close 4 °C below it.
- **M5 Alerts** — one alert per problem, closes itself when the value is back in range; pop-up and Android notification.
- **M6 History** — temperature, soil, humidity and light charts for a day (24 points) or a week (168 points).
- **M7 Settings** — limits, weekend watering schedule, °C/°F; checked before saving and used at once.
- **M8 Offline** — banner, last data with "last synced", controls paused, recovers by itself.
- **Plant Guide** (our extra feature) — crop handbook, season calendar, reminders, harvest estimate, photo diary. Saved in Firestore.
- **Track** — simple for beginners (plain tips and alerts) and water saving (no watering above the soil limit).

## Install the APK

1. Open the APK link above on an Android phone (Android 6 or newer) and download `GreenWeekend.apk`.
2. Open the file. If Android asks, allow "Install unknown apps" for your browser or file manager.
3. Open GreenWeekend, sign up with email and password, then pair the greenhouse with code **`DW-12`**.

The APK is a debug build made by GitHub Actions on every push to the `greenweekend` branch (`.github/workflows/android-apk.yml`). Tags `week5`, `week6` have their own release with the APK.

## Run from source

Requirements: Node.js 20+ (22 recommended). For Android also Android Studio with JDK 21.

```bash
cd app
npm ci
cp .env.example .env      # then fill in the 6 Firebase values (see below)
npm run dev               # web version at http://localhost:5173
npm run build             # type check + production build
npm run android:open      # build, copy to the Android project and open Android Studio
```

Without `.env` the app runs in a local demo mode (data in the browser only).

### Firebase setup

1. Firebase console → create a project → add a **Web app** → copy its config.
2. Authentication → Sign-in method → enable **Email/Password**.
3. Firestore Database → create the database.
4. Put the 6 values into `app/.env` (never commit this file):

   ```
   VITE_FIREBASE_API_KEY=
   VITE_FIREBASE_AUTH_DOMAIN=
   VITE_FIREBASE_PROJECT_ID=
   VITE_FIREBASE_STORAGE_BUCKET=
   VITE_FIREBASE_MESSAGING_SENDER_ID=
   VITE_FIREBASE_APP_ID=
   ```

5. Deploy the security rules (and the Email/Password setting):

   ```bash
   cd app
   npx firebase login
   npm run rules:deploy -- --project <your-project-id>
   ```

### GitHub secrets (for the APK build)

Repository → Settings → Secrets and variables → Actions → add the same 6 names as above (`VITE_FIREBASE_API_KEY` … `VITE_FIREBASE_APP_ID`) with your values. The workflow writes them into `.env` only inside the build machine. Optional: `FIREBASE_SERVICE_ACCOUNT` (JSON of a service account) lets `.github/workflows/firebase-deploy.yml` deploy the rules automatically.

## Testing with the Firebase console

Open Firestore → `greenhouses` → your user id and edit fields by hand, for example:

- `metrics.soilMoisture = 20` with Automatic on → irrigation turns on by itself.
- `metrics.airTempC = 45` → "Too hot" alert.

## Limitations

- **Automation works only while the app is open** on at least one phone. By the project rules there is no server or Cloud Functions, so the rules run inside the app on every Firestore change and every 30 seconds.
- Photos are stored inside the greenhouse document (Firestore allows 1 MiB per document): each photo is reduced to 800 px JPEG, at most about 80 KB, and the diary keeps 6 photos.
- One account = one greenhouse. Family members share an account to see the same greenhouse.
- Readings come from the database (test data and console edits); there are no real sensors in this project.
- The APK is a debug build (not signed for Google Play).

## Structure

- `app/src/screens` — screens
- `app/src/components` — shared UI, charts, app shell (banners, alerts)
- `app/src/lib/automation.ts` — automatic rules and alerts
- `app/src/lib/thresholds.ts` — limits, defaults and validation
- `app/src/services` — Firebase data layer (`firebaseApp.ts` connects, `firebaseApi.ts` reads/writes)
- `app/src/store/useStore.ts` — app state; runs automation on every snapshot
- `app/android` — Android project (Capacitor)
- `firestore.rules`, `firebase.json` — security rules and Firebase settings
- `docs/` — [charter](docs/PROJECT_CHARTER.md), [week 2 design](docs/WEEK2_DESIGN.md), [logo](docs/design/logo.svg), defense notes for [weeks 1–4](docs/DEFENSE_WEEKS_1-4.md) and [weeks 5–6](docs/DEFENSE_WEEKS_5-6.md)
