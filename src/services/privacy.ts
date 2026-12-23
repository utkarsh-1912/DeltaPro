import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { withoutBankDetails } from "./payroll";
import { forgetFiles } from "./storage";

/** Everything DeltaPro holds about one person, for the person themselves or HR on their behalf. */
export async function exportPersonalData(actor: SessionUser, userId: string) {
    if (userId !== actor.id && !isPeopleAdmin(actor)) throw new HttpError(403, "You can only export your own data.");
    const user = await prisma.user.findUnique({
        where: { id: userId },
        omit: { passwordHash: true },
        include: {
            profile: { include: { location: { select: { name: true, country: true, timezone: true } } } }, salaryStructure: true, attendanceLogs: true, attendanceRequests: true, leaveRequests: true, leaveBalances: true,
            payslips: { where: { published: true } }, expenseClaims: true, assets: true, goals: { include: { keyResults: true } },
            reviewsReceived: { where: { status: "SUBMITTED", kind: { in: ["SELF", "MANAGER"] } } }, feedbackReceived: { select: { body: true, kind: true, createdAt: true } },
            rotaMemberships: true, assignedTasks: { select: { key: true, title: true, status: true } }, notifications: true,
            documents: { omit: { content: true, storageKey: true } },
            invoices: true,
            // Token hashes are credentials, so only what each connection may do is exported.
            apiGrants: { select: { clientName: true, scopes: true, resource: true, createdAt: true, lastUsedAt: true, revokedAt: true, tokens: { select: { kind: true, scopes: true, expiresAt: true, usedAt: true, revokedAt: true } } } },
            pendingActions: { select: { clientName: true, kind: true, summary: true, createdAt: true, expiresAt: true, usedAt: true, result: true } },
        },
    });
    if (!user) throw new HttpError(404, "Employee not found.");
    const { salaryStructure, ...rest } = user;
    await audit(prisma, actor.id, "privacy.exported", "User", userId);
    if (!salaryStructure) return { exportedAt: new Date().toISOString(), ...rest, salaryStructure: null };
    // The file is likely to be emailed or left in a downloads folder, so it says which numbers are held, not what they are.
    const { identifiers, ...pay } = salaryStructure;
    return { exportedAt: new Date().toISOString(), ...rest, salaryStructure: { ...pay, identifiersHeld: Object.entries(identifiers ?? {}).flatMap(([key, sealed]) => (sealed ? [key] : [])) } };
}

/**
 * Removes a former employee's personal data. Payslips, submitted invoices, tax ids, attendance hours
 * and the audit log stay, because employers must keep those records; they no longer show who the person was.
 * Cannot be undone.
 */
export async function erasePersonalData(actor: SessionUser, userId: string, confirmEmail: string) {
    if (actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can erase someone's data.");
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, isActive: true, erasedAt: true } });
    if (!user) throw new HttpError(404, "Employee not found.");
    if (user.erasedAt) throw new HttpError(409, "This person's data was already erased.");
    if (user.isActive) throw new HttpError(409, "Deactivate this person before erasing their data.");
    if (confirmEmail.trim().toLowerCase() !== user.email?.toLowerCase()) throw new HttpError(400, "Type their email address to confirm.");

    const name = "Former employee";
    const email = `erased-${userId}@erased.invalid`;
    await prisma.$transaction(async tx => {
        const members = await tx.teamMember.findMany({ where: { userId }, select: { id: true, teamId: true } });
        await tx.user.update({ where: { id: userId }, data: { name, email, image: null, passwordHash: null, emailVerified: null, managerId: null, erasedAt: new Date() } });
        await tx.employeeProfile.updateMany({ where: { userId }, data: { phoneNumber: null, emergencyContact: null, timezone: null, status: "TERMINATED" } });
        const pay = await tx.salaryStructure.findUnique({ where: { userId }, select: { country: true, identifiers: true } });
        if (pay) await tx.salaryStructure.update({ where: { userId }, data: { identifiers: withoutBankDetails(pay.country, pay.identifiers) } });
        // Invoices that were never sent aren't pay records.
        await tx.contractorInvoice.deleteMany({ where: { userId, status: "DRAFT" } });
        await tx.contractorInvoice.updateMany({ where: { userId }, data: { note: null, decisionNote: null } });
        // Deleting a grant deletes its codes and tokens, which cuts off connected apps.
        await tx.oAuthGrant.deleteMany({ where: { userId } });
        await tx.pendingAction.deleteMany({ where: { userId } });
        await tx.attendanceLog.updateMany({ where: { userId }, data: { latitude: null, longitude: null, accuracy: null, logoutLatitude: null, logoutLongitude: null } });
        await tx.leaveRequest.updateMany({ where: { userId }, data: { reason: null } });
        await tx.attendanceRequest.updateMany({ where: { userId }, data: { reason: "Removed" } });
        await tx.shiftCover.updateMany({ where: { memberId: { in: members.map(m => m.id) } }, data: { reason: null } });
        // Receipts back up expense claims, so they are kept with them.
        const files = { userId, category: { not: "RECEIPT" } };
        await forgetFiles(tx, (await tx.document.findMany({ where: files, select: { storageKey: true } })).map(d => d.storageKey));
        await tx.document.deleteMany({ where: files });
        await tx.pushDevice.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.account.deleteMany({ where: { userId } });
        await tx.session.deleteMany({ where: { userId } });
        await tx.verificationToken.deleteMany({ where: { identifier: `reset:${user.email}` } });
        await tx.teamMember.updateMany({ where: { userId }, data: { name, email, teamId: null, fixedShiftId: null } });

        // Rotas keep a copy of the roster's names and emails.
        const ids = new Set(members.map(m => m.id));
        if (ids.size) {
            const rotas = await tx.rotaGeneration.findMany({ select: { id: true, teamMembersAtGeneration: true, comments: true } });
            for (const r of rotas) {
                const roster = Array.isArray(r.teamMembersAtGeneration) ? (r.teamMembersAtGeneration as { id: string }[]) : [];
                if (!roster.some(m => ids.has(m.id))) continue;
                const comments = Object.fromEntries(Object.entries((r.comments ?? {}) as Record<string, string>).filter(([id]) => !ids.has(id)));
                await tx.rotaGeneration.update({ where: { id: r.id }, data: { comments, teamMembersAtGeneration: roster.map(m => (ids.has(m.id) ? { ...m, name, email } : m)), version: { increment: 1 } } });
            }
        }
        await audit(tx, actor.id, "privacy.erased", "User", userId);
    }, { timeout: 30_000 });
}
