import { localNow } from "@/lib/region";

/** Mirrors GET /api/attendance/week. */
export type WeekSession = { id: string; loginTime: string; logoutTime: string | null; isWfh: boolean; status: string; source: string };
export type DayException = "MISSED" | "LATE" | "SHORT" | "EXTRA" | "AUTO_CLOSED";
export type WeekDay = {
  day: string; scheduledMinutes: number; workedMinutes: number; shift: { name: string; start: string; end: string } | null;
  off: "LEAVE" | "AWAY" | "HOLIDAY" | "DAY_OFF" | null; exceptions: DayException[]; sessions: WeekSession[];
};
export type Week = {
  person: { id: string; name: string }; timezone: string; today: string; days: WeekDay[]; workedMinutes: number; scheduledMinutes: number; dailyMinutes: number;
  open: { id: string; loginTime: string; isWfh: boolean } | null;
};

export type AttendanceSettings = {
  geofencingEnabled: boolean; officeLat: number | null; officeLng: number | null; allowedRadius: number;
  wfhAllowed: boolean; maxAccuracyMeters: number; autoLogoutHours: number; autoLogoutOutOfRange: boolean;
};

export type CorrectionType = "CLOCK_IN" | "CLOCK_OUT" | "FULL_DAY";
export type Correction = {
  id: string; userId: string; type: CorrectionType; date: string; reason: string; status: string; timezone: string;
  user: { name: string | null; image: string | null }; approver: { name: string | null } | null;
};
export const CORRECTIONS: { value: CorrectionType; label: string }[] = [
  { value: "CLOCK_IN", label: "Clock-in time" },
  { value: "CLOCK_OUT", label: "Clock-out time" },
  { value: "FULL_DAY", label: "A whole day" },
];
export const correctionLabel = (t: string) => CORRECTIONS.find(c => c.value === t)?.label ?? t;

export const hoursText = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes));
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 60)}h`;
};
export const minutesSince = (from: string, to: string | Date) => Math.max(0, Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 60000));
/** HH:mm on a clock in the timezone, for time inputs and exports. */
export function clockAt(value: string | Date, timezone: string) {
  const { minute } = localNow(timezone, new Date(value));
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/** Asks the browser for the current position. Rejects with a message people can act on. */
export function currentPosition(): Promise<{ latitude: number; longitude: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This browser can’t share your location. Try another browser or your phone."));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => reject(new Error(e.code === e.PERMISSION_DENIED ? "Location access is blocked. Allow it for this site in your browser settings, then try again." : "Your location couldn’t be found. Move near a window and try again.")),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}
