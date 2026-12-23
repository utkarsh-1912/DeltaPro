"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Lock } from "lucide-react";
import { EmptyState, PageHeader, PageSkeleton, PageTabs } from "@/components/page";
import { useApi } from "@/components/use-api";
import { LeavePolicies } from "@/components/people-settings/leave-policies";
import { Locations } from "@/components/people-settings/locations";
import { OrganizationSettings, type Organization } from "@/components/people-settings/organization-settings";
import { LoadError } from "@/components/people-settings/parts";
import { type Billing, Plans, type Plan } from "@/components/people-settings/plans";

type Overview = { organization: Organization; plan: Plan; plans: Plan[]; seats: { used: number; limit: number | null }; featureLabels: Record<string, string>; billing?: Billing | null };
const TABS = [{ value: "settings", label: "Settings" }, { value: "locations", label: "Locations" }, { value: "leave", label: "Leave policies" }, { value: "plan", label: "Plan" }] as const;
type Tab = (typeof TABS)[number]["value"];

function Screen() {
  const { data: session, status } = useSession();
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = React.useState<Tab>(TABS.find(t => t.value === asked)?.value ?? "settings");
  const role = session?.user?.role ?? "";
  const allowed = role === "ADMIN" || role === "HR";
  const overview = useApi<Overview>(allowed ? "/api/organization" : null);
  if (status === "loading") return <PageSkeleton />;
  if (!allowed) return <div className="surface"><EmptyState icon={Lock} title="Only HR and admins can open this" description="Ask them if something about your organization needs to change." /></div>;
  if (overview.error) return <LoadError title="Couldn’t load your organization" message={overview.error.message} retry={overview.reload} />;
  if (!overview.data) return <PageSkeleton />;
  const { organization, ...plan } = overview.data;
  const admin = role === "ADMIN";
  return (
    <div className="space-y-6">
      <PageHeader title={organization.name} description="Where you work, how much leave people get, and your plan." />
      <div className="overflow-x-auto"><PageTabs value={tab} onChange={setTab} tabs={[...TABS]} className="min-w-max" /></div>
      {tab === "settings" && <OrganizationSettings org={organization} editable={admin} onSaved={overview.reload} />}
      {tab === "locations" && <Locations />}
      {tab === "leave" && <LeavePolicies />}
      {tab === "plan" && <Plans {...plan} editable={admin} onSaved={overview.reload} />}
    </div>
  );
}

export default function OrganizationPage() {
  return <React.Suspense fallback={<PageSkeleton />}><Screen /></React.Suspense>;
}
