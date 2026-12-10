import { create } from "zustand";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { Network } from "@capacitor/network";
import type {
  AlertItem,
  DeviceKey,
  Estimate,
  Greenhouse,
  Metrics,
  Mode,
  PersistedData,
  PhotoEntry,
  Reminder,
  Schedule,
  Thresholds,
  Unit,
} from "../types";
import { alertRank, alertRoute, runEngine } from "../lib/automation";
import { describeAlert } from "../lib/format";
import { buildSeedGreenhouse } from "../services/greenhouseMapper";
import { assertValidThresholds, validateSchedule } from "../lib/thresholds";
import {
  api,
  bootstrapFirebaseSession,
  ensureSeedGreenhouse,
  type GreenhouseSnapshot,
  MAX_PHOTOS,
  MAX_PHOTO_CHARS,
  removeGreenhouse,
  ServiceError,
  subscribeGreenhouse,
  updateGreenhouseFields,
  useFirebase,
} from "../services";

/** How long the app waits for the server to confirm a device or settings write. */
const CONFIRM_TIMEOUT_MS = 8000;
/** The automation timer (schedule windows, daytime light check, "x min ago" labels). */
const ENGINE_INTERVAL_MS = 30_000;
/** The demo controller's code, printed on the box in the greenhouse. */
const PAIRING_CODE = /^DW-?12$/i;

interface Store {
  data: PersistedData;
  ready: boolean;
  /** The greenhouse document was read at least once since sign-in (avoids a "No greenhouse" flash). */
  loaded: boolean;
  /** Latest greenhouse data came from the offline cache, not from the server. */
  fromCache: boolean;
  /** Thresholds in the database were invalid, so safe defaults are in use. */
  thresholdsRepaired: boolean;
  /** Set for a few seconds after the connection comes back. */
  reconnectedAt: number | null;
  /** Newest alert that became active, shown as a toast on any screen. */
  toast: AlertItem | null;
  /** Ticks every 30 s so relative times re-render. */
  now: number;
  signUp: (input: { name: string; email: string; password: string }) => Promise<void>;
  signIn: (input: { email: string; password: string }) => Promise<void>;
  signOut: () => Promise<void>;
  pair: (input: { code: string; name: string }) => Promise<void>;
  unpair: () => Promise<void>;
  setMode: (mode: Mode) => Promise<void>;
  setDevice: (key: DeviceKey, value: boolean) => Promise<void>;
  setThresholds: (thresholds: Thresholds) => Promise<void>;
  saveSettings: (input: { thresholds: Thresholds; schedule: Schedule; unit: Unit }) => Promise<void>;
  setNotifications: (on: boolean) => Promise<void>;
  setOnline: (online: boolean) => void;
  dismissToast: () => void;
  saveEstimate: (estimate: Estimate) => Promise<void>;
  addReminder: (reminder: Omit<Reminder, "id" | "done">) => Promise<void>;
  toggleReminder: (id: string) => Promise<void>;
  addPhoto: (photo: Omit<PhotoEntry, "id" | "at">) => Promise<void>;
  deletePhoto: (id: string) => Promise<void>;
  runAutomation: () => void;
  hydrate: (data: PersistedData) => void;
}

function requireUser(data: PersistedData) {
  if (!data.sessionUserId) throw new ServiceError("invalid", "Sign in first.");
  return data.sessionUserId;
}

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ServiceError("offline", "The server did not answer yet. Check the connection.")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function lastSyncedKey(uid: string) {
  return `greenweekend.lastSynced.${uid}`;
}

function readLastSynced(uid: string) {
  try {
    const value = Number(localStorage.getItem(lastSyncedKey(uid)));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeLastSynced(uid: string, at: number) {
  try {
    localStorage.setItem(lastSyncedKey(uid), String(at));
  } catch {
    // Storage can be blocked; the label then falls back to the reading time.
  }
}

/** Set inside the store; startEngine connects it to the Firestore listener. */
let applySnapshotRef: ((snapshot: GreenhouseSnapshot) => void) | null = null;

export const useStore = create<Store>((set, get) => {
  /** Replace the signed-in user's greenhouse in memory (optimistic update). */
  function setGreenhouse(uid: string, greenhouse: Greenhouse | null) {
    const data = get().data;
    const greenhouses = { ...data.greenhouses };
    if (greenhouse) greenhouses[uid] = greenhouse;
    else delete greenhouses[uid];
    set({ data: { ...data, greenhouses } });
  }

  /**
   * Every change goes through here: update the screen at once, then write only
   * the changed fields to Firestore (or localStorage in demo mode).
   * With `confirm`, resolves after the server has saved it.
   */
  async function update(
    recipe: (greenhouse: Greenhouse) => Greenhouse,
    fields: (next: Greenhouse) => Record<string, unknown>,
    options: { requireOnline?: boolean; confirm?: boolean } = {},
  ) {
    const data = get().data;
    const uid = requireUser(data);
    const current = data.greenhouses[uid];
    if (!current) throw new ServiceError("invalid", "Pair a greenhouse first.");
    if (options.requireOnline && !data.online) {
      throw new ServiceError("offline", "You are offline. This is saved when the connection returns.");
    }
    const next = recipe(current);
    setGreenhouse(uid, next);

    if (!useFirebase) {
      runEngineFor(uid);
      api.persist(get().data);
      return;
    }

    const write = updateGreenhouseFields(uid, fields(next));
    if (options.confirm && data.online) {
      await withTimeout(write, CONFIRM_TIMEOUT_MS);
    } else {
      // Offline: Firestore keeps the write in its queue and sends it later.
      void write.catch(() => undefined);
    }
  }

  /**
   * M4 + M5 entry point. Runs the rules and alert checks on the current data and
   * writes back only what changed: device switches and the alert list. Because
   * nothing is written when nothing changed, the snapshot that our own write
   * causes does not trigger another write (no loop).
   */
  function runEngineFor(uid: string) {
    const state = get();
    const greenhouse = state.data.greenhouses[uid];
    if (!greenhouse) return;
    if (useFirebase && (!state.data.online || state.fromCache)) return;

    const result = runEngine(greenhouse, Date.now());
    const fields: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(result.devices)) fields[`devices.${key}`] = value;
    if (result.alerts) fields.alerts = result.alerts;
    if (!Object.keys(fields).length) return;

    setGreenhouse(uid, result.greenhouse);
    announceNewAlerts(greenhouse, result.greenhouse);
    if (useFirebase) void updateGreenhouseFields(uid, fields).catch(() => undefined);
    else api.persist(get().data);
  }

  function announceNewAlerts(before: Greenhouse, after: Greenhouse) {
    const fresh = after.alerts
      .filter((alert) => alert.status === "active" && !before.alerts.some((item) => item.id === alert.id && item.status === "active"))
      .sort((a, b) => alertRank[a.kind] - alertRank[b.kind]);
    if (!fresh.length) return;
    set({ toast: fresh[0] });
    if (after.notifications) void showNotifications(fresh, after.unit);
  }

  /** Metrics seen in the previous server snapshot, used to stamp console edits with a time. */
  const lastServerMetrics = new Map<string, Metrics>();

  /** A snapshot that arrived before the session was restored; applied right after. */
  let pendingSnapshot: GreenhouseSnapshot | null = null;

  function flushPendingSnapshot() {
    const snapshot = pendingSnapshot;
    pendingSnapshot = null;
    if (snapshot && get().data.sessionUserId) applySnapshot(snapshot);
  }

  function applySnapshot(snapshot: GreenhouseSnapshot) {
    const state = get();
    const uid = state.data.sessionUserId;
    if (!uid) {
      pendingSnapshot = snapshot;
      return;
    }
    const previous = state.data.greenhouses[uid] ?? null;
    const now = Date.now();
    let greenhouse = snapshot.greenhouse;
    const stamp: Record<string, unknown> = {};

    if (greenhouse && !snapshot.fromCache && !snapshot.hasPendingWrites) {
      // A value edited by hand in the console keeps its old updatedAt. Record when
      // the app saw the change, so "Updated" on the dashboard is honest.
      const seen = lastServerMetrics.get(uid);
      const m = greenhouse.metrics;
      const changed =
        seen &&
        seen.updatedAt === m.updatedAt &&
        // Object.is, because a non-numeric reading is NaN and NaN !== NaN would write forever.
        !(Object.is(seen.airTempC, m.airTempC) && Object.is(seen.humidity, m.humidity) && Object.is(seen.soilMoisture, m.soilMoisture) && Object.is(seen.lightKlx, m.lightKlx));
      if (changed || m.updatedAt <= 0) {
        greenhouse = { ...greenhouse, metrics: { ...m, updatedAt: now } };
        stamp["metrics.updatedAt"] = now;
      }
      lastServerMetrics.set(uid, greenhouse.metrics);
    }

    const lastSyncedAt = snapshot.fromCache ? state.data.lastSyncedAt ?? readLastSynced(uid) : now;
    if (!snapshot.fromCache) writeLastSynced(uid, now);

    const greenhouses = { ...state.data.greenhouses };
    if (greenhouse) greenhouses[uid] = greenhouse;
    else delete greenhouses[uid];
    set({
      data: { ...state.data, greenhouses, lastSyncedAt },
      fromCache: snapshot.fromCache,
      thresholdsRepaired: snapshot.thresholdsRepaired,
      loaded: true,
    });

    if (previous && greenhouse) announceNewAlerts(previous, greenhouse);
    if (Object.keys(stamp).length && state.data.online) void updateGreenhouseFields(uid, stamp).catch(() => undefined);
    if (greenhouse) runEngineFor(uid);
  }
  applySnapshotRef = applySnapshot;

  return {
    data: api.load(),
    ready: !useFirebase,
    loaded: !useFirebase,
    fromCache: false,
    thresholdsRepaired: false,
    reconnectedAt: null,
    toast: null,
    now: Date.now(),

    hydrate(data) {
      const uid = data.sessionUserId;
      // Keep the network state the Network plugin already reported.
      set({ data: { ...data, online: get().data.online, lastSyncedAt: uid ? readLastSynced(uid) : null }, ready: true });
      flushPendingSnapshot();
    },

    async signUp(input) {
      const created = await api.signUp(get().data, input);
      set({
        data: {
          ...get().data,
          users: created.users,
          sessionUserId: created.sessionUserId,
          greenhouses: created.greenhouses ?? get().data.greenhouses,
        },
        loaded: true,
      });
      flushPendingSnapshot();
    },

    async signIn(input) {
      const authed = await api.signIn(get().data, input);
      const uid = authed.sessionUserId;
      set({
        data: {
          ...get().data,
          users: authed.users,
          sessionUserId: uid,
          greenhouses: authed.greenhouses ?? {},
          lastSyncedAt: uid ? readLastSynced(uid) : null,
        },
        loaded: true,
      });
      flushPendingSnapshot();
    },

    async signOut() {
      await api.signOut(get().data);
      lastServerMetrics.clear();
      pendingSnapshot = null;
      set({
        toast: null,
        loaded: !useFirebase,
        data: {
          ...get().data,
          sessionUserId: null,
          users: useFirebase ? [] : get().data.users,
          greenhouses: useFirebase ? {} : get().data.greenhouses,
          lastSyncedAt: null,
        },
      });
      if (!useFirebase) api.persist(get().data);
    },

    async pair(input) {
      const code = input.code.trim().toUpperCase();
      const name = input.name.trim() || "Dacha No. 12";
      if (!PAIRING_CODE.test(code)) {
        throw new ServiceError("invalid", "Code not recognised. It looks like DW-12 and is printed on the controller box.");
      }
      if (!get().data.online) throw new ServiceError("offline", "Connect to the internet to pair the greenhouse.");
      const userId = requireUser(get().data);
      if (useFirebase) {
        const greenhouse = await withTimeout(ensureSeedGreenhouse(userId, name, code), 15000);
        setGreenhouse(userId, greenhouse);
        return;
      }
      setGreenhouse(userId, buildSeedGreenhouse(name, code));
      runEngineFor(userId);
      api.persist(get().data);
    },

    async unpair() {
      const userId = requireUser(get().data);
      if (useFirebase) {
        if (!get().data.online) throw new ServiceError("offline", "Connect to the internet to remove the greenhouse.");
        await withTimeout(removeGreenhouse(userId), CONFIRM_TIMEOUT_MS);
      }
      setGreenhouse(userId, null);
      if (!useFirebase) api.persist(get().data);
    },

    async setMode(mode) {
      await update((g) => ({ ...g, mode }), () => ({ mode }), { requireOnline: true, confirm: true });
    },

    async setDevice(key, value) {
      const uid = requireUser(get().data);
      const greenhouse = get().data.greenhouses[uid];
      if (greenhouse?.mode === "auto" && key !== "lighting") {
        throw new ServiceError("invalid", "Automatic mode controls this device. Switch to Manual to change it by hand.");
      }
      await update(
        (g) => ({ ...g, devices: { ...g.devices, [key]: value } }),
        () => ({ [`devices.${key}`]: value }),
        { requireOnline: true, confirm: true },
      );
    },

    async setThresholds(thresholds) {
      const valid = assertValidThresholds(thresholds);
      await update((g) => ({ ...g, thresholds: valid }), () => ({ thresholds: valid }), { requireOnline: true, confirm: true });
    },

    async saveSettings({ thresholds, schedule, unit }) {
      const valid = assertValidThresholds(thresholds);
      const scheduleError = validateSchedule(schedule);
      if (scheduleError) throw new ServiceError("invalid", scheduleError);
      const cleanSchedule = { days: [...new Set(schedule.days)].sort(), time: schedule.time };
      await update(
        (g) => ({ ...g, thresholds: valid, schedule: cleanSchedule, unit }),
        () => ({ thresholds: valid, schedule: cleanSchedule, unit }),
        { requireOnline: true, confirm: true },
      );
    },

    async setNotifications(on) {
      await update((g) => ({ ...g, notifications: on }), () => ({ notifications: on }));
    },

    setOnline(online) {
      const data = get().data;
      if (data.online === online) return;
      set({ data: { ...data, online }, reconnectedAt: online ? Date.now() : null });
      if (!useFirebase) api.persist(get().data);
      if (online && data.sessionUserId) runEngineFor(data.sessionUserId);
    },

    dismissToast() {
      set({ toast: null });
    },

    async saveEstimate(estimate) {
      await update((g) => ({ ...g, estimate }), (next) => ({ estimate: next.estimate }));
    },

    async addReminder(reminder) {
      await update(
        (g) => ({ ...g, reminders: [{ ...reminder, id: newId(), done: false }, ...g.reminders].slice(0, 50) }),
        (next) => ({ reminders: next.reminders }),
      );
    },

    async toggleReminder(id) {
      await update(
        (g) => ({ ...g, reminders: g.reminders.map((item) => (item.id === id ? { ...item, done: !item.done } : item)) }),
        (next) => ({ reminders: next.reminders }),
      );
    },

    async addPhoto(photo) {
      const uid = requireUser(get().data);
      const greenhouse = get().data.greenhouses[uid];
      if (!greenhouse) throw new ServiceError("invalid", "Pair a greenhouse first.");
      if (greenhouse.photos.length >= MAX_PHOTOS) {
        throw new ServiceError("invalid", `The diary keeps ${MAX_PHOTOS} photos. Remove an old one to add a new photo.`);
      }
      if (photo.image.length > MAX_PHOTO_CHARS) throw new ServiceError("invalid", "This photo is too large even after compression.");
      await update(
        (g) => ({ ...g, photos: [{ ...photo, id: newId(), at: Date.now() }, ...g.photos].slice(0, MAX_PHOTOS) }),
        (next) => ({ photos: next.photos }),
        { confirm: true },
      );
    },

    async deletePhoto(id) {
      await update((g) => ({ ...g, photos: g.photos.filter((photo) => photo.id !== id) }), (next) => ({ photos: next.photos }));
    },

    runAutomation() {
      set({ now: Date.now() });
      const uid = get().data.sessionUserId;
      if (uid) runEngineFor(uid);
    },
  };
});

async function showNotifications(alerts: AlertItem[], unit: Unit) {
  const items = alerts.map((alert) => ({ alert, copy: describeAlert(alert, unit) }));
  if (Capacitor.isNativePlatform()) {
    try {
      await LocalNotifications.schedule({
        notifications: items.map(({ alert, copy }) => ({
          id: Math.floor(Math.random() * 2_000_000_000),
          title: copy.title,
          body: copy.detail,
          extra: { route: alertRoute(alert) },
        })),
      });
    } catch {
      // Permission was revoked; the in-app banner still shows the alert.
    }
    return;
  }
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  for (const { copy } of items) {
    try {
      new Notification(copy.title, { body: copy.detail });
    } catch {
      // Some browsers only allow notifications from a service worker.
    }
  }
}

export async function enableNotifications() {
  if (Capacitor.isNativePlatform()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === "granted") return true;
      const asked = await LocalNotifications.requestPermissions();
      return asked.display === "granted";
    } catch {
      return false;
    }
  }
  if (typeof Notification === "undefined") return false;
  const permission = await Notification.requestPermission();
  return permission === "granted";
}

/** Listens for taps on Android notifications and opens the matching screen. */
export function onNotificationTap(open: (route: string) => void) {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  const handle = LocalNotifications.addListener("localNotificationActionPerformed", (event) => {
    const route = (event.notification.extra as { route?: string } | undefined)?.route;
    if (route) open(route);
  });
  return () => {
    void handle.then((listener) => listener.remove());
  };
}

export function useSession() {
  const data = useStore((state) => state.data);
  const ready = useStore((state) => state.ready);
  const fromCache = useStore((state) => state.fromCache);
  const loaded = useStore((state) => state.loaded);
  const user = data.users.find((item) => item.id === data.sessionUserId) ?? null;
  const greenhouse = user ? data.greenhouses[user.id] ?? null : null;
  return { user, greenhouse, online: data.online, ready, loaded, lastSyncedAt: data.lastSyncedAt, fromCache };
}

/** Starts network watching, the live Firestore listener and the automation timer once. */
export function startEngine() {
  if (typeof window === "undefined") return;
  const holder = globalThis as typeof globalThis & { __greenweekendStarted?: boolean };
  if (holder.__greenweekendStarted) return;
  holder.__greenweekendStarted = true;

  const store = useStore.getState();

  // M8: Capacitor's Network plugin reports real connectivity on Android and
  // falls back to the browser's online/offline events on the web.
  void Network.getStatus()
    .then((status) => useStore.getState().setOnline(status.connected))
    .catch(() => useStore.getState().setOnline(navigator.onLine));
  void Network.addListener("networkStatusChange", (status) => useStore.getState().setOnline(status.connected)).catch(() => {
    window.addEventListener("offline", () => useStore.getState().setOnline(false));
    window.addEventListener("online", () => useStore.getState().setOnline(true));
  });

  window.setInterval(() => useStore.getState().runAutomation(), ENGINE_INTERVAL_MS);

  if (useFirebase) {
    subscribeGreenhouse((snapshot) => applySnapshotRef?.(snapshot));
    void bootstrapFirebaseSession()
      .then((session) => useStore.getState().hydrate(session))
      .catch(() => useStore.getState().hydrate(api.load()));
  } else {
    const uid = store.data.sessionUserId;
    if (uid) useStore.getState().runAutomation();
  }
}
