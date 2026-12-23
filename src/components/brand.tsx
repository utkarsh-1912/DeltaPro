import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * The DeltaPro mark: a D whose bowl is the day, split into day and night, with a delta moving into it as "now".
 * scripts/brand-icons.mjs draws the same shapes for the icon files.
 */
export function Logo({ className, busy }: { className?: string; busy?: boolean }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("logo", busy && "logo-busy", className)} strokeWidth="3" strokeLinejoin="round" aria-hidden>
      <path className="logo-day" fill="#8d78ff" stroke="#8d78ff" d="M14.2 7.5H25A16.5 16.5 0 0 1 41.26 21.2H24.83Z" />
      <path className="logo-night" fill="#5a35f0" stroke="#5a35f0" d="M41.26 26.8A16.5 16.5 0 0 1 25 40.5H14.2L24.83 26.8Z" />
      <path className="logo-now" fill="#22d3ee" stroke="#22d3ee" d="M6.5 11.5 17.5 24 6.5 36.5Z" />
    </svg>
  );
}

/** Delta, the assistant: the D as a speech bubble, with a delta inside that moves while it thinks. Marks anything AI does. */
export function AskIcon({ className, busy }: { className?: string; busy?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("shrink-0", className)} aria-hidden>
      <path fill="#7657ff" d="M5.5 1.8H12a9.7 9.7 0 0 1 0 19.4H8.2l-4 2.4A1.1 1.1 0 0 1 2.5 22.7V4.8a3 3 0 0 1 3-3z" />
      <path className={cn(busy && "ask-busy")} fill="#a5f3fc" stroke="#a5f3fc" strokeWidth="2" strokeLinejoin="round" d="M11.5 7.3 15.7 14.7H7.3z" />
    </svg>
  );
}
