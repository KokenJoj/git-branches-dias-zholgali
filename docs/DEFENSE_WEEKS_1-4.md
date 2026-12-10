# Defense cheat sheet — weeks 1–4

How to use: before each defense open the app on the phone (APK from Releases → `latest-apk`) and the Firebase console (our project → Firestore → `greenhouses` → your uid). Every member must be able to answer every question below, not only their own part.

Owner of each part: **Dias** — controls, automation, APK; **David** — design and Figma; **Adelya** — Firebase, data, rules; **Gaukhar** — Plant Guide, charts, documents.

---

## Week 1 — Idea and team

**Show**
1. Name and sentence: *"GreenWeekend helps families who visit their dacha only on weekends keep the greenhouse healthy from Friday to Sunday and know it is OK during the week."*
2. User: a city family with a small greenhouse at the dacha; nobody checks it on weekdays, plants dry out or overheat, they are not farmers and forget dates.
3. Extra feature: Plant Guide — handbook for 4 crops, season calendar, reminders, harvest estimate, photo diary. *"Our app can tell the user what to do this weekend because our user is a beginner who visits only on weekends."*
4. GitHub: all four members in Collaborators; [README](../README.md) lists roles; charter in [PROJECT_CHARTER.md](PROJECT_CHARTER.md).

**Questions**
- *Why does your user need this app?* — They are away 5 days a week. The app shows the greenhouse from the city, warns when it is too hot or dry, waters by itself, and tells beginners what to do on the weekend.
- *How is it different from other teams?* — Built around the weekend visit: weekend watering schedule, "today's tip", reminders and a photo diary for people who are not farmers, and water saving (watering stops at the upper soil limit).
- *Who is responsible for what?* — See the owners line above.

---

## Week 2 — Design

**Show**
1. Figma prototype: click the 4 scenarios — sign in → Home; Home → Controls → irrigation on; History → Day/Week; alert → Show me / Settings.
2. Logo ([design/logo.svg](design/logo.svg)), colours and font — table in [WEEK2_DESIGN.md](WEEK2_DESIGN.md#1-style).
3. Diagram: [WEEK2_DESIGN.md → App diagram](WEEK2_DESIGN.md#3-app-diagram), walk through "Water".
4. Stack and why: [WEEK2_DESIGN.md → Stack](WEEK2_DESIGN.md#5-stack).

**Questions**
- *Why these colours?* — Forest green and mint feel like a garden and stay readable outdoors; terracotta and amber are used only for problems, so a beginner sees at once what needs attention.
- *What is written to the database when a device is turned on?* — One field of the user's document: `greenhouses/{uid}` → `devices.irrigation = true` (with `updateDoc`). Nothing else is overwritten.
- *Why this framework?* — React + TypeScript is what the team knows; Capacitor turns it into an Android APK; Firebase gives login, live updates and an offline cache without our own server.

---

## Week 3 — App skeleton and data

**Show**
1. Open every screen: Home, a sensor, Controls, Rules, History, Alerts, Settings, Plants → crop, calendar, reminders, harvest, diary.
2. Firebase console → Firestore → `greenhouses/{uid}`: `metrics`, `devices`, `thresholds`, `history` (168 points), `alerts`.
3. Change `metrics.airTempC` in the console → the value changes on Home.
4. Code: data layer is `app/src/services/` (`firebaseApp.ts` connects, `firebaseApi.ts` reads and writes, `greenhouseMapper.ts` converts documents). Keys are in `app/.env` (not in Git, see `.gitignore`) and in GitHub → Settings → Secrets for the APK build.

**Questions**
- *In which file does the app connect to the database?* — `app/src/services/firebaseApp.ts`, function `getFirebase()`: `initializeApp`, `initializeAuth`, `initializeFirestore` with the offline cache.
- *How is the history stored?* — In the greenhouse document as `history`: an array of 168 hourly points (7 days × 24), each `{ t, tempC, soil, humidity, lightKlx }`. The test data has a 45 °C spike and 18 % soil for the alert tests.
- *What if the keys were on GitHub?* — Anyone could copy them and use our Firebase project (quota, fake sign-ups). The web key alone does not open the data — the security rules do that — but we still keep keys out of Git: `.env` is ignored and the CI reads GitHub secrets.

---

## Week 4 — Login, dashboard, control (M1–M3)

**Show**
1. Sign in. Then a wrong password → *"Incorrect email or password."*
2. Sign in with the second account → it has its own (or no) greenhouse and never sees the first one.
3. The instructor changes `metrics.soilMoisture` in the console → Home updates without a restart ("Live · reading updated … ago").
4. Controls → Manual → switch irrigation, ventilation, lighting on/off → "✓ Saved to the greenhouse" → the console shows `devices.*` changing.

**Questions**
- *How does the app know a value changed in the database?* — `watchUserGreenhouse()` in `services/firebaseApi.ts` opens `onSnapshot` on `greenhouses/{uid}`. Firestore pushes every change; the store (`applySnapshot` in `store/useStore.ts`) puts it on screen.
- *What happens if two users press the same button?* — Different accounts have different documents, so they never touch each other's greenhouse. Two phones on the same account write the same field (`devices.irrigation`); Firestore applies the writes in order, the last one wins, and both phones receive the final state through the snapshot.
- *Where is the login checked?* — Firebase Authentication (`signInWithEmailAndPassword` in `services/firebaseApi.ts`). The server checks it again in `firestore.rules`: `request.auth.uid == userId`, so even a modified app cannot read another user's greenhouse.
