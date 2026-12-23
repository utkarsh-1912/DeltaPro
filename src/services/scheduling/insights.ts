import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/api";
import { assertView, canManageTeam } from "./access";
import type { MemberSnapshot, SwapLog } from "./rotas";

/**
 * Fairness over a window of published rotas: how often each person worked each shift, how
 * many extreme periods, weekends and support weeks, plus swaps not yet paid back. The load
 * score weights extreme periods and weekends (the incident.io model) so the busiest show first.
 */
export async function insights(actor: SessionUser, teamId: string, months = 3) {
    await assertView(actor, teamId);
    const from = new Date();
    from.setUTCMonth(from.getUTCMonth() - months);
    const since = from.toISOString().slice(0, 10);
    const [rotas, shifts, members] = await Promise.all([
        prisma.rotaGeneration.findMany({ where: { teamId, status: "PUBLISHED", endDate: { gte: since } }, orderBy: { startDate: "asc" }, include: { weekendRotas: true } }),
        prisma.shift.findMany({ where: { teamId }, orderBy: { sequence: "asc" } }),
        prisma.teamMember.findMany({ where: { teamId }, orderBy: { name: "asc" } }),
    ]);
    const shiftById = new Map(shifts.map(s => [s.id, s]));
    const people = new Map<string, string>(members.map(m => [m.id, m.name]));
    for (const r of rotas) for (const m of (r.teamMembersAtGeneration as MemberSnapshot[] | null) ?? []) if (!people.has(m.id)) people.set(m.id, m.name);

    type Row = { memberId: string; name: string; byShift: Record<string, number>; periods: number; extreme: number; weekends: number; supportWeeks: number; owed: number; load: number };
    const rows = new Map<string, Row>();
    const row = (id: string) => {
        if (!rows.has(id)) rows.set(id, { memberId: id, name: people.get(id) ?? "Former member", byShift: {}, periods: 0, extreme: 0, weekends: 0, supportWeeks: 0, owed: 0, load: 0 });
        return rows.get(id)!;
    };

    const swaps: { rotaId: string; startDate: string; kind: "SHIFT" | "WEEKEND"; index: number; a: string; b: string; settled: boolean; at?: string }[] = [];
    for (const r of rotas) {
        for (const [memberId, shiftId] of Object.entries((r.assignments as Record<string, string | null>) ?? {})) {
            const x = row(memberId);
            if (!shiftId) continue;
            x.periods++;
            x.byShift[shiftId] = (x.byShift[shiftId] ?? 0) + 1;
            if (shiftById.get(shiftId)?.isExtreme) x.extreme++;
        }
        for (const w of r.weekendRotas) row(w.memberId).weekends++;
        for (const [memberId, weeks] of Object.entries((r.adhoc as Record<string, Record<string, boolean>>) ?? {})) {
            row(memberId).supportWeeks += Object.values(weeks ?? {}).filter(Boolean).length;
        }
        const log = (kind: "SHIFT" | "WEEKEND", list: SwapLog[]) =>
            list.forEach((s, index) => {
                swaps.push({ rotaId: r.id, startDate: r.startDate.slice(0, 10), kind, index, a: people.get(s.memberId1) ?? "Someone", b: people.get(s.memberId2) ?? "Someone", settled: s.neutralized, at: s.at });
                // The person who was covered for owes one back until it is settled.
                if (!s.neutralized) row(s.memberId1).owed++;
            });
        log("SHIFT", (r.manualSwaps as SwapLog[] | null) ?? []);
        log("WEEKEND", (r.manualWeekendSwaps as SwapLog[] | null) ?? []);
    }
    for (const x of rows.values()) x.load = x.periods + x.extreme * 2 + x.weekends * 1.5 + x.supportWeeks * 0.5;
    const list = [...rows.values()].sort((a, b) => b.load - a.load);
    const loads = list.map(x => x.load);
    const mean = loads.length ? loads.reduce((s, v) => s + v, 0) / loads.length : 0;
    const spread = loads.length ? Math.sqrt(loads.reduce((s, v) => s + (v - mean) ** 2, 0) / loads.length) : 0;

    // Matrix: one column per rota, one row per person.
    const matrix = {
        columns: rotas.map(r => ({ id: r.id, startDate: r.startDate.slice(0, 10), endDate: r.endDate.slice(0, 10) })),
        rows: [...people.entries()].map(([id, name]) => ({
            memberId: id,
            name,
            cells: rotas.map(r => {
                const a = (r.assignments as Record<string, string | null>) ?? {};
                return id in a ? a[id] ?? "OFF" : null;
            }),
        })).filter(r => r.cells.some(c => c !== null)),
    };

    return {
        months,
        rotaCount: rotas.length,
        canManage: await canManageTeam(actor, teamId),
        shifts: shifts.map(s => ({ id: s.id, name: s.name, color: s.color, isExtreme: s.isExtreme })),
        people: list,
        // 0 means perfectly even; above ~0.35 the load is noticeably uneven.
        unevenness: mean ? Math.round((spread / mean) * 100) / 100 : 0,
        swaps: swaps.reverse(),
        matrix,
    };
}
