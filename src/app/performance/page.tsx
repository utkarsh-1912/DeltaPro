"use client";

import * as React from "react";
import { PageHeader, PageSkeleton, PageTabs } from "@/components/page";
import { useApi } from "@/components/use-api";
import { FeedbackTab } from "@/components/work/feedback";
import { GoalsTab } from "@/components/work/goals";
import { CyclesTab, ReviewsTab, type Cycle } from "@/components/work/reviews";
import { LoadError, useMe, usePeople } from "@/components/work/shared";

type Tab = "goals" | "reviews" | "feedback" | "cycles";

export default function PerformancePage() {
  const me = useMe();
  const [tab, setTab] = React.useState<Tab>("goals");
  const people = usePeople();
  // One request decides whether the plan includes this page at all.
  const gate = useApi<Cycle[]>("/api/performance/cycles");
  const header = <PageHeader title="Performance" description="Goals you can measure, reviews on a schedule, and feedback at any time." />;
  const error = gate.error ?? people.error;
  if (error) return <div className="space-y-5">{header}<LoadError error={error} what="performance" onRetry={() => { gate.reload(); people.reload(); }} /></div>;
  if (!gate.data || !people.data) return <PageSkeleton />;
  return (
    <div className="space-y-5">
      {header}
      <PageTabs className="overflow-x-auto" value={tab} onChange={setTab} tabs={[{ value: "goals", label: "Goals" }, { value: "reviews", label: "Reviews" }, { value: "feedback", label: "Feedback" }, ...(me.isHr ? [{ value: "cycles" as Tab, label: "Review cycles" }] : [])]} />
      {tab === "goals" && <GoalsTab people={people.data} />}
      {tab === "reviews" && <ReviewsTab people={people.data} />}
      {tab === "feedback" && <FeedbackTab people={people.data} />}
      {tab === "cycles" && me.isHr && <CyclesTab />}
    </div>
  );
}
