import test from "node:test";
import assert from "node:assert/strict";
import { rank, type WorkItem } from "@/services/home";

const item = (id: string, due: string | null): WorkItem => ({ id, due, module: "tasks", title: id, detail: "", reason: "", href: "/" });

test("the queue puts the nearest deadline first and undated things last, in the order they came", () => {
    const r = rank([item("undated-1", null), item("next-week", "2026-12-30"), item("far", "2027-02-01"), item("overdue", "2026-12-01"), item("undated-2", null), item("tomorrow", "2026-12-24")], "2026-12-23");
    assert.deepEqual(r.map(x => [x.id, x.urgency]), [
        ["overdue", "now"], ["tomorrow", "now"], ["next-week", "week"], ["far", "later"], ["undated-1", "later"], ["undated-2", "later"],
    ]);
});
