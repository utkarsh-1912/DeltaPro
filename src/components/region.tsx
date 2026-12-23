"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { DEFAULT_REGION, countryName, dayNames, formatAgo, formatDay, formatDayRange, formatMoment, formatMoney, formatNumber, localNow, type DayStyle } from "@/lib/region";

/** The organization's region with formatters bound to it. Always use these instead of writing a currency, locale or date pattern. */
export function useRegion() {
  const { data } = useSession();
  const region = data?.user?.region ?? DEFAULT_REGION;
  return React.useMemo(() => ({
    region,
    money: (amount: number | null | undefined, currency = region.currency, opts?: { whole?: boolean }) => formatMoney(amount, currency, region, opts),
    number: (n: number, max?: number) => formatNumber(n, region, max),
    /** Calendar days: leave, holidays, rota days. */
    day: (v: string | Date, style?: DayStyle) => formatDay(v, region, style),
    range: (a: string | Date, b: string | Date, style?: DayStyle) => formatDayRange(a, b, region, style),
    /** Moments: clock-ins, created at. */
    moment: (v: string | Date, style?: "time" | "dateTime" | "date", timezone = region.timezone) => formatMoment(v, { locale: region.locale, timezone }, style),
    ago: (v: string | Date) => formatAgo(v, region),
    /** Today's date where the organization (or the given timezone) is. */
    today: (timezone = region.timezone) => localNow(timezone).day,
    weekdays: (style?: "narrow" | "short" | "long") => dayNames(region, style),
    country: (code: string) => countryName(code, region.locale),
  }), [region]);
}
