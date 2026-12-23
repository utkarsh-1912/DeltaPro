"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { turnOffPush } from "@/components/push";
import { useTheme } from "next-themes";
import { motion, AnimatePresence } from "framer-motion";
import { Command as CommandPrimitive } from "cmdk";
import { AlertCircle, ArrowRight, Bell, Briefcase, Building2, Check, CheckCircle2, CheckSquare, ChevronRight, ChevronsUpDown, CornerDownLeft, FileText, HelpCircle, LogOut, Menu, Monitor, Moon, PanelLeft, Plus, Search, Sun, Trash2, User as UserIcon, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AskIcon, Logo } from "@/components/brand";
import { useRegion } from "@/components/region";
import { ModuleIcon } from "@/components/module-icons";
import { AssistantProvider, useAssistant } from "@/components/assistant";
import { ModuleTray } from "@/components/module-tray";
import { PersonAvatar } from "@/components/page";
import { AUTH_PAGES, PUBLIC_PAGES } from "@/lib/public-routes";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------- Navigation model

type NavEntry = { href: string; icon: string; label: string; roles?: string[]; exact?: boolean; keywords?: string };
type NavGroup = { title: string; items: NavEntry[] };

const MANAGERS = ["ADMIN", "HR", "PM"];
const PEOPLE_ADMINS = ["ADMIN", "HR"];

export const NAV: NavGroup[] = [
  { title: "", items: [{ href: "/dashboard", icon: "home", label: "Home", exact: true, keywords: "dashboard overview" }] },
  {
    title: "People",
    items: [
      { href: "/employees", icon: "directory", label: "Directory", keywords: "employees staff people" },
      { href: "/attendance", icon: "attendance", label: "Attendance", keywords: "clock in out timesheet" },
      { href: "/leave", icon: "timeoff", label: "Time off", keywords: "leave vacation holiday request" },
      { href: "/holidays", icon: "holidays", label: "Holidays" },
      { href: "/onboarding", icon: "onboarding", label: "Onboarding", keywords: "offboarding checklist" },
      { href: "/documents", icon: "documents", label: "Documents", keywords: "policies files" },
    ],
  },
  {
    title: "Scheduling",
    items: [
      { href: "/live", icon: "live", label: "Live floor", keywords: "who is on shift now late dial" },
      { href: "/rota", icon: "rota", label: "Shift rota", keywords: "schedule roster shifts generate publish" },
      { href: "/weekend", icon: "weekend", label: "Weekend cover", keywords: "saturday sunday friday days off on call" },
      { href: "/support", icon: "support", label: "Support duty", keywords: "adhoc ad-hoc" },
      { href: "/cover", icon: "cover", label: "Cover", keywords: "call out sick stand-in absence replacement" },
      { href: "/swaps", icon: "swaps", label: "Swap requests", keywords: "trade shift" },
      { href: "/matrix", icon: "insights", label: "Rota insights", keywords: "fairness matrix history analytics" },
    ],
  },
  {
    title: "Pay & growth",
    items: [
      { href: "/payroll", icon: "payroll", label: "Payroll", keywords: "salary payslip" },
      { href: "/invoices", icon: "invoices", label: "Contractor invoices", keywords: "freelancer bill" },
      { href: "/expenses", icon: "expenses", label: "Expenses", keywords: "claims reimbursement" },
      { href: "/assets", icon: "assets", label: "Assets", keywords: "laptop equipment" },
      { href: "/performance", icon: "performance", label: "Performance", keywords: "goals okr review feedback" },
    ],
  },
  {
    title: "Work",
    items: [
      { href: "/projects", icon: "projects", label: "Projects" },
      { href: "/tasks", icon: "tasks", label: "Tasks" },
      { href: "/docs", icon: "knowledge", label: "Knowledge", keywords: "wiki pages" },
    ],
  },
  {
    title: "Admin",
    items: [
      { href: "/admin", icon: "setup", label: "Workforce setup", roles: MANAGERS, keywords: "teams shifts roles geofence" },
      { href: "/organization", icon: "organization", label: "Organization", roles: PEOPLE_ADMINS, keywords: "plan seats locations countries leave policies currency timezone" },
      { href: "/integrations", icon: "integrations", label: "Plugins", roles: PEOPLE_ADMINS, keywords: "integrations slack zoho jira calendar connectors directory" },
      { href: "/connected-apps", icon: "connected", label: "Connected apps", keywords: "ai assistant mcp oauth claude access" },
      { href: "/audit", icon: "audit", label: "Audit log", roles: PEOPLE_ADMINS, keywords: "history changes who" },
      { href: "/settings", icon: "settings", label: "Settings", keywords: "profile password" },
    ],
  },
];

const QUICK_ACTIONS: { label: string; href: string; icon: string; roles?: string[] }[] = [
  { label: "Clock in or out", href: "/attendance", icon: "attendance" },
  { label: "Request time off", href: "/leave?new=1", icon: "timeoff" },
  { label: "Submit an expense", href: "/expenses?new=1", icon: "expenses" },
  { label: "Say I can't work a shift", href: "/cover?new=1", icon: "cover" },
  { label: "Ask for a shift swap", href: "/swaps?new=1", icon: "swaps" },
  { label: "Generate a rota", href: "/rota?generate=1", icon: "rota", roles: MANAGERS },
  { label: "Add a team member", href: "/admin?tab=people", icon: "setup", roles: MANAGERS },
];

const allItems = NAV.flatMap(g => g.items);
/** Database ids mean nothing to people, so the record's own heading names it instead. */
const isId = (segment: string) => /^[a-z0-9]{20,}$/.test(segment);
const labelFor = (segment: string, full: string) => allItems.find(i => i.href === full)?.label ?? ({ oauth: "Connect an app" } as Record<string, string>)[segment] ?? segment.replace(/-/g, " ").replace(/^\w/, c => c.toUpperCase());

// ---------------------------------------------------------------- Command palette

const SEARCH_ICONS: Record<string, React.ComponentType<{ className?: string }>> = { Employee: Users, Project: Briefcase, Task: CheckSquare, Workspace: FileText };

function CommandPalette({ open, onOpenChange, role }: { open: boolean; onOpenChange: (v: boolean) => void; role: string }) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<{ category: string; label: string; subLabel?: string; href: string }[]>([]);

  React.useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  React.useEffect(() => {
    if (query.trim().length < 2) return setResults([]);
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal });
        if (res.ok) setResults(await res.json());
      } catch { }
    }, 200);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [query]);

  const go = (href: string) => { onOpenChange(false); router.push(href); };
  const assistant = useAssistant();
  const allowed = (roles?: string[]) => !roles || roles.includes(role);
  const item = "flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13.5px] text-foreground aria-selected:bg-muted";
  const heading = "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[14vh] max-w-[620px] translate-y-0 gap-0 overflow-hidden p-0 data-[state=open]:slide-in-from-top-2 [&>button]:hidden">
        <DialogTitle className="sr-only">Command menu</DialogTitle>
        <DialogDescription className="sr-only">Jump to a page, run an action or search people, projects and tasks.</DialogDescription>
        <CommandPrimitive loop className="flex flex-col" shouldFilter={true}>
          <div className="flex items-center gap-2.5 border-b px-3.5">
            <Search className="h-4 w-4 text-muted-foreground" />
            <CommandPrimitive.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search or jump to…"
              className="h-12 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-subtle"
            />
            <span className="kbd">Esc</span>
          </div>
          <CommandPrimitive.List className="max-h-[420px] overflow-y-auto p-1.5">
            <CommandPrimitive.Empty className="py-10 text-center text-[13px] text-muted-foreground">Nothing matches “{query}”.</CommandPrimitive.Empty>
            {query.trim().length > 2 && (
              <CommandPrimitive.Group heading="Ask" className={heading} forceMount>
                <CommandPrimitive.Item forceMount value={`ask ${query}`} onSelect={() => { onOpenChange(false); assistant.open(query); }} className={item}>
                  <AskIcon className="h-4 w-4" /><span className="truncate">Ask Delta “{query}”</span><span className="kbd ml-auto">Enter</span>
                </CommandPrimitive.Item>
              </CommandPrimitive.Group>
            )}
            {results.length > 0 && (
              <CommandPrimitive.Group heading="Results" className={heading}>
                {results.map((r, i) => {
                  const Icon = SEARCH_ICONS[r.category] ?? FileText;
                  return (
                    <CommandPrimitive.Item key={`${r.href}-${i}`} value={`${r.label} ${r.subLabel ?? ""} ${query}`} onSelect={() => go(r.href)} className={item}>
                      <Icon className="h-4 w-4 text-muted-foreground" />
                      <span className="truncate">{r.label}</span>
                      {r.subLabel && <span className="truncate text-[12px] text-muted-foreground">{r.subLabel}</span>}
                      <span className="ml-auto text-[11.5px] text-subtle">{r.category}</span>
                    </CommandPrimitive.Item>
                  );
                })}
              </CommandPrimitive.Group>
            )}
            <CommandPrimitive.Group heading="Actions" className={heading}>
              {QUICK_ACTIONS.filter(a => allowed(a.roles)).map(a => (
                <CommandPrimitive.Item key={a.label} value={a.label} onSelect={() => go(a.href)} className={item}>
                  <ModuleIcon name={a.icon} className="h-[18px] w-[18px]" />
                  {a.label}
                </CommandPrimitive.Item>
              ))}
            </CommandPrimitive.Group>
            <CommandPrimitive.Group heading="Go to" className={heading}>
              {allItems.filter(i => allowed(i.roles)).map(i => (
                <CommandPrimitive.Item key={i.href} value={`${i.label} ${i.keywords ?? ""}`} onSelect={() => go(i.href)} className={item}>
                  <ModuleIcon name={i.icon} className="h-[18px] w-[18px]" />
                  {i.label}
                  <ArrowRight className="ml-auto h-3.5 w-3.5 text-subtle" />
                </CommandPrimitive.Item>
              ))}
            </CommandPrimitive.Group>
            <CommandPrimitive.Group heading="Theme" className={heading}>
              {([["Light", "light", Sun], ["Dark", "dark", Moon], ["System", "system", Monitor]] as const).map(([l, v, Icon]) => (
                <CommandPrimitive.Item key={v} value={`theme ${l}`} onSelect={() => { setTheme(v); onOpenChange(false); }} className={item}>
                  <Icon className="h-4 w-4 text-muted-foreground" /> {l} theme
                </CommandPrimitive.Item>
              ))}
            </CommandPrimitive.Group>
          </CommandPrimitive.List>
          <div className="flex items-center gap-4 border-t bg-muted/40 px-3.5 py-2 text-[11.5px] text-muted-foreground">
            <span className="flex items-center gap-1"><span className="kbd">↑</span><span className="kbd">↓</span> move</span>
            <span className="flex items-center gap-1"><span className="kbd"><CornerDownLeft className="h-3 w-3" /></span> open</span>
          </div>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Notifications

type Note = { id: string; title: string; description: string; type: string; read: boolean; createdAt: string };

function Notifications() {
  const fmt = useRegion();
  const [items, setItems] = React.useState<Note[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const unread = items.filter(n => !n.read).length;
  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/notifications");
      if (res.ok) setItems(await res.json());
    } finally {
      setLoaded(true);
    }
  }, []);
  React.useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);
  const markRead = async (id?: string) => {
    await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(id ? { id } : { markAll: true }) });
    load();
  };
  const clear = async (id?: string) => {
    await fetch(`/api/notifications?${id ? `id=${id}` : "all=true"}`, { method: "DELETE" });
    load();
  };
  const icon = (t: string) =>
    t === "success" ? <CheckCircle2 className="h-4 w-4 text-success" /> : t === "alert" ? <AlertCircle className="h-4 w-4 text-warning" /> : t === "task" ? <CheckSquare className="h-4 w-4 text-primary" /> : <Bell className="h-4 w-4 text-muted-foreground" />;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-8 w-8" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
          <Bell className="h-4 w-4" />
          {unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full border-2 border-background bg-primary" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[380px] p-0">
        <div className="flex items-center justify-between border-b px-3.5 py-2.5">
          <p className="text-[13.5px] font-semibold">Notifications {unread > 0 && <span className="ml-1 text-muted-foreground">{unread}</span>}</p>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => markRead()} disabled={!unread}><Check className="h-3.5 w-3.5" /> Read all</Button>
            <Button variant="ghost" size="sm" onClick={() => clear()} disabled={!items.length}><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
        <div className="max-h-[380px] overflow-y-auto">
          {!loaded ? (
            <p className="p-8 text-center text-[13px] text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <div className="p-10 text-center">
              <CheckCircle2 className="mx-auto h-5 w-5 text-success" />
              <p className="mt-2 text-[13.5px] font-medium">You’re all caught up</p>
              <p className="text-[12.5px] text-muted-foreground">Approvals, rota changes and reminders show up here.</p>
            </div>
          ) : (
            <ul className="divide-y">
              {items.map(n => (
                <li key={n.id} className="group flex gap-3 px-3.5 py-3 hover:bg-muted/50">
                  <span className="mt-0.5">{icon(n.type)}</span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-[13px] font-medium", n.read && "text-muted-foreground")}>{n.title}</p>
                    <p className="line-clamp-2 text-[12.5px] text-muted-foreground">{n.description}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[11px] text-subtle">{fmt.ago(n.createdAt)}</span>
                    {!n.read && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                    <div className="flex opacity-0 transition-opacity group-hover:opacity-100">
                      {!n.read && <button onClick={() => markRead(n.id)} aria-label="Mark read" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"><Check className="h-3.5 w-3.5" /></button>}
                      <button onClick={() => clear(n.id)} aria-label="Dismiss" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------- Shell pieces

function ThemeToggle({ className }: { className?: string }) {
  const { setTheme, resolvedTheme } = useTheme();
  const change = (e: React.MouseEvent) => {
    const next = resolvedTheme === "dark" ? "light" : "dark", root = document.documentElement;
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return setTheme(next);
    const box = e.currentTarget.getBoundingClientRect();
    root.style.setProperty("--sx", `${box.x + box.width / 2}px`);
    root.style.setProperty("--sy", `${box.y + box.height / 2}px`);
    root.classList.add("theme-sweep");
    document.startViewTransition(() => {
      flushSync(() => setTheme(next));
      // The theme library sets the class in an effect; the new picture is taken before that.
      root.classList.replace(next === "dark" ? "light" : "dark", next);
    }).finished.finally(() => root.classList.remove("theme-sweep"));
  };
  return (
    <Button variant="ghost" size="icon" aria-label="Toggle dark mode" className={cn("relative h-8 w-8", className)} onClick={change}>
      <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
    </Button>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const parts = pathname.split("/").filter(p => p && !isId(p));
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
      {parts.map((p, i) => {
        const href = "/" + parts.slice(0, i + 1).join("/");
        const last = href === pathname;
        return (
          <React.Fragment key={href}>
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-subtle" />}
            {last || !allItems.some(item => item.href === href) ? (
              <span className={cn("truncate", last ? "font-medium text-foreground" : "text-muted-foreground")}>{labelFor(p, href)}</span>
            ) : (
              <Link href={href} className="truncate text-muted-foreground hover:text-foreground">{labelFor(p, href)}</Link>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
}

function WorkspaceMenu({ collapsed }: { collapsed: boolean }) {
  const { data: session } = useSession();
  const router = useRouter();
  const user = session?.user;
  const org = user?.orgName ?? "DeltaPro";
  const plan = user?.plan;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className={cn("flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-left transition-colors hover:bg-sidebar-accent", collapsed && "justify-center px-0")}>
          <Logo className="h-7 w-7 shrink-0" />
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold text-foreground">{org}</span>
                {plan && <span className="block truncate text-[11.5px] text-muted-foreground">{plan.charAt(0) + plan.slice(1).toLowerCase()} plan</span>}
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 text-subtle" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel className="text-[12px] font-normal text-muted-foreground">{user?.email}</DropdownMenuLabel>
        {PEOPLE_ADMINS.includes(user?.role ?? "") && <DropdownMenuItem onClick={() => router.push("/organization")}><Building2 className="mr-2 h-4 w-4" /> Organization settings</DropdownMenuItem>}
        <DropdownMenuItem onClick={() => router.push("/settings")}><UserIcon className="mr-2 h-4 w-4" /> Your profile</DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/guide")}><HelpCircle className="mr-2 h-4 w-4" /> Help and guides</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={async () => { await turnOffPush(); await signOut({ redirect: false }); router.push("/"); }} className="text-destructive focus:text-destructive">
          <LogOut className="mr-2 h-4 w-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserChip({ collapsed }: { collapsed: boolean }) {
  const { data: session } = useSession();
  const user = session?.user;
  return (
    <Link href="/settings" className={cn("flex h-10 items-center gap-2.5 rounded-md px-2 hover:bg-sidebar-accent", collapsed && "justify-center px-0")} title={collapsed ? user?.name ?? "" : undefined}>
      <PersonAvatar name={user?.name ?? user?.email} image={user?.image} size="sm" />
      {!collapsed && (
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium text-foreground">{user?.name ?? user?.email}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">{(user?.role ?? "USER").charAt(0) + (user?.role ?? "USER").slice(1).toLowerCase()}</span>
        </span>
      )}
    </Link>
  );
}

function SidebarNav({ role, collapsed, onSearch }: { role: string; collapsed: boolean; onSearch: () => void }) {
  const pathname = usePathname();
  const groups = NAV.map(g => ({ ...g, items: g.items.filter(i => !i.roles || i.roles.includes(role)) })).filter(g => g.items.length);
  const isActive = (i: NavEntry) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + "/"));
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground md:bg-transparent">
      <div className={cn("shrink-0 px-2.5 pt-2.5", collapsed && "px-2")}>
        <WorkspaceMenu collapsed={collapsed} />
        <button
          onClick={onSearch}
          className={cn("mt-2 flex h-8 w-full items-center gap-2 rounded-md border bg-background px-2.5 text-[13px] text-muted-foreground shadow-[0_1px_2px_hsl(var(--shadow-color)/.04)] hover:text-foreground", collapsed && "justify-center px-0")}
          aria-label="Search"
        >
          <Search className="h-3.5 w-3.5" />
          {!collapsed && <><span>Search</span><span className="kbd ml-auto">⌘K</span></>}
        </button>
      </div>
      <nav className={cn("flex-1 space-y-4 overflow-y-auto px-2.5 py-3", collapsed && "px-2")} aria-label="Application">
        {groups.map((g, gi) => (
          <div key={g.title || gi}>
            {g.title && (collapsed ? <div className="mx-auto mb-1.5 h-px w-5 bg-border" /> : <p className="mb-1 px-2 text-[11.5px] font-medium text-subtle">{g.title}</p>)}
            <ul className="space-y-px">
              {g.items.map(i => {
                const active = isActive(i);
                return (
                  <li key={i.href}>
                    <Link
                      href={i.href}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? i.label : undefined}
                      className={cn(
                        "relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13.5px] transition-colors",
                        active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/70 hover:text-foreground",
                        collapsed && "justify-center px-0"
                      )}
                    >
                      {active && <motion.span layoutId="nav-active" className="absolute left-0 top-1.5 h-5 w-[3px] rounded-r bg-[linear-gradient(hsl(var(--primary)),hsl(var(--beam)))] shadow-[0_0_12px_hsl(var(--beam)/.8)]" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
                      <ModuleIcon name={i.icon} className="h-[18px] w-[18px]" />
                      {!collapsed && <span className="truncate">{i.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className={cn("shrink-0 border-t p-2.5", collapsed && "p-2")}>
        <UserChip collapsed={collapsed} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Public shell

function PublicShell({ children, pathname }: { children: React.ReactNode; pathname: string }) {
  const [scrolled, setScrolled] = React.useState(false);
  React.useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  if (AUTH_PAGES.includes(pathname)) return <main className="min-h-screen bg-background">{children}</main>;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className={cn("sticky top-0 z-50 border-b transition-colors", scrolled ? "border-border bg-background/85 backdrop-blur-md" : "border-transparent")}>
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2">
            <Logo className="h-7 w-7" />
            <span className="text-[16px] font-semibold tracking-[-0.03em]">DeltaPro</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {[["Product", "/#product"], ["Scheduling", "/#scheduling"], ["Plugins", "/#plugins"], ["Pricing", "/#pricing"], ["Company", "/about"]].map(([l, h]) => (
              <Link key={l} href={h} className="rounded-md px-3 py-1.5 text-[13.5px] text-muted-foreground transition-colors hover:text-foreground">{l}</Link>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><Link href="/login">Sign in</Link></Button>
            <Button asChild size="sm"><Link href="/signup">Start free</Link></Button>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t bg-canvas">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Link href="/" className="flex items-center gap-2"><Logo className="h-7 w-7" /><span className="text-[16px] font-semibold tracking-[-0.03em]">DeltaPro</span></Link>
            <p className="mt-3 max-w-xs text-[13px] text-muted-foreground">People, pay and shifts for teams in any country.</p>
          </div>
          {[
            ["Product", [["Scheduling", "/#scheduling"], ["Attendance", "/#product"], ["Payroll", "/#product"], ["Plugins", "/#plugins"]]],
            ["Company", [["About", "/about"], ["Contact", "/contact"], ["Sign in", "/login"]]],
            ["Legal", [["Privacy", "/privacy"], ["Terms", "/terms"]]],
          ].map(([title, links]) => (
            <div key={title as string}>
              <p className="text-[12.5px] font-medium">{title as string}</p>
              <ul className="mt-3 space-y-2 text-[13px]">
                {(links as string[][]).map(([l, h]) => <li key={l}><Link href={h} className="text-muted-foreground hover:text-foreground">{l}</Link></li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 text-[12px] text-muted-foreground">
            <span>&copy; {new Date().getFullYear()} DeltaLabs by Utkristi.io</span>
            <span>Built for teams everywhere</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- App shell

function AskButton() {
  const { open } = useAssistant();
  return <Button variant="ghost" size="sm" className="text-foreground" onClick={() => open()} title="Ask Delta (Ctrl+J)"><AskIcon /> <span className="hidden sm:inline">Ask</span></Button>;
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { status, data: session } = useSession();
  const role = session?.user?.role ?? "USER";
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobile, setMobile] = React.useState(false);
  const [palette, setPalette] = React.useState(false);

  React.useEffect(() => {
    try { setCollapsed(localStorage.getItem("deltapro.sidebar") === "collapsed"); } catch { }
  }, []);
  React.useEffect(() => setMobile(false), [pathname]);
  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setPalette(v => !v);
      }
      if (e.key === "[" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);
  const toggle = () =>
    setCollapsed(v => {
      try { localStorage.setItem("deltapro.sidebar", v ? "open" : "collapsed"); } catch { }
      return !v;
    });

  if (status === "unauthenticated" || PUBLIC_PAGES.includes(pathname)) {
    return <PublicShell pathname={pathname}>{children}</PublicShell>;
  }

  return (
    <AssistantProvider>
      <div className="relative flex h-screen w-screen overflow-hidden bg-canvas text-foreground">
        <div aria-hidden className="aurora" />
        <aside className="relative hidden shrink-0 transition-[width] duration-200 ease-out md:block" style={{ width: collapsed ? "var(--sidebar-collapsed-width)" : "var(--sidebar-width)" }}>
          <SidebarNav role={role} collapsed={collapsed} onSearch={() => setPalette(true)} />
        </aside>

        <AnimatePresence>
          {mobile && (
            <>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobile(false)} className="fixed inset-0 z-40 bg-foreground/20 md:hidden" />
              <motion.aside initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ type: "spring", damping: 32, stiffness: 320 }} className="fixed inset-y-0 left-0 z-50 w-[272px] border-r shadow-xl md:hidden">
                <SidebarNav role={role} collapsed={false} onSearch={() => setPalette(true)} />
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden md:py-2.5 md:pr-2.5">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background md:rounded-2xl md:border md:bg-background/80 md:shadow-[0_24px_80px_-32px_hsl(var(--shadow-color)/.6)] md:backdrop-blur-xl">
            <header className="flex h-[var(--header-height)] shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-4">
              <div className="flex min-w-0 items-center gap-1.5">
                <Button variant="ghost" size="icon" className="h-8 w-8 md:hidden" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" className="hidden h-8 w-8 md:inline-flex" aria-label="Toggle sidebar" title="Toggle sidebar (Ctrl+[)" onClick={toggle}><PanelLeft className="h-4 w-4" /></Button>
                <div className="mx-1 hidden h-4 w-px bg-border md:block" />
                <Breadcrumbs />
              </div>
              <div className="flex items-center gap-1">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="hidden sm:inline-flex"><Plus className="h-3.5 w-3.5" /> New</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {QUICK_ACTIONS.filter(a => !a.roles || a.roles.includes(role)).map(a => (
                      <DropdownMenuItem key={a.label} asChild><Link href={a.href}><ModuleIcon name={a.icon} className="mr-2 h-[18px] w-[18px]" />{a.label}</Link></DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <AskButton />
                <ModuleTray groups={NAV.map(g => ({ ...g, items: g.items.filter(i => !i.roles || i.roles.includes(role)) })).filter(g => g.items.length)} />
                <Notifications />
                <ThemeToggle />
              </div>
            </header>
            <main className="relative min-h-0 flex-1 overflow-y-auto">
              <div
                key={pathname}
                className="page-enter mx-auto w-full max-w-[1400px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7"
              >
                {children}
              </div>
            </main>
          </div>
        </div>

        <CommandPalette open={palette} onOpenChange={setPalette} role={role} />
      </div>
    </AssistantProvider>
  );
}
