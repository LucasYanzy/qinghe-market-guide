import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { exampleData, parseCSV } from "../../src/data";
import { datasetSchema } from "../../shared/domain";

function fixture() {
  const data = exampleData();
  const base = data.sessions[0];
  data.sessions = [
    ["2026-12-29", "Campus", "AM", 1000, 0, false, "held"],
    ["2026-12-31", "Campus", "Main", 0, 2500, true, "held"],
    ["2027-01-01", "Campus", "AM", 500, 500, false, "held"],
    ["2026-12-31", "Campus", "Cancelled", 0, 0, true, "cancelled"],
    ["2026-12-31", "Other", "Main", 3000, 0, false, "held"],
    ["2026-12-31", "Campus", "PM", 2000, 0, false, "held"],
    ["2027-01-04", "Campus", "AM", 6000, 0, false, "held"],
  ].map(([date, market, session, cash, snap, missing, status], i) => ({
    ...base,
    id: "visual-session-" + i,
    date: String(date),
    market: String(market),
    session: String(session),
    status: status as "held" | "cancelled",
    transactions: status === "cancelled" ? 0 : base.transactions,
    tenders: {
      cash: Number(cash),
      credit: 0,
      snap: Number(snap),
      market_bucks: 0,
      wic: 0,
      other: 0,
    },
    costs: {
      produce: 100,
      labor: missing ? null : 100,
      transport: 0,
      other: 0,
    },
    source_ref: "Visual workflow test fixture",
    notes: "",
  }));
  data.inventory = data.inventory.map((row, i) => ({
    ...row,
    date: "2026-12-31",
    market: "Campus",
    session: i ? "Main" : "AM",
    source_ref: "Visual workflow test fixture",
  }));
  return datasetSchema.parse(data);
}

async function demo(page: Page) {
  await page.addInitScript(
    (data) => localStorage.setItem("operations-demo-v1", JSON.stringify(data)),
    fixture(),
  );
  await page.goto("./");
}

test("weekly drilldown keeps the original market and date limits, exports the plotted cohort and returns to the chart", async ({
  page,
}) => {
  await demo(page);
  await page.getByLabel("Market", { exact: true }).selectOption("Campus");
  await page.getByLabel("From date").fill("2026-12-30");
  await page.getByLabel("To date").fill("2027-01-02");
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await page.getByText("View chart data", { exact: true }).click();
  await page
    .getByRole("button", { name: "View records for 2026-12-28", exact: true })
    .click();
  await expect(page.getByLabel("From date")).toHaveValue("2026-12-30");
  await expect(page.getByLabel("To date")).toHaveValue("2027-01-02");
  await expect(page.getByLabel("Record status")).toHaveValue("held");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(3);
  await expect(page).toHaveURL(/\?view=sessions$/);
  await page.getByLabel("Search records").fill("PM");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await page.goBack();
  await expect(page.getByLabel("From date")).toHaveValue("2026-12-30");
  await expect(
    page.getByRole("button", {
      name: "View records for 2026-12-28",
      exact: true,
    }),
  ).toBeVisible();
  await page.goForward();
  await expect(page.getByLabel("Search records")).toHaveValue("PM");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await page.getByLabel("Search records").clear();
  const exporting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Filtered CSV", exact: true }).click();
  const file = await exporting;
  const rows = parseCSV(await readFile((await file.path())!, "utf8")).rows;
  expect(rows.map((r) => r.id).sort()).toEqual([
    "visual-session-1",
    "visual-session-2",
    "visual-session-5",
  ]);
  await page
    .getByRole("button", { name: "Back to overview", exact: true })
    .click();
  await expect(page.getByLabel("Market", { exact: true })).toHaveValue(
    "Campus",
  );
  await expect(
    page.getByRole("button", { name: "Week", exact: true }),
  ).toHaveClass("selected");
  await expect(page.getByLabel("From date")).toHaveValue("2026-12-30");
  await page.getByRole("button", { name: "Latest month", exact: true }).click();
  await expect(page.getByLabel("From date")).toHaveValue("2027-01-01");
  await expect(page.getByLabel("To date")).toHaveValue("2027-01-31");
  await page.getByRole("button", { name: "Latest date", exact: true }).click();
  await expect(page.getByLabel("From date")).toHaveValue("2027-01-04");
  await page.getByLabel("To date").fill("2027-01-01");
  await expect(page.getByLabel("To date")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.getByRole("alert")).toContainText(
    "Choose an end date on or after the start date.",
  );
  await page.getByRole("button", { name: "All dates", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("payment segments, monthly bars and market bars open the exact sessions behind the visual", async ({
  page,
}) => {
  await demo(page);
  await page.locator(".payment-chart .recharts-pie-sector").nth(1).click();
  await expect(page.getByLabel("Payment method filter")).toHaveValue("snap");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Back to overview", exact: true })
    .click();
  await page
    .locator(".secondary-row .recharts-bar")
    .nth(2)
    .locator(".recharts-bar-rectangle")
    .first()
    .click();
  await expect(page.getByLabel("Payment method filter")).toHaveValue("snap");
  await expect(page.getByLabel("From date")).toHaveValue("2026-12-01");
  await expect(page.getByLabel("To date")).toHaveValue("2026-12-31");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Back to overview", exact: true })
    .click();
  await page
    .locator(".insights-card .recharts-bar")
    .first()
    .locator(".recharts-bar-rectangle")
    .first()
    .click();
  await expect(page.getByLabel("Market", { exact: true })).toHaveValue(
    "Campus",
  );
  await expect(page.getByLabel("Record status")).toHaveValue("complete");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(4);
  await page
    .getByRole("button", { name: "Back to overview", exact: true })
    .click();
  await expect(page.getByLabel("Market", { exact: true })).toHaveValue("");
  await page
    .getByRole("button", { name: "View market Campus", exact: true })
    .click();
  await expect(page.getByLabel("Record status")).toHaveValue("held");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(5);
});

test("a sales chart point and top-day action both open the selected day's held sessions", async ({
  page,
}) => {
  await demo(page);
  const chart = page.locator(".revenue-chart .recharts-wrapper");
  await chart.scrollIntoViewIfNeeded();
  const tick = await chart
    .locator(".recharts-xAxis .recharts-cartesian-axis-tick")
    .first()
    .boundingBox();
  const plot = await chart.locator(".recharts-cartesian-grid").boundingBox();
  await page.mouse.move(tick!.x + tick!.width / 2, plot!.y + plot!.height / 2);
  await page.mouse.click(tick!.x + tick!.width / 2, plot!.y + plot!.height / 2);
  await expect(page.getByLabel("From date")).toHaveValue("2026-12-29");
  await expect(page.getByLabel("To date")).toHaveValue("2026-12-29");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Back to overview", exact: true })
    .click();
  await page
    .getByRole("button", { name: "View top day 2026-12-31", exact: true })
    .click();
  await expect(page.locator(".records-card tbody tr")).toHaveCount(3);
  await expect(page.getByLabel("Record status")).toHaveValue("held");
});

test("missing-cost actions exclude cancelled sessions and the queue updates after editing", async ({
  page,
}) => {
  await demo(page);
  await page
    .getByRole("button", { name: "Review missing Labor", exact: true })
    .click();
  await expect(page.getByLabel("Missing cost category")).toHaveValue("labor");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Edit 2026-12-31 Campus", exact: true })
    .click();
  await page.getByRole("dialog").locator('[name="cost_labor"]').fill("1");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "No matching market days.",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to overview", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Review missing Labor", exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".workflow-actions")).toContainText(
    "Review market days",
  );
  await expect(page.locator(".workflow-actions")).not.toContainText(
    "Complete missing costs",
  );
});

test("inventory visuals edit the selected record and find the exact market session, then restore the selection", async ({
  page,
}) => {
  await demo(page);
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await page
    .getByLabel("Inventory chart record")
    .selectOption("example-stock-2");
  await page
    .getByRole("button", { name: "Edit chart record", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").locator('[name="product"]'),
  ).toHaveValue("Apples");
  await page
    .getByRole("dialog")
    .locator('[name="notes"]')
    .fill("Reviewed from the inventory visual");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await page
    .getByRole("button", { name: "View matching market day", exact: true })
    .click();
  await expect(page.getByLabel("Market", { exact: true })).toHaveValue(
    "Campus",
  );
  await expect(page.getByLabel("From date")).toHaveValue("2026-12-31");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await expect(page.locator(".records-card tbody tr")).toContainText("Main");
  await page
    .getByRole("button", { name: "Back to inventory chart", exact: true })
    .click();
  await expect(page.getByLabel("Inventory chart record")).toHaveValue(
    "example-stock-2",
  );
  await expect(page.getByLabel("From date")).toHaveValue("");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page
    .locator(".workflow-actions")
    .getByRole("button", { name: /Review spoilage/ })
    .click();
  await expect(page.getByLabel("Record status")).toHaveValue("spoiled");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await page
    .getByRole("button", { name: "View matching market day", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to inventory chart", exact: true })
    .click();
  await expect(page.getByLabel("Record status")).toHaveValue("spoiled");
  await page
    .getByRole("button", { name: "Back to overview", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Market overview", exact: true }),
  ).toBeVisible();
});

test("supplier bars and register actions select the quote used by scenario results", async ({
  page,
}) => {
  await demo(page);
  await page.getByRole("link", { name: "Procurement", exact: true }).click();
  await page
    .locator("#quote-comparison .recharts-bar")
    .first()
    .locator(".recharts-bar-rectangle")
    .nth(1)
    .click();
  await expect(page.locator(".selected-quote-summary")).toContainText(
    "Grower A",
  );
  await expect(page.getByRole("radio", { name: /Use Grower A/ })).toBeChecked();
  await page
    .getByRole("button", {
      name: "Compare quote from Co-op B · example",
      exact: true,
    })
    .click();
  await expect(page.locator(".selected-quote-summary")).toContainText(
    "Co-op B",
  );
  await expect(page.getByRole("radio", { name: /Use Co-op B/ })).toBeChecked();
  await page
    .getByRole("link", {
      name: "View this quote’s scenario results ↓",
      exact: true,
    })
    .click();
  await expect(page.locator("#procurement-results")).toBeInViewport();
  await expect(page.locator("#procurement-results")).toContainText("Co-op B");
  await expect(page).toHaveURL(/\?view=procurement#procurement-results$/);
  await page.goBack();
  await expect(page.locator("#procurement-results")).toContainText("Co-op B");
});

test("import completion opens saved records with old date filters cleared", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "My records", exact: true }).click();
  await page.getByLabel("From date").fill("2020-01-01");
  await page.getByLabel("To date").fill("2020-01-02");
  await page
    .getByRole("link", { name: "Import & export", exact: true })
    .click();
  await page.getByLabel("Import file", { exact: true }).setInputFiles({
    name: "workflow.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        kind: "qinghe-operations-backup-v1",
        provenance: "recorded",
        data: fixture(),
      }),
    ),
  });
  await page
    .getByRole("button", { name: "Confirm import", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Import complete", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "View market log", exact: true })
    .click();
  await expect(page.getByLabel("From date")).toHaveValue("");
  await expect(page.getByLabel("To date")).toHaveValue("");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(7);
});

test("visual workflows remain usable on small screens and in Chinese", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await demo(page);
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`overview-${width}.png`),
      animations: "disabled",
    });
  }
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(page.locator(".workflow-actions")).toContainText("补齐场次成本");
  await page
    .getByRole("button", { name: "查看 SNAP / EBT 记录", exact: true })
    .click();
  await expect(page.locator(".records-card tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "返回概览", exact: true }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.locator(".payment-chart").screenshot({
    path: test.info().outputPath("payment-320-zh.png"),
    animations: "disabled",
  });
  expect(errors).toEqual([]);
});

test("overview workbook respects market and date limits and still offers a full backup", async ({
  page,
}) => {
  await demo(page);
  await page.getByLabel("Market", { exact: true }).selectOption("Campus");
  await page.getByLabel("From date").fill("2026-12-31");
  await page.getByLabel("To date").fill("2026-12-31");
  const open = page.getByRole("button", {
    name: "Export workbook",
    exact: true,
  });
  const ExcelJS = (await import("exceljs")).default;
  for (const filtered of [true, false]) {
    await open.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Campus");
    const download = page.waitForEvent("download");
    await dialog
      .getByRole("button", {
        name: filtered ? /Export selection/ : /Export entire workspace/,
      })
      .click();
    const file = await download;
    expect(file.suggestedFilename().includes("filtered-")).toBe(filtered);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile((await file.path())!);
    expect(book.getWorksheet("Read me")?.getCell("B2").value).toBe(
      filtered
        ? "Market: Campus | Dates: 2026-12-31 to 2026-12-31 | Supplier quotes excluded"
        : "Entire workspace",
    );
    expect(book.getWorksheet("Market days")?.rowCount).toBe(filtered ? 4 : 8);
    expect(book.getWorksheet("Inventory")?.rowCount).toBe(
      fixture().inventory.length + 1,
    );
    expect(book.getWorksheet("Supplier quotes")?.rowCount).toBe(
      filtered ? 1 : fixture().quotes.length + 1,
    );
  }
  await page.getByLabel("To date").fill("2026-12-30");
  await expect(open).toBeDisabled();
  await expect(page.getByRole("alert")).toHaveCount(1);
  await page
    .getByRole("link", { name: "Import & export", exact: true })
    .click();
  await expect(page.getByLabel("Import file", { exact: true })).toBeAttached();
});

test("payment legend switches units, keeps the selection and opens the matching sessions", async ({
  page,
}) => {
  await demo(page);
  await page.getByLabel("Market", { exact: true }).selectOption("Campus");
  await page.getByRole("button", { name: "Latest month" }).click();
  const cash = page.getByRole("button", {
    name: "View Cash records",
    exact: true,
  });
  await expect(cash).toContainText("92.9%");
  await page.getByRole("button", { name: "Payment amounts" }).click();
  await expect(cash).toContainText("$65.00");
  await cash.click();
  await expect(page.locator(".records-card tbody tr")).toHaveCount(2);
  await page.goBack();
  await expect(cash).toContainText("$65.00");
  await page.getByRole("button", { name: "Payment percentages" }).click();
  await expect(cash).toContainText("92.9%");
});
