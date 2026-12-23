import { Prisma } from "@prisma/client";
import { currentOrgId, currentTenant } from "@/server/context";

/** Models whose rows belong to one organization. Keep in sync with prisma/schema.prisma. */
export const TENANT_MODELS = new Set<string>([
    "User", "LeaveBalance", "Team", "TeamMember", "Shift", "Leave", "RotaGeneration", "WeekendRota",
    "AttendanceLog", "AttendanceRequest", "AttendanceSettings", "Project", "Task", "TaskComment",
    "Workspace", "Page", "EmployeeProfile", "LeaveRequest", "Notification", "AuditLog", "Integration", "OutboxEvent",
    "Holiday", "Document", "DocumentAck", "ChecklistTemplate", "Checklist", "ChecklistTask",
    "ExpenseClaim", "Asset", "AssetEvent", "SalaryStructure", "PayrollRun", "Payslip",
    "ReviewCycle", "Goal", "KeyResult", "Review", "Feedback", "ShiftSwapRequest", "ShiftCover", "CoverOffer",
    "Location", "LeavePolicy", "ContractorInvoice", "OAuthGrant", "ApiClientRule", "PluginInstall", "PendingAction",
    "PushDevice", "Subscription", "BillingCheckout",
]);

const FILTERED = new Set([
    "findFirst", "findFirstOrThrow", "findMany", "findUnique", "findUniqueOrThrow",
    "count", "aggregate", "groupBy", "update", "updateMany", "updateManyAndReturn", "delete", "deleteMany", "upsert",
]);

/** Stamps rows with the caller's organization and refuses to write into another one. */
const withOrg = (data: any, orgId: string) => {
    if (data?.organizationId !== undefined && data.organizationId !== orgId) throw new Error("Refused to write a row into another organization.");
    return data ? { ...data, organizationId: orgId } : data;
};

/**
 * Row-level tenant isolation, failing closed: a query on a tenant table without an organization in
 * context is an error, never an unfiltered read. Work that really spans organizations uses
 * rootPrisma or runAsSystem(). Nested writes are not rewritten, so services set organizationId on
 * nested creates; the NOT NULL column in the database catches any that forget.
 */
export const tenantExtension = Prisma.defineExtension({
    name: "tenant-isolation",
    query: {
        $allModels: {
            async $allOperations({ model, operation, args, query }) {
                if (!model || !TENANT_MODELS.has(model) || currentTenant()?.system) return query(args);
                const orgId = currentOrgId();
                if (!orgId) throw new Error(`${model}.${operation} ran without an organization in context.`);
                const a: any = { ...(args ?? {}) };
                if (FILTERED.has(operation)) a.where = { ...(a.where ?? {}), organizationId: orgId };
                if (operation === "create") a.data = withOrg(a.data, orgId);
                if (operation === "createMany" || operation === "createManyAndReturn") {
                    a.data = (Array.isArray(a.data) ? a.data : [a.data]).map((d: any) => withOrg(d, orgId));
                }
                if (operation === "upsert") a.create = withOrg(a.create, orgId);
                if (/^update/.test(operation) && a.data?.organizationId !== undefined) withOrg(a.data, orgId);
                return query(a);
            },
        },
    },
});
