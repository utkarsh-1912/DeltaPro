"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Page kit for the "Orbit" design system. Every authenticated screen is built from these
 * pieces so spacing, type and states stay identical across modules.
 */

export type Crumb = { label: string; href?: string };

/** Compact page header: breadcrumbs, title, one-line description, actions on the right. */
export function PageHeader({
  title,
  description,
  actions,
  crumbs,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  crumbs?: Crumb[];
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0 flex-1 basis-80">
        {crumbs?.length ? (
          <nav aria-label="Breadcrumb" className="mb-1.5 flex items-center gap-1 text-[12px] text-muted-foreground">
            {crumbs.map((c, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ChevronRight className="h-3 w-3 text-subtle" />}
                {c.href ? <Link href={c.href} className="hover:text-foreground">{c.label}</Link> : <span>{c.label}</span>}
              </React.Fragment>
            ))}
          </nav>
        ) : null}
        <h1 className="page-title">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[13.5px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Row of KPI cards. */
export function StatGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  const count = React.Children.toArray(children).length;
  return (
    <div className={cn("grid grid-cols-2 gap-3", count >= 4 ? "xl:grid-cols-4" : count === 3 ? "sm:grid-cols-3" : "", className)}>
      {children}
    </div>
  );
}

const TONE: Record<string, string> = {
  default: "text-muted-foreground",
  info: "text-primary",
  warn: "text-warning",
  danger: "text-destructive",
  ok: "text-success",
};

export function Stat({
  label,
  value,
  hint,
  icon: Icon,
  progress,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  progress?: number;
  tone?: "default" | "info" | "warn" | "danger" | "ok";
}) {
  return (
    <div className="surface p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12.5px] font-medium text-muted-foreground">{label}</p>
        {Icon && (
          <span className={cn("flex h-6 w-6 items-center justify-center rounded-md bg-muted", TONE[tone])}>
            <Icon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <p className="kpi mt-3">{value}</p>
      {hint && <p className={cn("mt-1.5 text-[12px]", tone === "default" ? "text-muted-foreground" : TONE[tone])}>{hint}</p>}
      {progress !== undefined && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted">
          <motion.div
            className="h-full origin-left rounded-full bg-primary"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: Math.max(0, Math.min(1, progress / 100)) }}
            transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
          />
        </div>
      )}
    </div>
  );
}

/** Card section with a header row. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("surface overflow-hidden", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="section-title">{title}</h2>}
            {description && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      {Icon && (
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border bg-muted/60">
          <Icon className="h-[18px] w-[18px] text-muted-foreground" />
        </div>
      )}
      <p className="text-[14px] font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const STATUS_TONES: Record<string, string> = {
  ok: "border-success/25 bg-success/10 text-success",
  warn: "border-warning/25 bg-warning/10 text-warning",
  info: "border-primary/25 bg-accent text-accent-foreground",
  danger: "border-destructive/25 bg-destructive/10 text-destructive",
  muted: "border-border bg-muted text-muted-foreground",
};
const STATUS_MAP: Record<string, keyof typeof STATUS_TONES> = {
  APPROVED: "ok", DONE: "ok", ONLINE: "ok", ACTIVE: "ok", PUBLISHED: "ok", PAID: "ok", REIMBURSED: "ok", COMPLETED: "ok", FINALIZED: "ok",
  PENDING: "warn", PENDING_PEER: "warn", PENDING_MANAGER: "warn", SUBMITTED: "warn", DRAFT: "warn", REVIEW: "warn",
  IN_PROGRESS: "info", OPEN: "info", PROCESSING: "info", ASSIGNED: "info",
  REJECTED: "danger", DECLINED: "danger", FAILED: "danger", OVERDUE: "danger", SUSPENDED: "danger",
  CANCELLED: "muted", OFFLINE: "muted", CLOSED: "muted", ARCHIVED: "muted", RETIRED: "muted",
};

/** Status badge with a leading dot. Colour follows the status word. */
export function StatusPill({ status, label, className }: { status: string; label?: string; className?: string }) {
  const key = status?.toUpperCase?.() ?? "";
  const tone = STATUS_TONES[STATUS_MAP[key] ?? "muted"];
  const text = label ?? key.replace(/_/g, " ").toLowerCase().replace(/^\w/, c => c.toUpperCase());
  return (
    <span className={cn("pill", tone, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full bg-current", key === "ONLINE" && "animate-pulse")} />
      {text}
    </span>
  );
}

/** Neutral or coloured tag. */
export function Tag({ children, color, className }: { children: React.ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={cn("pill", color ? "tint" : "border-border bg-background text-foreground", className)}
      style={color ? ({ "--c": color } as React.CSSProperties) : undefined}
    >
      {children}
    </span>
  );
}

export function FieldLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-[12.5px] font-medium text-foreground">
      {children}
    </label>
  );
}

/** Segmented control for small option sets and in-page tabs. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  disabled,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: LucideIcon; count?: number }[];
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const id = React.useId();
  return (
    <div role="tablist" className={cn("inline-flex rounded-md border bg-muted/70 p-0.5", disabled && "opacity-60")}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "relative flex items-center gap-1.5 rounded-[5px] font-medium transition-colors disabled:cursor-not-allowed",
            size === "sm" ? "h-6 px-2 text-[12px]" : "h-7 px-2.5 text-[13px]",
            value === o.value ? "text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {value === o.value && (
            <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-[5px] border bg-background shadow-[0_1px_2px_hsl(var(--shadow-color)/.08)]" transition={{ type: "spring", stiffness: 600, damping: 40 }} />
          )}
          {o.icon && <o.icon className="relative h-3.5 w-3.5" />}
          <span className="relative">{o.label}</span>
          {o.count !== undefined && <span className="relative rounded bg-muted px-1 text-[11px] tabular-nums text-muted-foreground">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Underlined tabs for switching sections of a page. */
export function PageTabs<T extends string>({ value, onChange, tabs, className }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; count?: number }[]; className?: string }) {
  const id = React.useId();
  return (
    <div role="tablist" className={cn("flex gap-5 border-b", className)}>
      {tabs.map(t => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn("relative -mb-px flex h-9 items-center gap-1.5 text-[13.5px] font-medium transition-colors", value === t.value ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">{t.count}</span>}
          {value === t.value && <motion.span layoutId={`tab-${id}`} className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-foreground" />}
        </button>
      ))}
    </div>
  );
}

const PALETTE = ["#4f46e5", "#0891b2", "#d97706", "#db2777", "#059669", "#7c3aed", "#dc2626", "#2563eb"];
const hueFor = (s: string) => PALETTE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

/** Avatar with coloured initials fallback. */
export function PersonAvatar({ name, image, size = "md", className }: { name?: string | null; image?: string | null; size?: "xs" | "sm" | "md" | "lg" | "xl"; className?: string }) {
  const initials = (name || "?").trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const dim = { xs: "h-5 w-5 text-[9px]", sm: "h-7 w-7 text-[10.5px]", md: "h-8 w-8 text-[11px]", lg: "h-12 w-12 text-sm", xl: "h-16 w-16 text-lg" }[size];
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" className={cn("shrink-0 rounded-full object-cover ring-1 ring-border", dim, className)} />;
  }
  const c = hueFor(name || "?");
  return (
    <div
      className={cn("tint flex shrink-0 items-center justify-center rounded-full font-semibold", dim, className)}
      style={{ "--c": c } as React.CSSProperties}
    >
      {initials}
    </div>
  );
}

/** Toolbar row above tables: filters on the left, actions on the right. */
export function Toolbar({ children, actions, className }: { children?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5", className)}>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Loading placeholder that keeps layout stable. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("relative overflow-hidden rounded-md bg-muted before:absolute before:inset-0 before:-translate-x-full before:animate-[shimmer_1.4s_infinite] before:bg-gradient-to-r before:from-transparent before:via-background/60 before:to-transparent", className)} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-7 w-56" />
      <div className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24" />)}</div>
      <Skeleton className="h-72" />
    </div>
  );
}

/** Inline callout for warnings and tips. */
export function Callout({ tone = "info", title, children, icon: Icon, className }: { tone?: "info" | "warn" | "danger" | "ok"; title?: React.ReactNode; children?: React.ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <div className={cn("flex gap-3 rounded-lg border px-3.5 py-3 text-[13px]", STATUS_TONES[tone], className)}>
      {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0" />}
      <div className="min-w-0 text-foreground">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn("text-muted-foreground", title && "mt-0.5")}>{children}</div>}
      </div>
    </div>
  );
}

/** Label/value pairs for detail panels. */
export function DescriptionList({ items, className }: { items: { label: string; value: React.ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("divide-y", className)}>
      {items.map(i => (
        <div key={i.label} className="grid grid-cols-3 gap-4 px-4 py-2.5 text-[13px]">
          <dt className="text-muted-foreground">{i.label}</dt>
          <dd className="col-span-2 min-w-0 break-words">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Download rows as CSV in the browser. */
export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
