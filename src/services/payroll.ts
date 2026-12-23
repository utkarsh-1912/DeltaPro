import { LeaveStatus, Prisma, WorkerType, type Organization } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { countryName, formatDay, formatMoney, regionOf } from "@/lib/region";
import { openField, sealField } from "@/integrations/crypto";
import { describePacks, packFor } from "./payroll-packs";
import { assertAmount, assertCurrency, roundMoney } from "./payroll-packs/money";
import type { PayLine, PayrollPack, RegisterRow } from "./payroll-packs/types";
import { regionForUser, workingDaysFor } from "./region";

const DAY = 86400000;
const PERSON = { id: true, name: true, email: true, image: true } as const;
const EMPLOYEE_ONLY: Prisma.UserWhereInput = { OR: [{ profile: { is: null } }, { profile: { is: { workerType: WorkerType.EMPLOYEE } } }] };

function monthRange(month: string) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
    if (!m) throw new HttpError(400, "The month must look like 2026-10.");
    const from = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
    const to = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0));
    return { from, to, daysInMonth: to.getUTCDate() };
}

/** The calendar day (yyyy-MM-dd) of a moment, where the person is. */
const dayIn = (moment: Date, timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(moment);
const earlier = (a: Date, b: Date) => (a < b ? a : b);
const later = (a: Date, b: Date) => (a > b ? a : b);

const assertPayrollAdmin = (actor: SessionUser) => {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can manage payroll.");
};

// ---------- Salaries ----------

/** Ties an encrypted value to its person and field, so it can't be read from anyone else's row. */
const identifierOwner = (userId: string, key: string) => `SalaryStructure:${userId}:${key}`;
const sealed = (identifiers: Prisma.JsonValue) => (identifiers ?? {}) as Record<string, string>;

const openIdentifiers = (userId: string, identifiers: Prisma.JsonValue): Record<string, string | null> =>
    Object.fromEntries(Object.entries(sealed(identifiers)).map(([k, v]) => [k, openField(v, identifierOwner(userId, k))]));

/** What stays when a person's data is erased: tax identifiers, which employers must keep, but no bank details. */
export function withoutBankDetails(country: string, identifiers: Prisma.JsonValue): Record<string, string> {
    const tax = new Set(packFor(country).identifiers.filter(f => f.kind === "tax").map(f => f.key));
    return Object.fromEntries(Object.entries(sealed(identifiers)).filter(([k]) => tax.has(k)));
}

function maskedIdentifiers(userId: string, identifiers: Prisma.JsonValue): Record<string, string> {
    return Object.fromEntries(Object.entries(openIdentifiers(userId, identifiers)).flatMap(([k, v]) => (v ? [[k, v.length > 6 ? `••••${v.slice(-4)}` : "••••"]] : [])));
}

const parsedSettings = (pack: PayrollPack, settings: unknown) => {
    const r = pack.schema.safeParse(settings ?? {});
    return r.success ? r.data : null;
};

/** Every active employee with their salary, or null, and what the salary form needs for each country. */
export async function listSalaries(actor: SessionUser, org: Organization) {
    assertPayrollAdmin(actor);
    const users = await prisma.user.findMany({
        where: { isActive: true, ...EMPLOYEE_ONLY },
        select: { ...PERSON, profile: { select: { employeeId: true, department: true, designation: true, location: { select: { name: true, country: true, currency: true } } } }, salaryStructure: true },
        orderBy: { name: "asc" },
    });
    const now = new Date().toISOString().slice(0, 7);
    const people = users.map(({ salaryStructure: s, ...u }) => {
        const suggested = { country: u.profile?.location?.country ?? org.country, currency: u.profile?.location?.currency ?? org.currency };
        if (!s) return { ...u, suggested, salary: null };
        const pack = packFor(s.country);
        const settings = parsedSettings(pack, s.settings);
        const monthlyGross = settings && pack.calculate({ currency: s.currency, annualAmount: s.annualAmount, settings, month: now, daysInMonth: 30, unpaidDays: 0 }).monthlyGross;
        return {
            ...u, suggested,
            salary: { country: s.country, currency: s.currency, annualAmount: s.annualAmount, settings: settings ?? {}, identifiers: maskedIdentifiers(u.id, s.identifiers), monthlyGross: monthlyGross === null ? null : roundMoney(monthlyGross, s.currency) },
        };
    });
    return { people, packs: describePacks() };
}

export type SalaryInput = {
    country: string; currency: string; annualAmount: number; settings?: Record<string, unknown>;
    /** Left out keeps what is saved, null removes it. */
    identifiers?: Record<string, string | null>;
};

export async function saveSalary(actor: SessionUser, userId: string, input: SalaryInput) {
    assertPayrollAdmin(actor);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { profile: { select: { workerType: true } }, salaryStructure: true } });
    if (!user) throw new HttpError(404, "Employee not found.");
    if (user.profile && user.profile.workerType !== WorkerType.EMPLOYEE) throw new HttpError(409, "Only employees are paid through payroll. Contractors send invoices, and a partner pays people employed through it.");
    const pack = packFor(input.country);
    if (pack.currency && pack.currency !== input.currency) throw new HttpError(400, `${pack.name} payroll works in ${pack.currency}. Enter the salary in ${pack.currency}.`);
    assertAmount(input.annualAmount, input.currency);
    const parsed = pack.schema.safeParse(input.settings ?? {});
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = pack.settings.find(f => f.key === issue.path[0]);
        throw new HttpError(400, `${field?.label ?? "Settings"}: ${issue.message}.`);
    }

    // Another country's identifiers mean nothing here, so moving country starts again.
    const identifiers = user.salaryStructure?.country === input.country ? { ...sealed(user.salaryStructure.identifiers) } : {};
    const changed: string[] = [];
    for (const [key, raw] of Object.entries(input.identifiers ?? {})) {
        const field = pack.identifiers.find(f => f.key === key);
        if (!field) throw new HttpError(400, `${pack.name} payroll has no field called ${key}.`);
        changed.push(key);
        const value = raw && (field.uppercase ? raw.trim().toUpperCase() : raw.trim());
        if (!value) { delete identifiers[key]; continue; }
        if (!new RegExp(field.pattern).test(value)) throw new HttpError(400, `${field.label} ${field.rule}.`);
        identifiers[key] = sealField(value, identifierOwner(userId, key))!;
    }
    const data = { country: input.country, currency: input.currency, annualAmount: input.annualAmount, settings: parsed.data as Prisma.InputJsonValue, identifiers };
    const saved = await prisma.salaryStructure.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    await audit(prisma, actor.id, "payroll.salary_updated", "SalaryStructure", saved.id, { userId, country: input.country, currency: input.currency, annualAmount: input.annualAmount, identifiersChanged: changed });
    return { country: saved.country, currency: saved.currency, annualAmount: saved.annualAmount, settings: parsed.data, identifiers: maskedIdentifiers(userId, saved.identifiers) };
}

// ---------- Runs ----------

type Totals = {
    people: number; gross: number; deductions: number; reimbursements: number; net: number; employerContributions: number; employerCost: number;
    exceptions: { userId: string; message: string }[];
    /** The currency fxRate converts to, kept because the organization can change its own later. */
    reportingCurrency?: string;
};
const totalsOf = (run: { totals: Prisma.JsonValue }) => (run.totals ?? {}) as Partial<Totals>;

/** A finalized run in the organization's currency, at the rate fixed when it was finalized. Null when there is no such rate. */
function reportingOf(run: { status: string; currency: string; fxRate: number | null; totals: Prisma.JsonValue }, currency: string) {
    if (run.status === "DRAFT") return null;
    const t = totalsOf(run);
    const rate = run.currency === currency ? 1 : t.reportingCurrency === currency ? run.fxRate : null;
    if (rate === null) return null;
    const convert = (n: number | undefined) => roundMoney((n ?? 0) * rate, currency);
    return { gross: convert(t.gross), net: convert(t.net), employerCost: convert(t.employerCost) };
}

const addMonths = (month: string, n: number) => {
    const d = new Date(`${month}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString().slice(0, 7);
};

/** All runs, the countries and currencies people are paid in, and the last 12 months in the reporting currency. */
export async function listPayrollRuns(actor: SessionUser, org: Organization) {
    assertPayrollAdmin(actor);
    const [rows, groups] = await Promise.all([
        prisma.payrollRun.findMany({ orderBy: [{ month: "desc" }, { country: "asc" }, { currency: "asc" }] }),
        prisma.salaryStructure.groupBy({ by: ["country", "currency"], where: { user: { isActive: true, ...EMPLOYEE_ONLY } }, _count: true, orderBy: [{ country: "asc" }, { currency: "asc" }] }),
    ]);
    const thisMonth = dayIn(new Date(), org.timezone).slice(0, 7);
    const runs = rows.map(r => {
        const { people, gross, net, employerCost } = totalsOf(r);
        return { id: r.id, month: r.month, country: r.country, currency: r.currency, status: r.status, fxRate: r.fxRate, finalizedAt: r.finalizedAt, paidAt: r.paidAt, totals: { people: people ?? 0, gross: gross ?? 0, net: net ?? 0, employerCost: employerCost ?? 0 }, reporting: reportingOf(r, org.currency) };
    });
    const recent = runs.filter(r => r.status !== "DRAFT" && r.month > addMonths(thisMonth, -12) && r.month <= thisMonth);
    const sum = (k: "gross" | "net" | "employerCost") => roundMoney(recent.reduce((n, r) => n + (r.reporting?.[k] ?? 0), 0), org.currency);
    return {
        currency: org.currency, thisMonth, runs,
        groups: groups.map(g => ({ country: g.country, currency: g.currency, people: g._count })),
        year: { runs: recent.length, notConverted: recent.filter(r => !r.reporting).length, gross: sum("gross"), net: sum("net"), employerCost: sum("employerCost") },
    };
}

type SlipFigures = { unpaidDays: number; gross: number; totalDeductions: number; reimbursements: number; net: number };
function changesFrom(before: SlipFigures | undefined, now: SlipFigures) {
    if (!before) return ["New this month"];
    const reasons: string[] = [];
    if (before.unpaidDays !== now.unpaidDays) reasons.push(`Unpaid days ${before.unpaidDays} to ${now.unpaidDays}`);
    if (before.gross !== now.gross && before.unpaidDays === now.unpaidDays) reasons.push("Pay changed");
    if (before.totalDeductions !== now.totalDeductions) reasons.push("Deductions changed");
    if (before.reimbursements !== now.reimbursements) reasons.push("Expenses changed");
    return reasons;
}

/** People and claims a draft doesn't include, with the reason. */
async function leftOutOf(run: { country: string; currency: string; month: string }, org: Organization, included: Set<string>) {
    const { to } = monthRange(run.month);
    const region = regionOf(org);
    const [people, claims] = await Promise.all([
        prisma.user.findMany({
            where: { isActive: true, id: { notIn: [...included] } },
            select: { id: true, name: true, profile: { select: { workerType: true, dateOfJoining: true, location: { select: { country: true } } } }, salaryStructure: { select: { country: true, currency: true } } },
            orderBy: { name: "asc" },
        }),
        prisma.expenseClaim.findMany({
            where: { userId: { in: [...included] }, status: "APPROVED", payslipId: null, spentOn: { lte: to }, currency: { not: run.currency } },
            select: { id: true, title: true, amount: true, currency: true, user: { select: { name: true } } },
        }),
    ]);
    return {
        people: people.flatMap(p => {
            const s = p.salaryStructure;
            if (s ? s.country !== run.country || s.currency !== run.currency : (p.profile?.location?.country ?? org.country) !== run.country) return [];
            const type = p.profile?.workerType ?? WorkerType.EMPLOYEE;
            const reason = type === WorkerType.CONTRACTOR ? (s ? "Contractor, paid by invoice" : null)
                : type === WorkerType.EOR ? "Paid by the partner that employs them"
                : !s ? "No salary set"
                : p.profile && p.profile.dateOfJoining > to ? `Joins on ${formatDay(p.profile.dateOfJoining, region)}`
                : "Added after this draft was built, or their salary settings are incomplete";
            return reason ? [{ id: p.id, name: p.name, reason }] : [];
        }),
        claims: claims.map(c => ({ id: c.id, name: c.user.name, title: c.title, amount: c.amount, currency: c.currency, reason: `The claim is in ${c.currency} and this run pays ${run.currency}. Pay it separately, then mark it as paid in Expenses.` })),
    };
}

export async function getPayrollRun(actor: SessionUser, org: Organization, id: string) {
    assertPayrollAdmin(actor);
    const run = await prisma.payrollRun.findUnique({
        where: { id },
        include: { payslips: { include: { user: { select: { ...PERSON, profile: { select: { employeeId: true, department: true } } } } }, orderBy: { user: { name: "asc" } } } },
    });
    if (!run) throw new HttpError(404, "Payroll run not found.");
    const previous = await prisma.payrollRun.findFirst({
        where: { month: addMonths(run.month, -1), country: run.country, currency: run.currency, status: { not: "DRAFT" } },
        include: { payslips: { include: { user: { select: { id: true, name: true } } } } },
    });
    const before = new Map(previous?.payslips.map(p => [p.userId, p]));
    const included = new Set(run.payslips.map(p => p.userId));
    const names = new Map(run.payslips.map(p => [p.userId, p.user.name]));
    const { exceptions = [], ...totals } = totalsOf(run);
    const pack = packFor(run.country);
    return {
        id: run.id, month: run.month, country: run.country, currency: run.currency, status: run.status, fxRate: run.fxRate,
        processedAt: run.processedAt, finalizedAt: run.finalizedAt, paidAt: run.paidAt,
        totals, coverage: pack.coverage, packName: pack.name, exports: (pack.exports ?? []).map(({ id: key, label }) => ({ id: key, label })),
        reportingCurrency: org.currency, reporting: reportingOf(run, org.currency),
        previousMonth: previous?.month ?? null,
        payslips: run.payslips.map(p => ({
            id: p.id, user: p.user, workingDays: p.workingDays, paidDays: p.paidDays, unpaidDays: p.unpaidDays,
            gross: p.gross, totalDeductions: p.totalDeductions, reimbursements: p.reimbursements, net: p.net,
            previousNet: before.get(p.userId)?.net ?? null,
            changes: previous ? changesFrom(before.get(p.userId), p) : [],
        })),
        gone: (previous?.payslips ?? []).filter(p => !included.has(p.userId)).map(p => ({ id: p.userId, name: p.user.name, previousNet: p.net })),
        exceptions: exceptions.map(e => ({ ...e, name: names.get(e.userId) ?? null })),
        leftOut: run.status === "DRAFT" ? await leftOutOf(run, org, included) : { people: [], claims: [] },
    };
}

/**
 * Unpaid days for one person in a month: approved leave under an unpaid policy, days before they
 * joined, and, when the organization counts attendance, working days with neither a clock-in nor leave.
 */
async function unpaidDaysFor(userId: string, from: Date, to: Date, joined: Date | null, countAbsence: boolean) {
    const [{ timezone }, workingDays, leaves] = await Promise.all([
        regionForUser(userId),
        workingDaysFor(userId, from, to),
        prisma.leaveRequest.findMany({ where: { userId, status: LeaveStatus.APPROVED, startDate: { lte: to }, endDate: { gte: from } } }),
    ]);
    const start = joined ? later(from, new Date(`${joined.toISOString().slice(0, 10)}T00:00:00Z`)) : from;
    const beforeJoining = Math.round((start.getTime() - from.getTime()) / DAY);
    const today = dayIn(new Date(), timezone);
    const until = earlier(to, new Date(`${today}T00:00:00Z`));

    let unpaidLeave = 0, paidLeave = 0, leaveSoFar = 0;
    for (const r of leaves) {
        const s = later(r.startDate, start);
        const days = async (end: Date) => (end < s ? 0 : r.isHalfDay ? 0.5 : workingDaysFor(userId, s, end));
        const n = await days(earlier(r.endDate, to));
        if (r.isPaid) paidLeave += n; else unpaidLeave += n;
        leaveSoFar += await days(earlier(r.endDate, until));
    }

    const logs = await prisma.attendanceLog.findMany({
        where: { userId, loginTime: { gte: new Date(from.getTime() - DAY), lt: new Date(to.getTime() + 2 * DAY) } },
        select: { loginTime: true, logoutTime: true },
    });
    const first = start.toISOString().slice(0, 10), last = to.toISOString().slice(0, 10);
    const inMonth = logs.map(l => ({ ...l, day: dayIn(l.loginTime, timezone) })).filter(l => l.day >= first && l.day <= last);
    const present = new Set(inMonth.map(l => l.day)).size;
    const minutes = inMonth.reduce((n, l) => n + (l.logoutTime ? (l.logoutTime.getTime() - l.loginTime.getTime()) / 60000 : 0), 0);
    const absent = until < start ? 0 : Math.max(0, (await workingDaysFor(userId, start, until)) - present - leaveSoFar);

    const daysInMonth = Math.round((to.getTime() - from.getTime()) / DAY) + 1;
    const missed = unpaidLeave + (countAbsence ? absent : 0);
    // Someone who worked none of their working days isn't paid for the weekends in between.
    const possible = !beforeJoining ? workingDays : start > to ? 0 : await workingDaysFor(userId, start, to);
    const unpaid = missed > 0 && missed >= possible ? daysInMonth : Math.min(daysInMonth, Math.round((beforeJoining + missed) * 2) / 2);
    return { workingDays, unpaid, unpaidLeave, paidLeave, absent, present, minutes };
}

const payableClaims = (userId: string, currency: string, to: Date) => ({ userId, currency, status: "APPROVED", payslipId: null, spentOn: { lte: to } });
const countsAbsence = (org: Organization) => !!(org.payrollSettings as { attendanceLop?: boolean } | null)?.attendanceLop;

/**
 * Builds or rebuilds the draft for one month, country and currency: a payslip for each active
 * employee paid there, less unpaid days, with their approved claims in that currency added.
 */
export async function processPayroll(actor: SessionUser, org: Organization, input: { month: string; country: string; currency: string }) {
    assertPayrollAdmin(actor);
    const { month, country, currency } = input;
    assertCurrency(currency);
    const { from, to, daysInMonth } = monthRange(month);
    const existing = await prisma.payrollRun.findFirst({ where: { month, country, currency } });
    if (existing && existing.status !== "DRAFT") throw new HttpError(409, `This payroll is already ${existing.status.toLowerCase()} and can't be rebuilt.`);

    const people = await prisma.user.findMany({
        where: { isActive: true, ...EMPLOYEE_ONLY, salaryStructure: { is: { country, currency } } },
        include: { salaryStructure: true, profile: { select: { dateOfJoining: true } } },
    });
    if (people.length === 0) throw new HttpError(400, `Nobody in ${countryName(country)} is paid in ${currency}. Add their salaries first.`);
    const pack = packFor(country);

    const slips: Prisma.PayslipCreateManyRunInput[] = [];
    const exceptions: Totals["exceptions"] = [];
    const total = { gross: 0, deductions: 0, reimbursements: 0, net: 0, employer: 0 };
    for (const p of people) {
        const s = p.salaryStructure!;
        const joined = p.profile?.dateOfJoining ?? null;
        const settings = parsedSettings(pack, s.settings);
        if (!settings || (joined && joined > new Date(to.getTime() + DAY - 1))) continue; // listed as left out
        const days = await unpaidDaysFor(p.id, from, to, joined, countsAbsence(org));
        const claims = await prisma.expenseClaim.findMany({ where: payableClaims(p.id, currency, to), select: { amount: true } });
        const calc = pack.calculate({ currency, annualAmount: s.annualAmount, settings, month, daysInMonth, unpaidDays: days.unpaid });
        const reimbursements = roundMoney(claims.reduce((n, c) => n + c.amount, 0), currency);
        const net = roundMoney(calc.gross - calc.totalDeductions + reimbursements, currency);

        for (const message of calc.warnings) exceptions.push({ userId: p.id, message });
        if (net < 0) exceptions.push({ userId: p.id, message: "Deductions are more than pay. Lower them before you finalize." });
        else if (net === 0) exceptions.push({ userId: p.id, message: "Net pay is zero." });
        if (days.unpaid > 0) exceptions.push({ userId: p.id, message: `${days.unpaid} unpaid ${days.unpaid === 1 ? "day" : "days"} this month.` });
        const saved = sealed(s.identifiers);
        const missing = pack.identifiers.find(f => f.kind === "bank" && !saved[f.key]);
        if (missing) exceptions.push({ userId: p.id, message: `${missing.label} isn't saved.` });

        total.gross += calc.gross; total.deductions += calc.totalDeductions; total.reimbursements += reimbursements; total.net += net; total.employer += calc.totalEmployer;
        slips.push({
            organizationId: actor.organizationId, userId: p.id, currency, month,
            workingDays: days.workingDays, paidDays: daysInMonth - days.unpaid, unpaidDays: days.unpaid,
            earnings: calc.earnings, deductions: calc.deductions, employerContributions: calc.employerContributions,
            gross: calc.gross, totalDeductions: calc.totalDeductions, reimbursements, net,
        });
    }
    if (slips.length === 0) throw new HttpError(400, "Nobody can be paid for this month: everyone here joined later, or their salary settings are incomplete. Check the joining dates and salaries.");
    const r = (n: number) => roundMoney(n, currency);
    const figures = { people: slips.length, gross: r(total.gross), deductions: r(total.deductions), reimbursements: r(total.reimbursements), net: r(total.net), employerContributions: r(total.employer), employerCost: r(total.gross + total.employer) };
    const totals: Totals = { ...figures, exceptions };

    const id = await prisma.$transaction(async tx => {
        let runId = existing?.id;
        if (runId) {
            const { count } = await tx.payrollRun.updateMany({ where: { id: runId, status: "DRAFT" }, data: { totals, processedAt: new Date() } });
            if (count === 0) throw new HttpError(409, "This draft was just finalized or deleted by someone else. Refresh the page.");
        } else {
            runId = (await tx.payrollRun.create({ data: { month, country, currency, totals, createdById: actor.id } })).id;
        }
        await tx.payslip.deleteMany({ where: { runId } });
        await tx.payslip.createMany({ data: slips.map(s => ({ ...s, runId: runId! })) });
        await audit(tx, actor.id, "payroll.processed", "PayrollRun", runId, { month, country, currency, ...figures });
        return runId;
    }, { timeout: 60_000 });
    return getPayrollRun(actor, org, id);
}

/**
 * Locks the run, publishes payslips and marks the claims in them as reimbursed. When the run's
 * currency isn't the reporting currency, the admin gives the rate, and it never changes afterwards.
 */
export async function finalizePayroll(actor: SessionUser, org: Organization, id: string, input: { fxRate?: number | null } = {}) {
    assertPayrollAdmin(actor);
    const run = await prisma.payrollRun.findUnique({ where: { id } });
    if (!run) throw new HttpError(404, "Payroll run not found.");
    if (run.status !== "DRAFT") throw new HttpError(409, `This run is already ${run.status.toLowerCase()}.`);
    const sameCurrency = run.currency === org.currency;
    if (!sameCurrency && !(input.fxRate && input.fxRate >= 0.00000001)) throw new HttpError(400, `Enter how many ${org.currency} one ${run.currency} is worth. DeltaPro doesn't look up rates.`);
    const { to } = monthRange(run.month);
    const region = regionOf(org);
    const period = formatDay(run.month, region, "month");
    await prisma.$transaction(async tx => {
        const { count } = await tx.payrollRun.updateMany({ where: { id, status: "DRAFT" }, data: { status: "FINALIZED", finalizedAt: new Date(), fxRate: sameCurrency ? 1 : input.fxRate! } });
        if (count === 0) throw new HttpError(409, "This run was just finalized or deleted by someone else.");
        // Read after the update above: it holds the run, so nobody can rebuild the draft in between.
        const locked = await tx.payrollRun.findUniqueOrThrow({ where: { id }, include: { payslips: true } });
        await tx.payrollRun.update({ where: { id }, data: { totals: { ...(locked.totals as object), reportingCurrency: org.currency } } });
        if (locked.payslips.some(p => p.net < 0)) throw new HttpError(409, "Someone's deductions are more than their pay. Fix their salary, build the draft again, then finalize.");
        await tx.payslip.updateMany({ where: { runId: id }, data: { published: true } });
        for (const slip of locked.payslips) {
            const claims = await tx.expenseClaim.findMany({ where: payableClaims(slip.userId, run.currency, to), select: { id: true, amount: true } });
            // A claim approved after the draft was built isn't in this net pay, so it must not be marked paid.
            const changed = roundMoney(claims.reduce((n, c) => n + c.amount, 0), run.currency) !== slip.reimbursements;
            const paid = changed ? null : await tx.expenseClaim.updateMany({ where: { id: { in: claims.map(c => c.id) }, status: "APPROVED", payslipId: null }, data: { status: "REIMBURSED", payslipId: slip.id, reimbursedAt: new Date() } });
            if (!paid || paid.count !== claims.length) throw new HttpError(409, "Expense claims changed since this draft was built. Build it again, check it, then finalize.");
            await notify(tx, slip.userId, `Payslip for ${period}`, `Your payslip is ready. Net pay is ${formatMoney(slip.net, run.currency, region)}.`, "success");
        }
        await audit(tx, actor.id, "payroll.finalized", "PayrollRun", id, { month: run.month, country: run.country, currency: run.currency, fxRate: sameCurrency ? 1 : input.fxRate!, reportingCurrency: org.currency });
    }, { timeout: 60_000 });
    return getPayrollRun(actor, org, id);
}

/** Records that salaries were sent. DeltaPro doesn't move money. */
export async function markPayrollPaid(actor: SessionUser, org: Organization, id: string) {
    assertPayrollAdmin(actor);
    const run = await prisma.payrollRun.findUnique({ where: { id } });
    if (!run) throw new HttpError(404, "Payroll run not found.");
    await prisma.$transaction(async tx => {
        const { count } = await tx.payrollRun.updateMany({ where: { id, status: "FINALIZED" }, data: { status: "PAID", paidAt: new Date() } });
        if (count === 0) throw new HttpError(409, run.status === "DRAFT" ? "Finalize the run before marking it as paid." : "This run is already marked as paid.");
        await audit(tx, actor.id, "payroll.paid", "PayrollRun", id, { month: run.month, country: run.country, currency: run.currency });
    });
    return getPayrollRun(actor, org, id);
}

export async function deleteDraftRun(actor: SessionUser, id: string) {
    assertPayrollAdmin(actor);
    const run = await prisma.payrollRun.findUnique({ where: { id } });
    if (!run) throw new HttpError(404, "Payroll run not found.");
    await prisma.$transaction(async tx => {
        const { count } = await tx.payrollRun.deleteMany({ where: { id, status: "DRAFT" } });
        if (count === 0) throw new HttpError(409, "Only a draft can be deleted.");
        await audit(tx, actor.id, "payroll.draft_deleted", "PayrollRun", id, { month: run.month, country: run.country, currency: run.currency });
    });
}

// ---------- Payslips ----------

export const myPayslips = (actor: SessionUser) =>
    prisma.payslip.findMany({ where: { userId: actor.id, published: true }, orderBy: { month: "desc" }, select: { id: true, month: true, currency: true, gross: true, net: true, totalDeductions: true, reimbursements: true } });

/** People see their own published payslips; HR and admins see any. */
export async function getPayslip(actor: SessionUser, org: Organization, id: string) {
    const slip = await prisma.payslip.findUnique({
        where: { id },
        include: {
            run: { select: { status: true, country: true, paidAt: true } },
            user: { select: { id: true, name: true, email: true, profile: { select: { employeeId: true, department: true, designation: true, dateOfJoining: true, location: { select: { country: true, legalEntity: true } } } }, salaryStructure: { select: { country: true, identifiers: true } } } },
        },
    });
    if (!slip) throw new HttpError(404, "Payslip not found.");
    if (!isPeopleAdmin(actor) && !(slip.userId === actor.id && slip.published)) throw new HttpError(403, "You can only view your own payslips.");
    const { salaryStructure, profile, ...user } = slip.user;
    const pack = packFor(slip.run.country);
    const masked = salaryStructure?.country === slip.run.country ? maskedIdentifiers(slip.userId, salaryStructure.identifiers) : {};
    const { location, ...job } = profile ?? { location: null };
    return {
        ...slip,
        user: { ...user, profile: job },
        employer: (location?.country === slip.run.country && location.legalEntity) || org.name,
        identifiers: pack.identifiers.flatMap(f => (masked[f.key] ? [{ label: f.label, value: masked[f.key] }] : [])),
        coverage: pack.coverage,
    };
}

// ---------- Exports ----------

/** Quotes cells, and stops a spreadsheet from running text that starts like a formula. */
export function toCsv(rows: unknown[][]): string {
    const cell = (v: unknown) => {
        if (typeof v === "number") return String(v);
        let s = v === null || v === undefined ? "" : String(v);
        if (/^\s*[=+\-@\t\r＝＋－＠]/.test(s)) s = `'${s}`;
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return rows.map(r => r.map(cell).join(",")).join("\r\n");
}

const lines = (v: Prisma.JsonValue) => v as unknown as PayLine[];

/** One row per payslip with every line as a column. `kind` picks an export that belongs to the country's pack. */
export async function payrollRegisterCsv(actor: SessionUser, id: string, kind?: string | null) {
    assertPayrollAdmin(actor);
    const run = await prisma.payrollRun.findUnique({
        where: { id },
        include: { payslips: { include: { user: { select: { name: true, email: true, profile: { select: { employeeId: true, department: true } } } } }, orderBy: { user: { name: "asc" } } } },
    });
    if (!run) throw new HttpError(404, "Payroll run not found.");
    const slips = run.payslips.map(p => ({
        slip: p,
        row: {
            employeeId: p.user.profile?.employeeId ?? null, name: p.user.name, email: p.user.email, department: p.user.profile?.department ?? null,
            paidDays: p.paidDays, unpaidDays: p.unpaidDays, earnings: lines(p.earnings), deductions: lines(p.deductions), employerContributions: lines(p.employerContributions),
            gross: p.gross, reimbursements: p.reimbursements, net: p.net,
        } satisfies RegisterRow,
    }));
    const own = kind ? packFor(run.country).exports?.find(e => e.id === kind) : undefined;
    if (kind && !own) throw new HttpError(404, "This country has no export with that name.");
    const base = `deltapro-payroll-${run.month}-${run.country}-${run.currency}`;
    await audit(prisma, actor.id, "payroll.exported", "PayrollRun", id, { kind: kind ?? "register", people: slips.length });
    if (own) return { filename: `${base}-${own.id}.csv`, csv: toCsv(own.rows(slips.map(s => s.row))) };

    // Lines are matched by label: people in one country can have different ones.
    const groups = ["earnings", "deductions", "employerContributions"] as const;
    const title = { earnings: "earning", deductions: "deduction", employerContributions: "employer" };
    const columns = groups.flatMap(g => [...new Set(slips.flatMap(s => s.row[g].map(l => l.label)))].map(label => ({ g, label })));
    const reportingCurrency = totalsOf(run).reportingCurrency ?? "";
    const header = ["month", "country", "currency", "status", "fx_rate", "reporting_currency", "employee_id", "name", "email", "department", "working_days", "paid_days", "unpaid_days",
        ...columns.map(c => `${title[c.g]}: ${c.label}`), "gross", "total_deductions", "reimbursements", "net", "total_employer_contributions"];
    const rows = slips.map(({ slip, row }) => [
        run.month, run.country, run.currency, run.status, run.fxRate, reportingCurrency, row.employeeId, row.name, row.email, row.department, slip.workingDays, row.paidDays, row.unpaidDays,
        ...columns.map(c => roundMoney(row[c.g].filter(l => l.label === c.label).reduce((n, l) => n + l.amount, 0), run.currency)),
        row.gross, slip.totalDeductions, row.reimbursements, row.net, roundMoney(row.employerContributions.reduce((n, l) => n + l.amount, 0), run.currency),
    ]);
    return { filename: `${base}.csv`, csv: toCsv([header, ...rows]) };
}

/** Attendance and leave per person for a month, for companies whose payroll is done elsewhere. */
export async function attendanceSummaryCsv(actor: SessionUser, month: string) {
    assertPayrollAdmin(actor);
    const { from, to } = monthRange(month);
    const users = await prisma.user.findMany({
        where: { isActive: true },
        select: { id: true, name: true, email: true, profile: { select: { employeeId: true, department: true, workerType: true, dateOfJoining: true } }, salaryStructure: { select: { country: true, currency: true } } },
        orderBy: { name: "asc" },
    });
    const header = ["employee_id", "name", "email", "department", "worker_type", "pay_country", "pay_currency", "working_days", "present_days", "hours_worked", "paid_leave_days", "unpaid_leave_days", "absent_days"];
    const rows: unknown[][] = [];
    for (const u of users) {
        const d = await unpaidDaysFor(u.id, from, to, u.profile?.dateOfJoining ?? null, false);
        rows.push([u.profile?.employeeId, u.name, u.email, u.profile?.department, u.profile?.workerType, u.salaryStructure?.country, u.salaryStructure?.currency, d.workingDays, d.present, Math.round((d.minutes / 60) * 100) / 100, d.paidLeave, d.unpaidLeave, d.absent]);
    }
    await audit(prisma, actor.id, "payroll.attendance_exported", "Payroll", month, { people: rows.length });
    return { filename: `deltapro-attendance-${month}.csv`, csv: toCsv([header, ...rows]) };
}
