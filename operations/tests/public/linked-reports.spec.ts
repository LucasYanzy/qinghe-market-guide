import { test, expect } from "@playwright/test";
import ExcelJS from "exceljs";
import { exampleData } from "../../src/data";
import { recordsStorageKey } from "../../src/browserStorage";

test("Excel preview, overview, payment drilldown and filtered workbook agree after a browser save", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "My records" }).click();
  await page.getByLabel("To date").fill("2020-01-01");
  await page.getByRole("link", { name: "Import & export" }).click();
  const book = new ExcelJS.Workbook();
  const source = book.addWorksheet("Market log");
  source.addRows([
    [
      "日期",
      "点位",
      "场次",
      "现金",
      "银行卡",
      "snap",
      "market bucks",
      "wic",
      "其他支付",
      "状态",
    ],
    [
      new Date("2026-12-31T00:00:00Z"),
      "Campus",
      "AM",
      { formula: "10+2.5", result: 12.5 },
      2.5,
      { formula: "1-1", result: 0 },
      0,
      0,
      0,
      "已开市",
    ],
    ["2027-01-01", "campus", "AM", 0, 5, 0, 0, 0, 0, "已开市"],
    ["2027-01-01", "Campus", "PM", 0, 0, 0, 0, 0, 0, "取消"],
  ]);
  await page.getByLabel("Import file", { exact: true }).setInputFiles({
    name: "market.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
  await page
    .getByRole("button", { name: "Validate all record sheets" })
    .click();
  await expect(page.locator(".sales-impact")).toContainText("$20.00");
  await expect(page.locator(".sales-impact")).toContainText("1 cancelled");
  expect(
    await page.evaluate((key) => localStorage.getItem(key), recordsStorageKey),
  ).toBeNull();
  await page.getByRole("button", { name: "Confirm import" }).click();
  await page.getByRole("button", { name: "View updated overview" }).click();
  await expect(page.getByLabel("To date")).toHaveValue("");
  await expect(page.locator(".metric-accent strong")).toHaveText("$20.00");
  await expect(page.locator("#market-filter option")).toHaveCount(2);
  await page.locator("#market-filter").selectOption("Campus");
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await page.getByText("View chart data", { exact: true }).click();
  await expect(page.locator(".chart-foot tbody tr")).toHaveCount(1);
  await expect(page.locator(".chart-foot tbody")).toContainText("$20.00");
  await page.getByRole("button", { name: "Payment amounts" }).click();
  const cash = page.getByRole("button", { name: "View Cash records" });
  await expect(cash).toContainText("$12.50");
  await cash.click();
  await expect(page.locator(".register-summary dd")).toHaveText([
    "$12.50",
    "$15.00",
    "—",
  ]);
  await expect(
    page.locator(".records-card tbody td.selected-payment"),
  ).toHaveText("$12.50");
  await expect(page.locator(".records-card thead")).toContainText("Cash");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Filtered Excel" }).click();
  const report = new ExcelJS.Workbook();
  await report.xlsx.readFile((await (await downloading).path())!);
  expect(report.getWorksheet("Read me")!.getCell("B2").value).toContain(
    "Payment: cash",
  );
  expect(report.getWorksheet("Summary")!.getCell("B2").value).toBe(15);
  expect(report.getWorksheet("Summary")!.getCell("A7").value).toBe(
    "selected_cash_usd",
  );
  expect(report.getWorksheet("Summary")!.getCell("B7").value).toBe(12.5);
  expect(report.getWorksheet("Weekly sales")!.getCell("C2").value).toBe(12.5);
  expect(report.getWorksheet("Payment mix")!.getCell("B2").value).toBe(12.5);
  expect(report.getWorksheet("Market days")!.rowCount).toBe(2);
  await page.getByLabel("From date").fill("2027-02-05");
  await page.getByLabel("To date").fill("2027-02-01");
  await expect(
    page.getByRole("button", { name: "Filtered Excel" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Filtered CSV" }),
  ).toBeDisabled();
});

test("an explicit Excel header replaces the guessed header for batch validation too", async ({
  page,
}) => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("constructor");
  const columns = [
    "date",
    "market",
    "cash",
    "card",
    "snap",
    "market bucks",
    "wic",
    "other payments",
  ];
  sheet.addRows([
    columns,
    ["ignore these rows"],
    columns,
    ["2027-01-01", "Campus", 50, 0, 0, 0, 0, 0],
  ]);
  await page.goto("./?view=exchange");
  await page.getByLabel("Import file", { exact: true }).setInputFiles({
    name: "field.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
  await page.getByText("Map columns for one sheet").click();
  await page.getByRole("spinbutton", { name: "Header row" }).fill("3");
  await page.getByRole("button", { name: "Use header row" }).click();
  await expect(page.locator(".import-sheet-list")).toContainText(
    "header row 3",
  );
  await page
    .getByRole("button", { name: "Validate all record sheets" })
    .click();
  await expect(page.locator(".sales-impact")).toContainText("$50.00");
  await expect(page.locator(".import-totals")).toContainText("1 to add");
});

test("appearance toggles are independent and survive reload, language and device changes", async ({
  page,
}) => {
  await page.goto("./");
  const sidebar = page.locator(".sidebar");
  const fields = page.locator(".market-landscape");
  await page.getByText("Appearance", { exact: true }).click();
  const tone = page.getByRole("switch", { name: "Deep green sidebar" });
  const art = page.getByRole("switch", { name: "Field illustration" });
  await expect(tone).toBeChecked();
  await expect(art).toBeChecked();
  await tone.click();
  await expect(sidebar).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(fields).toBeVisible();
  await art.click();
  await expect(fields).toHaveCount(0);
  await page.getByRole("button", { name: "中文" }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  await page.getByRole("button", { name: "打开导航" }).click();
  await page.getByText("外观", { exact: true }).click();
  await expect(
    page.getByRole("switch", { name: "深绿色侧栏" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("switch", { name: "田野插画" }),
  ).not.toBeChecked();
  await page.getByRole("switch", { name: "深绿色侧栏" }).click();
  await expect(fields).toHaveCount(0);
  await page.getByRole("switch", { name: "田野插画" }).click();
  await expect(fields).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.locator("main")).not.toHaveAttribute("inert", "");
  await expect(
    page.getByRole("heading", { name: "市集运营概览" }),
  ).toBeVisible();
});

test("quick dates respect each register and stock links to case variants of the session", async ({
  page,
}) => {
  const data = exampleData();
  data.inventory = [
    {
      ...data.inventory[0],
      date: "2026-09-08",
      market: "CAMPUS STOP · EXAMPLE",
      session: "main",
    },
  ];
  await page.addInitScript(
    (data) => localStorage.setItem("operations-demo-v1", JSON.stringify(data)),
    data,
  );
  await page.goto("./?view=inventory");
  await page.getByRole("button", { name: "Latest date" }).click();
  await expect(page.getByLabel("From date")).toHaveValue("2026-09-08");
  await page.getByRole("button", { name: "View matching market day" }).click();
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await expect(page.locator("#market-filter")).toHaveValue(
    "Campus stop · example",
  );
  for (const width of [320, 390, 651, 768, 900, 901, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.locator(".records-card tbody tr")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    if (width < 651) {
      const filter = await page.locator("#market-filter").boundingBox();
      expect(filter?.height).toBeGreaterThanOrEqual(44);
      expect(
        await page
          .locator(".records-card .table-scroll")
          .evaluate((el) => el.clientWidth === el.scrollWidth),
      ).toBe(true);
    }
  }
});

test("a cancelled-only stop opens its cancellations without reporting a contribution", async ({
  page,
}) => {
  const data = exampleData();
  data.sessions = [
    {
      ...data.sessions[0],
      market: "North",
      transactions: 0,
      status: "cancelled",
      tenders: {
        cash: 0,
        credit: 0,
        snap: 0,
        market_bucks: 0,
        wic: 0,
        other: 0,
      },
    },
  ];
  data.inventory = [];
  await page.addInitScript(
    (data) => localStorage.setItem("operations-demo-v1", JSON.stringify(data)),
    data,
  );
  await page.goto("./");
  await expect(page.locator(".insights-card .recharts-wrapper")).toHaveCount(0);
  await page.getByRole("button", { name: "View market North" }).click();
  await expect(page.getByLabel("Record status")).toHaveValue("cancelled");
  await expect(page.locator(".records-card tbody tr")).toHaveCount(1);
  await expect(page.locator(".records-card tbody td").nth(5)).toHaveText("—");
  await expect(page.locator(".register-summary")).toHaveCount(0);
});

test("a zero-sales day keeps a zero total and does not invent a payment share", async ({
  page,
}) => {
  const data = exampleData();
  data.sessions = [
    {
      ...data.sessions[0],
      transactions: 0,
      tenders: {
        cash: 0,
        credit: 0,
        snap: 0,
        market_bucks: 0,
        wic: 0,
        other: 0,
      },
    },
  ];
  await page.addInitScript(
    (data) => localStorage.setItem("operations-demo-v1", JSON.stringify(data)),
    data,
  );
  await page.goto("./");
  await expect(page.locator(".metric-accent strong")).toHaveText("$0.00");
  await expect(page.locator(".donut-center")).toContainText("No payments");
  await expect(page.locator(".payment-record-link:disabled")).toHaveCount(6);
  await expect(page.locator(".payment-legend")).not.toContainText("%");
});
