/** Countries, money, dates and working weeks. Safe in the browser and on the server. */

export type Region = {
    country: string;    // ISO 3166-1 alpha-2
    currency: string;   // ISO 4217
    timezone: string;   // IANA
    locale: string;     // BCP 47
    workDays: number[]; // 0 = Sunday
    weekStart: number;
    weeklyHours: number;
};

export const DEFAULT_REGION: Region = { country: "US", currency: "USD", timezone: "UTC", locale: "en-US", workDays: [1, 2, 3, 4, 5], weekStart: 1, weeklyHours: 40 };

const SUN_THU = [0, 1, 2, 3, 4];
type Country = { code: string; currency: string; timezone: string; locale: string; workDays: number[]; weekStart: number };

// code, currency, main timezone, locale. Suggestions for new organizations and locations; all can be changed.
const DATA = `AE AED Asia/Dubai en-AE|AR ARS America/Argentina/Buenos_Aires es-AR|AT EUR Europe/Vienna de-AT|AU AUD Australia/Sydney en-AU|BD BDT Asia/Dhaka en-BD|BE EUR Europe/Brussels nl-BE|BG EUR Europe/Sofia bg-BG|BR BRL America/Sao_Paulo pt-BR|CA CAD America/Toronto en-CA|CH CHF Europe/Zurich de-CH|CL CLP America/Santiago es-CL|CN CNY Asia/Shanghai zh-CN|CO COP America/Bogota es-CO|CR CRC America/Costa_Rica es-CR|CZ CZK Europe/Prague cs-CZ|DE EUR Europe/Berlin de-DE|DK DKK Europe/Copenhagen da-DK|EE EUR Europe/Tallinn et-EE|EG EGP Africa/Cairo ar-EG|ES EUR Europe/Madrid es-ES|FI EUR Europe/Helsinki fi-FI|FR EUR Europe/Paris fr-FR|GB GBP Europe/London en-GB|GH GHS Africa/Accra en-GH|GR EUR Europe/Athens el-GR|HK HKD Asia/Hong_Kong en-HK|HR EUR Europe/Zagreb hr-HR|HU HUF Europe/Budapest hu-HU|ID IDR Asia/Jakarta id-ID|IE EUR Europe/Dublin en-IE|IL ILS Asia/Jerusalem he-IL|IN INR Asia/Kolkata en-IN|IT EUR Europe/Rome it-IT|JP JPY Asia/Tokyo ja-JP|KE KES Africa/Nairobi en-KE|KR KRW Asia/Seoul ko-KR|LK LKR Asia/Colombo en-LK|LT EUR Europe/Vilnius lt-LT|LU EUR Europe/Luxembourg fr-LU|LV EUR Europe/Riga lv-LV|MA MAD Africa/Casablanca fr-MA|MX MXN America/Mexico_City es-MX|MY MYR Asia/Kuala_Lumpur en-MY|NG NGN Africa/Lagos en-NG|NL EUR Europe/Amsterdam nl-NL|NO NOK Europe/Oslo nb-NO|NP NPR Asia/Kathmandu en-NP|NZ NZD Pacific/Auckland en-NZ|PE PEN America/Lima es-PE|PH PHP Asia/Manila en-PH|PK PKR Asia/Karachi en-PK|PL PLN Europe/Warsaw pl-PL|PT EUR Europe/Lisbon pt-PT|QA QAR Asia/Qatar en-QA|RO RON Europe/Bucharest ro-RO|RS RSD Europe/Belgrade sr-RS|SA SAR Asia/Riyadh en-SA|SE SEK Europe/Stockholm sv-SE|SG SGD Asia/Singapore en-SG|SI EUR Europe/Ljubljana sl-SI|SK EUR Europe/Bratislava sk-SK|TH THB Asia/Bangkok th-TH|TR TRY Europe/Istanbul tr-TR|TW TWD Asia/Taipei zh-TW|UA UAH Europe/Kyiv uk-UA|US USD America/New_York en-US|UY UYU America/Montevideo es-UY|VN VND Asia/Ho_Chi_Minh vi-VN|ZA ZAR Africa/Johannesburg en-ZA`;
export const COUNTRIES: Country[] = DATA.split("|").map(row => {
    const [code, currency, timezone, locale] = row.split(" ");
    const sunday = ["SA", "EG", "IL", "QA", "BD"].includes(code);
    return { code, currency, timezone, locale, workDays: sunday ? SUN_THU : [1, 2, 3, 4, 5], weekStart: sunday || ["US", "CA", "BR", "MX", "JP", "KR", "IN", "ZA", "PH", "TH", "TW", "HK", "ID", "SG", "PK", "PE", "CO"].includes(code) ? 0 : 1 };
});
const BY_CODE = new Map(COUNTRIES.map(c => [c.code, c]));
export const countryInfo = (code: string | null | undefined) => (code ? BY_CODE.get(code) : undefined);
export const isCountry = (code: string) => BY_CODE.has(code);

const cached = <T>(make: (key: string) => T) => { const m = new Map<string, T>(); return (key: string) => { let v = m.get(key); if (v === undefined) m.set(key, (v = make(key))); return v; }; };
const names = cached(l => new Intl.DisplayNames([l], { type: "region" }));
const numbers = cached(k => { const [l, c, d] = k.split("|"); return new Intl.NumberFormat(l, { style: "currency", currency: c, ...(d ? { minimumFractionDigits: Number(d), maximumFractionDigits: Number(d) } : {}) }); });
const dates = cached(k => { const [l, o] = k.split("|"); return new Intl.DateTimeFormat(l, JSON.parse(o)); });

export function countryName(code: string, locale = "en"): string {
    try { return names(locale).of(code) ?? code; } catch { return code; }
}
export const isCurrency = (c: string) => /^[A-Z]{3}$/.test(c) && Intl.supportedValuesOf("currency").includes(c);
export function isTimezone(tz: string): boolean {
    try { new Intl.DateTimeFormat("en", { timeZone: tz }); return !!tz; } catch { return false; }
}
export function isLocale(l: string): boolean {
    try { return Intl.DateTimeFormat.supportedLocalesOf([l]).length > 0; } catch { return false; }
}

/** Amount in its own currency. `whole` drops the decimals, for headline figures. */
export function formatMoney(amount: number | null | undefined, currency: string, region: Pick<Region, "locale">, opts: { whole?: boolean } = {}): string {
    if (amount === null || amount === undefined || Number.isNaN(amount)) return "—";
    try { return numbers(`${region.locale}|${currency}|${opts.whole ? 0 : ""}`).format(amount); } catch { return `${amount} ${currency}`; }
}
export const formatNumber = (n: number, region: Pick<Region, "locale">, max = 2) => new Intl.NumberFormat(region.locale, { maximumFractionDigits: max }).format(n);

export type DayStyle = "short" | "medium" | "long" | "weekday" | "month";
const DAY: Record<DayStyle, Intl.DateTimeFormatOptions> = {
    short: { day: "numeric", month: "short" },
    medium: { day: "numeric", month: "short", year: "numeric" },
    long: { weekday: "long", day: "numeric", month: "long", year: "numeric" },
    weekday: { weekday: "short", day: "numeric", month: "short" },
    month: { month: "long", year: "numeric" },
};
/** A calendar day (leave, holidays, rota days): "2027-01-05", or a Date at UTC midnight. The same for every viewer. */
export function formatDay(value: string | Date, region: Pick<Region, "locale">, style: DayStyle = "medium"): string {
    const d = typeof value === "string" ? new Date(value.length === 7 ? `${value}-01T00:00:00Z` : value.length === 10 ? `${value}T00:00:00Z` : value) : value;
    return Number.isNaN(d.getTime()) ? "—" : dates(`${region.locale}|${JSON.stringify({ ...DAY[style], timeZone: "UTC" })}`).format(d);
}
export function formatDayRange(from: string | Date, to: string | Date, region: Pick<Region, "locale">, style: DayStyle = "medium"): string {
    const a = formatDay(from, region, style), b = formatDay(to, region, style);
    return a === b ? a : `${formatDay(from, region, new Date(from).getUTCFullYear() === new Date(to).getUTCFullYear() && style === "medium" ? "short" : style)} – ${b}`;
}
/** A moment (clock-in, created at), in a timezone. */
export function formatMoment(value: string | Date, region: Pick<Region, "locale" | "timezone">, style: "time" | "dateTime" | "date" = "dateTime"): string {
    const o: Intl.DateTimeFormatOptions = style === "time" ? { hour: "numeric", minute: "2-digit" } : style === "date" ? DAY.medium : { ...DAY.medium, hour: "numeric", minute: "2-digit" };
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "—" : dates(`${region.locale}|${JSON.stringify({ ...o, timeZone: region.timezone })}`).format(d);
}
/** Date and minute of the day on the clock in a timezone. */
export function localNow(timezone: string, at = new Date()) {
    const p = Object.fromEntries(dates(`en-CA|${JSON.stringify({ timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`).formatToParts(at).map(x => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
/** "3 days ago", in the organization's language. */
export function formatAgo(value: string | Date, region: Pick<Region, "locale">, now = Date.now()): string {
    const s = (new Date(value).getTime() - now) / 1000;
    if (Number.isNaN(s)) return "—";
    const [n, unit] = ([[31536000, "year"], [2592000, "month"], [604800, "week"], [86400, "day"], [3600, "hour"], [60, "minute"]] as const).find(([size]) => Math.abs(s) >= size) ?? ([1, "second"] as const);
    return new Intl.RelativeTimeFormat(region.locale, { numeric: "auto", style: "short" }).format(unit === "second" ? 0 : Math.round(s / n), unit);
}
/** Weekday names, starting at Sunday. 2023-01-01 was one. */
export const dayNames = (region: Pick<Region, "locale">, weekday: "narrow" | "short" | "long" = "short") =>
    [0, 1, 2, 3, 4, 5, 6].map(d => dates(`${region.locale}|${JSON.stringify({ weekday, timeZone: "UTC" })}`).format(new Date(Date.UTC(2023, 0, 1 + d))));
export const isWorkDay = (day: Date, region: Pick<Region, "workDays">) => region.workDays.includes(day.getUTCDay());

/** Pull the region out of an Organization row. */
export const regionOf = (o: Region): Region => ({ country: o.country, currency: o.currency, timezone: o.timezone, locale: o.locale, workDays: o.workDays, weekStart: o.weekStart, weeklyHours: o.weeklyHours });
