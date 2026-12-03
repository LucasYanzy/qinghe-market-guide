import test from "node:test";
import assert from "node:assert/strict";
import { periodRange } from "../src/workflow.ts";

test("chart drilldown expands weeks across years and keeps leap-year month boundaries", () => {
  assert.deepEqual(periodRange("2026-12-28", "week"), {
    from: "2026-12-28",
    to: "2027-01-03",
  });
  assert.deepEqual(periodRange("2028-02", "month"), {
    from: "2028-02-01",
    to: "2028-02-29",
  });
  assert.deepEqual(periodRange("2026-12-31", "month"), {
    from: "2026-12-01",
    to: "2026-12-31",
  });
});

test("chart drilldown intersects the bucket with the original date selection", () => {
  assert.deepEqual(
    periodRange("2026-12-28", "week", { from: "2026-12-30", to: "2027-01-02" }),
    { from: "2026-12-30", to: "2027-01-02" },
  );
  assert.deepEqual(
    periodRange("2026-12", "month", { from: "2026-12-17", to: "2027-01-02" }),
    { from: "2026-12-17", to: "2026-12-31" },
  );
  assert.deepEqual(periodRange("2026-12-31", "day", { from: "", to: "" }), {
    from: "2026-12-31",
    to: "2026-12-31",
  });
});
