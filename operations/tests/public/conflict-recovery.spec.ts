import { test, expect, type Page } from "@playwright/test";
import { exampleData } from "../../src/data";
import { recordsStorageKey } from "../../src/browserStorage";

async function openRecords(
  page: Page,
  view: "sessions" | "procurement" | "exchange",
) {
  await page.goto("./?view=" + view);
  await page.getByRole("button", { name: "My records", exact: true }).click();
  await expect(
    page.getByText("Saved in this browser · export to back up"),
  ).toBeVisible();
}

test("an unrelated update allows a draft retry while a changed quote blocks stale deletion", async ({
  page,
  context,
}) => {
  const data = exampleData();
  const session = data.sessions[0];
  const quote = data.quotes[0];
  await context.addInitScript(
    ({ key, data }) => {
      if (localStorage.getItem(key) === null)
        localStorage.setItem(key, JSON.stringify({ ...data, revision: 0 }));
    },
    { key: recordsStorageKey, data },
  );
  const editor = await context.newPage();
  await openRecords(page, "procurement");
  await openRecords(editor, "sessions");
  await page
    .getByRole("button", { name: "Edit quote " + quote.supplier, exact: true })
    .click();
  const quoteDialog = page.getByRole("dialog");
  await quoteDialog.locator('[name="pack_price"]').fill("9.87");

  const marketDialog = editor.getByRole("dialog");
  await editor
    .getByRole("button", {
      name: `Edit ${session.date} ${session.market}`,
      exact: true,
    })
    .click();
  await marketDialog
    .locator('[name="notes"]')
    .fill("Updated from the other tab");
  await marketDialog
    .getByRole("button", { name: "Save record", exact: true })
    .click();
  await expect(marketDialog).toBeHidden();

  const save = quoteDialog.getByRole("button", {
    name: "Save quote",
    exact: true,
  });
  await save.click();
  await expect(quoteDialog.getByRole("alert")).toContainText(
    "Latest records loaded",
  );
  await expect(quoteDialog.locator('[name="pack_price"]')).toHaveValue("9.87");
  await save.click();
  await expect(quoteDialog).toBeHidden();

  await editor.getByRole("link", { name: "Procurement", exact: true }).click();
  await editor
    .getByRole("button", {
      name: "Delete quote " + quote.supplier,
      exact: true,
    })
    .click();
  const remove = marketDialog.getByRole("button", {
    name: "Delete quote",
    exact: true,
  });
  await remove.click();
  await expect(marketDialog.getByRole("alert")).toContainText(
    "This record has a newer version",
  );
  await expect(remove).toBeDisabled();
  await marketDialog.getByText("See what changed").click();
  await expect(
    marketDialog.getByRole("row", { name: /Pack price/ }),
  ).toContainText("$9.87");
});

test("an import rechecks its preview against records saved by another tab", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await openRecords(page, "exchange");
  await openRecords(other, "exchange");

  async function preview(target: Page, rows: string) {
    const header =
      "date,market,cash_usd,credit_usd,snap_usd,market_bucks_usd,wic_usd,other_usd,source_ref\n";
    await target.getByLabel("Import file", { exact: true }).setInputFiles({
      name: "revision-fixture.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(header + rows),
    });
    await target
      .getByRole("button", { name: "Validate & preview", exact: true })
      .click();
  }
  const confirm = (target: Page) =>
    target.getByRole("button", { name: "Confirm import", exact: true });
  const first = "2026-11-12,Fixture first,10,0,0,0,0,0,Fixture\n";
  const second = "2026-11-13,Fixture second,15,0,0,0,0,0,Fixture\n";
  await preview(page, first + second);
  await expect(page.getByText("2 to add", { exact: true })).toBeVisible();
  await preview(other, first);
  await confirm(other).click();
  await expect(other.getByRole("status")).toContainText("1 added");

  await confirm(page).click();
  await expect(page.getByRole("alert")).toContainText("Latest records loaded");
  await expect(page.getByText("1 to add", { exact: true })).toBeVisible();
  await expect(
    page.getByText("1 duplicates to skip", { exact: true }),
  ).toBeVisible();
  await confirm(page).click();
  await expect(page.getByRole("status")).toContainText("1 added");

  const third = "2026-11-14,Fixture third,20,0,0,0,0,0,Fixture\n";
  await preview(page, third);
  await other.reload();
  await other.getByRole("button", { name: "My records", exact: true }).click();
  await preview(other, third.replace(",20,", ",25,"));
  await confirm(other).click();
  await expect(other.getByRole("status")).toContainText("1 added");
  await confirm(page).click();
  await expect(page.getByRole("alert")).toContainText(
    "Conflicting existing record",
  );
  await expect(confirm(page)).toHaveCount(0);
});
