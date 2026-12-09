import { isFirebaseConfigured } from "./firebaseApp";
import { firebaseApi } from "./firebaseApi";
import { localApi } from "./localApi";

export const useFirebase = isFirebaseConfigured();
export const api = useFirebase ? firebaseApi : localApi;

export { firebaseApi } from "./firebaseApi";
export { localApi } from "./localApi";
export { isFirebaseConfigured } from "./firebaseApp";
export {
  bootstrapFirebaseSession,
  ensureSeedGreenhouse,
  removeGreenhouse,
  subscribeGreenhouse,
  updateGreenhouseFields,
  watchUserGreenhouse,
} from "./firebaseApi";
export type { GreenhouseSnapshot } from "./firebaseApi";
export { MAX_PHOTOS, MAX_PHOTO_CHARS } from "./greenhouseMapper";
export { ServiceError } from "./types";
export type { GreenWeekendApi, SignInInput, SignUpInput } from "./types";
