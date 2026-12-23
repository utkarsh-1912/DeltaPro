"use client";

import * as React from "react";
import { localNow } from "@/lib/region";
import { useRegion } from "@/components/region";

/** The current time, refreshed every 30 seconds. One per page, passed down. */
export function useNow() {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** A person's own clock, with the day when it isn't the viewer's. */
export function LocalTime({ timezone, viewerTimezone, now }: { timezone: string; viewerTimezone: string; now: Date }) {
  const { moment, day } = useRegion();
  const theirs = localNow(timezone, now).day;
  return (
    <time dateTime={now.toISOString()} title={timezone} className="whitespace-nowrap tabular-nums">
      {moment(now, "time", timezone)}{theirs !== localNow(viewerTimezone, now).day && `, ${day(theirs, "weekday")}`}
    </time>
  );
}
