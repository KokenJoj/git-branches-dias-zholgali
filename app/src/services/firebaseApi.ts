import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { deleteDoc, doc, getDoc, onSnapshot, setDoc, updateDoc } from "firebase/firestore";
import type { Greenhouse, PersistedData, UserRecord } from "../types";
import { emptyData } from "../types";
import { getFirebase, isFirebaseConfigured } from "./firebaseApp";
import { buildSeedGreenhouse, firestoreToGreenhouse, greenhouseToFirestore } from "./greenhouseMapper";
import { ServiceError, type GreenWeekendApi, type SignInInput, type SignUpInput } from "./types";

/** One greenhouse snapshot as the screens need it. */
export interface GreenhouseSnapshot {
  greenhouse: Greenhouse | null;
  /** Data came from the offline cache, not from the server. */
  fromCache: boolean;
  /** Our own write that the server has not confirmed yet. */
  hasPendingWrites: boolean;
  thresholdsRepaired: boolean;
}

type GreenhouseListener = (snapshot: GreenhouseSnapshot) => void;

let authReady: Promise<User | null> | null = null;
let unsubscribeGreenhouse: (() => void) | null = null;
const greenhouseListeners = new Set<GreenhouseListener>();

function mapAuthError(error: unknown): never {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code: string }).code) : "";
  if (code.includes("email-already-in-use")) throw new ServiceError("email-taken", "An account with this email already exists.");
  // One message for an unknown email and a wrong password, so the app never tells which emails have accounts.
  if (
    code.includes("user-not-found") ||
    code.includes("wrong-password") ||
    code.includes("invalid-credential") ||
    code.includes("invalid-login-credentials")
  ) {
    throw new ServiceError("wrong-password", "Incorrect email or password.");
  }
  if (code.includes("invalid-email")) throw new ServiceError("invalid", "Enter a valid email.");
  if (code.includes("weak-password")) throw new ServiceError("invalid", "Password must be at least 6 characters.");
  if (code.includes("network-request-failed")) throw new ServiceError("offline", "No internet connection. Try again when you are online.");
  if (code.includes("too-many-requests")) throw new ServiceError("invalid", "Too many attempts. Wait a minute and try again.");
  throw new ServiceError("invalid", "Firebase request failed.");
}

function toUserRecord(user: User, name?: string): UserRecord {
  return {
    id: user.uid,
    name: name || user.displayName || "Grower",
    email: user.email || "",
    password: "",
  };
}

async function waitForAuth() {
  if (!authReady) {
    const { auth } = getFirebase();
    authReady = new Promise((resolve) => {
      const stop = onAuthStateChanged(auth, (user) => {
        stop();
        resolve(user);
      });
    });
  }
  return authReady;
}

function greenhouseRef(uid: string) {
  return doc(getFirebase().db, "greenhouses", uid);
}

function userRef(uid: string) {
  return doc(getFirebase().db, "users", uid);
}

async function readGreenhouse(uid: string) {
  const snap = await getDoc(greenhouseRef(uid));
  if (!snap.exists()) return null;
  return firestoreToGreenhouse(snap.data() as Record<string, unknown>).greenhouse;
}

function notifyGreenhouse(snapshot: GreenhouseSnapshot) {
  for (const listener of greenhouseListeners) listener(snapshot);
}

export function subscribeGreenhouse(listener: GreenhouseListener) {
  greenhouseListeners.add(listener);
  return () => greenhouseListeners.delete(listener);
}

/**
 * Live sync (M2): Firestore pushes every change of greenhouses/{uid} to the app,
 * including edits made by hand in the Firebase console. No refresh needed.
 */
export function watchUserGreenhouse(uid: string | null) {
  unsubscribeGreenhouse?.();
  unsubscribeGreenhouse = null;
  if (!uid) {
    notifyGreenhouse({ greenhouse: null, fromCache: false, hasPendingWrites: false, thresholdsRepaired: false });
    return;
  }
  unsubscribeGreenhouse = onSnapshot(
    greenhouseRef(uid),
    { includeMetadataChanges: true },
    (snap) => {
      const meta = { fromCache: snap.metadata.fromCache, hasPendingWrites: snap.metadata.hasPendingWrites };
      if (!snap.exists()) {
        notifyGreenhouse({ greenhouse: null, ...meta, thresholdsRepaired: false });
        return;
      }
      const mapped = firestoreToGreenhouse(snap.data() as Record<string, unknown>);
      notifyGreenhouse({ greenhouse: mapped.greenhouse, ...meta, thresholdsRepaired: mapped.thresholdsRepaired });
    },
    () => {
      // Permission errors (e.g. signed out elsewhere). Network loss does not end up here:
      // Firestore keeps serving the cache and reconnects by itself.
      notifyGreenhouse({ greenhouse: null, fromCache: true, hasPendingWrites: false, thresholdsRepaired: false });
    },
  );
}

/**
 * Writes only the given fields (dot paths such as "devices.irrigation").
 * Resolves when the server has confirmed the write.
 */
export async function updateGreenhouseFields(uid: string, fields: Record<string, unknown>) {
  await updateDoc(greenhouseRef(uid), fields);
}

async function buildSession(user: User): Promise<PersistedData> {
  let name = user.displayName || "Grower";
  try {
    const profile = await getDoc(userRef(user.uid));
    if (profile.exists()) name = String((profile.data() as { name?: string }).name || name);
  } catch {
    // Offline and not cached yet: the display name is enough.
  }
  let greenhouse: Greenhouse | null = null;
  try {
    greenhouse = await readGreenhouse(user.uid);
  } catch {
    // The live listener fills it in from the cache or once the connection returns.
  }
  return {
    ...emptyData(),
    users: [toUserRecord(user, name)],
    sessionUserId: user.uid,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    greenhouses: greenhouse ? { [user.uid]: greenhouse } : {},
  };
}

export const firebaseApi: GreenWeekendApi = {
  load() {
    if (!isFirebaseConfigured()) {
      throw new ServiceError("not-configured", "Firebase config is missing");
    }
    return emptyData();
  },

  persist() {
    // Firebase mode writes field patches through updateGreenhouseFields instead.
  },

  async signUp(_data, input: SignUpInput) {
    try {
      const { auth } = getFirebase();
      const credential = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
      await updateProfile(credential.user, { displayName: input.name.trim() });
      await setDoc(userRef(credential.user.uid), {
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        createdAt: Date.now(),
      });
      const session = await buildSession(credential.user);
      watchUserGreenhouse(credential.user.uid);
      return session;
    } catch (error) {
      mapAuthError(error);
    }
  },

  async signIn(_data, input: SignInInput) {
    try {
      const { auth } = getFirebase();
      const credential = await signInWithEmailAndPassword(auth, input.email.trim(), input.password);
      const session = await buildSession(credential.user);
      watchUserGreenhouse(credential.user.uid);
      return session;
    } catch (error) {
      mapAuthError(error);
    }
  },

  async signOut() {
    const { auth } = getFirebase();
    watchUserGreenhouse(null);
    await firebaseSignOut(auth);
    return emptyData();
  },
};

/**
 * App start: restores the saved login (works offline) and opens the live
 * listener. It does not wait for the server, so the app opens at once; the
 * greenhouse arrives through the listener, from the offline cache first.
 */
export async function bootstrapFirebaseSession(): Promise<PersistedData> {
  if (!isFirebaseConfigured()) return emptyData();
  const user = await waitForAuth();
  if (!user) return emptyData();
  watchUserGreenhouse(user.uid);
  return {
    ...emptyData(),
    users: [toUserRecord(user)],
    sessionUserId: user.uid,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
  };
}

/** Pairing with code DW-12 creates the greenhouse document with test data (7 days of history). */
export async function ensureSeedGreenhouse(uid: string, name: string, code: string) {
  const existing = await readGreenhouse(uid);
  if (existing) return existing;
  const seeded = buildSeedGreenhouse(name, code);
  await setDoc(greenhouseRef(uid), greenhouseToFirestore(seeded));
  return seeded;
}

export async function removeGreenhouse(uid: string) {
  await deleteDoc(greenhouseRef(uid));
}
