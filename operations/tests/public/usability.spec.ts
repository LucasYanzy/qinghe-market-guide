import { test, expect } from "@playwright/test";
import { parseCSV } from "../../src/data";
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";

test("market entry previews payments, protects drafts and traps keyboard focus", async ({
  page,
}) => {
  await page.goto("./");
  await page
    .getByRole("button", { name: "Log market day", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator('[name="date"]')).toBeFocused();
  await dialog.locator('[name="market"]').fill("Usability test stop");
  await dialog.locator('[name="cash"]').fill("20.01");
  await dialog.locator('[name="snap"]').fill("5.50");
  await expect(dialog.locator(".entry-preview")).toContainText("$25.51");
  await expect(dialog.locator(".entry-preview")).toContainText("2 / 6");
  await dialog
    .getByRole("button", { name: "Confirm empty payment fields as 0" })
    .click();
  await expect(dialog.locator(".entry-preview")).toContainText("6 / 6");
  await expect(dialog.locator('[name="cost_produce"]')).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(
    dialog.getByRole("button", { name: "Keep editing", exact: true }),
  ).toBeFocused();
  await expect(dialog.locator('[name="cash"]')).not.toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog.locator('[name="cash"]')).toHaveValue("20.01");
  await dialog
    .getByRole("button", { name: "Save record", exact: true })
    .focus();
  await page.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Close dialog", exact: true }),
  ).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
});

test("inventory shows the stock difference, fills calculated closing and saves fractional quantities", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await page
    .getByRole("button", { name: "Add inventory", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".entry-preview")).toContainText(
    "Fill the other six quantities",
  );
  for (const [key, value] of Object.entries({
    market: "IO stock fixture",
    product: "IO greens",
    unit: "lb",
    opening: "10.5",
    received: "2.5",
    sold: "6",
    donated: "1",
    spoiled: "0.5",
    transferred: "1",
    closing: "5.5",
    source_ref: "UI test only",
  })) {
    await dialog.locator(`[name="${key}"]`).fill(value);
  }
  await expect(dialog.locator(".entry-preview strong")).toHaveText("4.5 lb");
  await expect(dialog.locator(".entry-preview")).toContainText(
    "Difference: 1 lb",
  );
  await dialog
    .getByRole("button", { name: "Use calculated closing", exact: true })
    .click();
  await expect(dialog.locator('[name="closing"]')).toHaveValue("4.5");
  await expect(dialog.locator(".entry-preview")).toContainText(
    "Stock balances.",
  );
  await dialog
    .getByRole("button", { name: "Save record", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("row").filter({ hasText: "IO stock fixture" }),
  ).toContainText("4.5");
  await page.reload();
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "IO stock fixture" }),
  ).toContainText("IO greens");
});

test("column mapping shows source samples and missing fields before an actual import", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "My records", exact: true }).click();
  await page
    .getByRole("link", { name: "Import & export", exact: true })
    .click();
  await page.getByLabel("Import file", { exact: true }).setInputFiles({
    name: "manual.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("day,place,cash\n2026-11-17,Mapping fixture,12.50\n"),
  });
  await expect(page.locator(".mapping-progress")).toContainText(
    "Required fields still needed",
  );
  await page.getByText("Preview source rows", { exact: false }).click();
  await expect(page.locator(".source-preview")).toContainText(
    "Mapping fixture",
  );
  await page.getByLabel("Map date", { exact: true }).selectOption("day");
  await page.getByLabel("Map market", { exact: true }).selectOption("place");
  await page.getByRole("checkbox").check();
  await expect(page.locator(".mapping-progress")).toContainText(
    "Required columns are mapped",
  );
  await expect(
    page.getByLabel("Map cash_usd", { exact: true }).locator(".."),
  ).toContainText("12.50");
  await page
    .getByRole("button", { name: "Validate & preview", exact: true })
    .click();
  await expect(page.locator(".import-feedback")).toBeFocused();
  await page
    .getByRole("button", { name: "Confirm import", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("1 added");
  await page.getByRole("link", { name: "Market log", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Mapping fixture" }),
  ).toContainText("$12.50");
});

test("manual Excel header selection restores columns hidden by the guessed heading", async ({
  page,
}) => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Field log");
  sheet.addRows([
    ["Market activity log"],
    ["Semester", "Fall"],
    ["Business day", "Site code", "Cash collected"],
    ["2026-11-17", "Header fixture", 25],
  ]);
  await page.goto("./?view=exchange");
  await page.getByRole("button", { name: "My records", exact: true }).click();
  await page.getByLabel("Import file", { exact: true }).setInputFiles({
    name: "manual.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
  const header = page.getByRole("spinbutton", {
    name: "Header row",
    exact: true,
  });
  await expect(header).toHaveValue("2");
  await header.fill("3");
  await page
    .getByRole("button", { name: "Use header row", exact: true })
    .click();
  await page
    .getByLabel("Map date", { exact: true })
    .selectOption("Business day");
  await page
    .getByLabel("Map market", { exact: true })
    .selectOption("Site code");
  await page
    .getByLabel("Map cash_usd", { exact: true })
    .selectOption("Cash collected");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Validate & preview", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm import", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("1 added");
  await page.getByRole("link", { name: "Market log", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Header fixture" }),
  ).toContainText("$25.00");
});

test("import accepts a dropped file and lets users clear it without changing records", async ({
  page,
}) => {
  await page.goto("./");
  await page
    .getByRole("link", { name: "Import & export", exact: true })
    .click();
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(
      new File(
        ["day,place,cash\n2026-11-17,Dropped fixture,10"],
        "dropped.csv",
        { type: "text/csv" },
      ),
    );
    return data;
  });
  await page
    .locator(".upload-zone")
    .dispatchEvent("drop", { dataTransfer: transfer });
  await expect(page.locator(".import-file-summary")).toContainText(
    "dropped.csv",
  );
  await page.getByLabel("Map date", { exact: true }).selectOption("day");
  await page.getByLabel("Map market", { exact: true }).selectOption("place");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Validate & preview", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Confirm import", exact: true }),
  ).toBeVisible();
  const multiple = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    for (const name of ["first.csv", "second.csv"]) {
      data.items.add(
        new File(["date,market\n2026-11-17,Unused"], name, {
          type: "text/csv",
        }),
      );
    }
    return data;
  });
  await page
    .locator(".upload-zone")
    .dispatchEvent("drop", { dataTransfer: multiple });
  await expect(page.getByRole("alert")).toContainText(
    "Choose one file at a time",
  );
  await expect(
    page.getByRole("button", { name: "Confirm import", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Clear file", exact: true }).click();
  await expect(page.locator(".mapping-list")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Confirm import", exact: true }),
  ).toHaveCount(0);
});

test("exports name the generated file, handle failure and still export all matching records", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await page.getByRole("link", { name: "Market log", exact: true }).click();
  await page.evaluate(() => {
    const original = URL.createObjectURL;
    URL.createObjectURL = () => {
      URL.createObjectURL = original;
      throw new Error("Simulated download failure");
    };
  });
  await page.getByRole("button", { name: "Filtered CSV", exact: true }).click();
  await expect(page.locator(".download-feedback")).toContainText(
    "Download could not start",
  );
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Filtered CSV", exact: true }).click();
  const file = await downloading;
  await expect(page.locator(".download-feedback")).toContainText(
    file.suggestedFilename(),
  );
  expect(
    parseCSV(await readFile((await file.path())!, "utf8")).rows.length,
  ).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("mobile quote and record dialogs keep save visible and preserve drafts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("./");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Procurement", exact: true }).click();
  await page.getByRole("button", { name: "Add quote", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Supplier", { exact: true }).fill("Draft supplier");
  await expect(
    dialog.getByRole("button", { name: "Save quote", exact: true }),
  ).toBeInViewport();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Keep editing", exact: true })
    .click();
  await expect(dialog.getByLabel("Supplier", { exact: true })).toHaveValue(
    "Draft supplier",
  );
  await page.screenshot({
    path: test.info().outputPath("quote-mobile.png"),
    animations: "disabled",
  });
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await dialog
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Market log", exact: true }).click();
  await page
    .getByRole("button", { name: "Log market day", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Save record", exact: true }),
  ).toBeInViewport();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    if (width === 320) {
      const date = await dialog.locator('[name="date"]').boundingBox();
      expect(date!.width).toBeGreaterThan(240);
    }
    await expect(
      dialog.getByRole("button", { name: "Save record", exact: true }),
    ).toBeInViewport();
    await page.screenshot({
      path: test.info().outputPath(`record-${width}.png`),
      animations: "disabled",
    });
  }
});
