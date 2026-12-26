import * as Location from "expo-location";
import { MeasureError, QUICK_FIX_MAX_AGE_MS, type Fix } from "../logic/exit";
import { askIfNeeded } from "../logic/permission";

const TIMEOUT_MS = 10_000;

export async function ensureLocationReady(): Promise<void> {
  const { status } = await askIfNeeded(Location.getForegroundPermissionsAsync, Location.requestForegroundPermissionsAsync);
  if (status !== "granted") throw new MeasureError("PERMISSION_DENIED");
  if (!(await Location.hasServicesEnabledAsync())) throw new MeasureError("GPS_OFF");
}

/** Một lần đo mới, kèm sai số, giờ đo và cờ vị trí giả của Android. */
export async function measureFix(): Promise<Fix> {
  if (!(await Location.hasServicesEnabledAsync())) throw new MeasureError("GPS_OFF");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest, mayShowUserSettingsDialog: false }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new MeasureError("GPS_UNAVAILABLE")), TIMEOUT_MS);
      }),
    ]);
    const { latitude, longitude, accuracy } = pos.coords;
    if (accuracy === null) throw new MeasureError("GPS_ACCURACY_LOW");
    return {
      lat: latitude,
      lng: longitude,
      accuracy_m: Math.round(accuracy * 10) / 10,
      measured_at: new Date(pos.timestamp).toISOString(),
      mocked: !!pos.mocked,
    };
  } catch (err) {
    throw err instanceof MeasureError ? err : new MeasureError("GPS_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
  }
}

/** Vị trí có sẵn trên máy cho tín hiệu báo POS; không hỏi quyền, không đo mới. */
export const signalPosition = {
  granted: async () => (await Location.getForegroundPermissionsAsync()).granted,
  lastKnown: () => Location.getLastKnownPositionAsync({ maxAge: QUICK_FIX_MAX_AGE_MS }),
};
