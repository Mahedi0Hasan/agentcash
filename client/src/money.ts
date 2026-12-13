// Money helpers for the client. Amounts are integer paisa; inputs are taka
// strings (Bengali digits accepted), display uses Bangladeshi lakh grouping.

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

export function normalizeDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/** Parse a taka input string to paisa. Empty -> null, invalid -> NaN. */
export function parseTakaToPaisa(raw: string): number | null {
  const s = normalizeDigits(raw).replace(/[,৳\s]/g, "");
  if (s === "" || s === "-" || s === ".") return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

/** Paisa -> plain taka string for an input field. */
export function paisaToInput(paisa: number | null): string {
  if (paisa == null) return "";
  const taka = paisa / 100;
  return Number.isInteger(taka) ? String(taka) : taka.toFixed(2);
}

/** Bangladeshi lakh grouping: 1234567 taka -> "12,34,567". */
export function formatTaka(paisa: number): string {
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(Math.round(paisa));
  const taka = Math.floor(abs / 100);
  const poysha = abs % 100;
  const s = String(taka);
  let grouped: string;
  if (s.length <= 3) {
    grouped = s;
  } else {
    const last3 = s.slice(-3);
    let rest = s.slice(0, -3);
    const parts: string[] = [];
    while (rest.length > 2) {
      parts.unshift(rest.slice(-2));
      rest = rest.slice(0, -2);
    }
    if (rest) parts.unshift(rest);
    grouped = [...parts, last3].join(",");
  }
  return poysha ? `${sign}${grouped}.${String(poysha).padStart(2, "0")}` : `${sign}${grouped}`;
}

export function taka(paisa: number): string {
  return `৳${formatTaka(paisa)}`;
}

const BN_MONTHS = [
  "জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন",
  "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর",
];
const BN_DAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];

export function bengaliDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const day = BN_DAYS[d.getDay()] ?? "";
  const month = BN_MONTHS[d.getMonth()] ?? "";
  return `${day}, ${d.getDate()} ${month} ${d.getFullYear()}`;
}

export function todayLocal(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}
