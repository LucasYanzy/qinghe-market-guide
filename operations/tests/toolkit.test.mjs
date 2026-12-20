import test from "node:test";
import assert from "node:assert/strict";
import {
  exampleData,
  parseCSV,
  readWorkbook,
  prepareImport,
  prepareWorkbook,
  columnsFor,
  guessMapping,
  buildWorkbook,
  delimited,
  ImportValidationError,
  recordValues,
  recordTable,
} from "../src/data.ts";
import { createBackupFiles } from "../shared/backup.ts";
import { datasetSchema, mergeRecords, sales } from "../shared/domain.ts";
import {
  procure,
  procurementDefaults,
  performance,
  quoteGroup,
} from "../shared/analytics.ts";
import {
  readBrowserRecords,
  writeBrowserRecords,
  recordsStorageKey,
} from "../src/browserStorage.ts";
const store = () => {
  const v = new Map();
  return { getItem: (k) => v.get(k) ?? null, setItem: (k, x) => v.set(k, x) };
};
test("legacy browser records gain an empty quote register without losing values or revision", () => {
  const s = store(),
    old = exampleData();
  delete old.quotes;
  s.setItem(recordsStorageKey, JSON.stringify({ ...old, revision: 7 }));
  const migrated = readBrowserRecords(s);
  assert.equal(migrated.sessions.length, 10);
  assert.equal(migrated.revision, 7);
  assert.deepEqual(migrated.quotes, []);
  const q = exampleData().quotes[0];
  writeBrowserRecords(s, "records/quotes", { record: q }, 7);
  const next = readBrowserRecords(s);
  assert.equal(
    next.sessions.reduce((n, r) => n + sales(r), 0),
    443225,
  );
  assert.equal(next.quotes.length, 1);
  writeBrowserRecords(s, "delete/quotes/" + q.id, {}, 8);
  assert.equal(readBrowserRecords(s).quotes.length, 0);
});
test("large JSON backups split at UTF-8 byte boundaries and preserve every record", async () => {
  const original = exampleData();
  original.sessions[0].notes = "雪".repeat(50);
  const maxBytes = 1800;
  const files = createBackupFiles(original, "recorded", maxBytes);
  assert.ok(files.length > 1);
  let restored = { sessions: [], inventory: [], quotes: [] };
  for (const file of files) {
    assert.ok(file.size <= maxBytes);
    const backup = JSON.parse(await file.text());
    assert.equal(backup.kind, "qinghe-operations-backup-v1");
    assert.equal(backup.provenance, "recorded");
    restored = mergeRecords(restored, datasetSchema.parse(backup.data)).data;
  }
  assert.deepEqual(restored, original);
});
test("whole-workbook roundtrip preserves exact records, unknowns, IDs and quotes while ignoring analysis", async () => {
  const original = exampleData(),
    book = await buildWorkbook(original, true),
    bytes = await book.xlsx.writeBuffer();
  // A formatting-only cell and an Excel formula result must not change header discovery.
  book.getWorksheet("Market days").getCell("AZ200").fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFFFFFFF" },
  };
  const marketSheet = book.getWorksheet("Market days");
  assert.ok(marketSheet.getCell("B2").value instanceof Date);
  assert.equal(marketSheet.getCell("B2").numFmt, "yyyy-mm-dd");
  assert.equal(marketSheet.autoFilter.to.row, original.sessions.length + 1);
  const file = new File([await book.xlsx.writeBuffer()], "example.xlsx");
  const tables = await readWorkbook(file),
    prepared = prepareWorkbook(tables, "example.xlsx");
  assert.deepEqual(prepared.data, original);
  assert.equal(prepared.sheets.length, 3);
  assert.ok(prepared.ignored.includes("Summary"));
  assert.equal(mergeRecords(original, prepared.data).skipped, 14);
  await assert.rejects(() => readWorkbook(file, false), /Example workbooks/);
  const empty = await buildWorkbook(
    datasetSchema.parse({ sessions: [], inventory: [] }),
    false,
    { contents: "template" },
  );
  const template = prepareWorkbook(
    await readWorkbook(
      new File([await empty.xlsx.writeBuffer()], "template.xlsx"),
    ),
    "template.xlsx",
  );
  assert.deepEqual(template.data, { sessions: [], inventory: [], quotes: [] });
  assert.ok(bytes.byteLength > 6000);
});
test("Excel imports cached percentages and reports mapped cell errors at their physical addresses", async () => {
  const data = exampleData();
  data.quotes = [{ ...data.quotes[0], yield_pct: 92.5 }];
  const book = await buildWorkbook(data, false);
  const quotes = book.getWorksheet("Supplier quotes");
  quotes.getCell("L2").numFmt = "0.0%";
  quotes.getCell("L2").value = { formula: "0.9+0.025", result: 0.925 };
  book.getWorksheet("Summary").getCell("B2").value = {
    formula: "Missing!A1",
    result: { error: "#REF!" },
  };
  const read = async () =>
    readWorkbook(new File([await book.xlsx.writeBuffer()], "records.xlsx"));
  assert.deepEqual(prepareWorkbook(await read(), "records.xlsx").data, data);
  quotes.getCell("L2").value = { formula: "1/0", result: { error: "#DIV/0!" } };
  book.getWorksheet("Market days").getCell("G3").value = { formula: "1+1" };
  const invalid = await read();
  assert.throws(
    () => prepareWorkbook(invalid, "records.xlsx"),
    (error) => {
      assert.ok(error instanceof ImportValidationError);
      assert.deepEqual(
        error.issues.map(({ sheet, row }) => [sheet, row]),
        [
          ["Market days", 3],
          ["Supplier quotes", 2],
        ],
      );
      assert.match(error.issues[0].message, /G3.*saved calculated values/);
      assert.match(error.issues[1].message, /L2.*#DIV\/0!/);
      return true;
    },
  );
});
test("Excel finds record headers beneath merged titles and instruction rows", async () => {
  const data = exampleData();
  const book = await buildWorkbook(data, false, { contents: "records" });
  assert.deepEqual(
    book.worksheets.map((sheet) => sheet.name),
    ["Read me", "Market days", "Inventory", "Supplier quotes"],
  );
  const sessions = book.getWorksheet("Market days");
  sessions.insertRows(1, [
    ["Fall sales"],
    ["Sources", "Point-of-sale and manager notes"],
    [],
  ]);
  sessions.mergeCells("A1:E1");
  const file = new File([await book.xlsx.writeBuffer()], "with-title.xlsx");
  const tables = await readWorkbook(file, false);
  assert.equal(tables["Market days"].headerRow, 4);
  assert.equal(tables["Market days"].rowNumbers[0], 5);
  assert.deepEqual(prepareWorkbook(tables, file.name).data, data);
});
test("CSV/TSV handle quoted newlines, zero and blanks; exports escape formulas; customers never map to transactions", async () => {
  const data = exampleData(),
    s = {
      ...data.sessions[0],
      market: "=SUM(A1:A2)",
      notes: '  First line\n"Second", line  ',
      transactions: null,
    };
  const headers = [
    ...columnsFor("sessions"),
    "__provenance",
    "__export_format",
  ];
  for (const d of [",", "\t"]) {
    const text = delimited(
      headers,
      [[...recordValues("sessions", s), "recorded", "qinghe-table-v1"]],
      d,
    );
    assert.ok(text.includes("'=SUM"));
    const table = parseCSV(text, d),
      restored = prepareImport(
        table,
        guessMapping(table.headers, columnsFor("sessions")),
        "sessions",
        "test",
        false,
      );
    assert.deepEqual(restored.sessions, [s]);
  }
  assert.equal(guessMapping(["customers"], ["transactions"]).transactions, "");
  assert.throws(() => parseCSV('a,b\n"x"oops,y'), /Unexpected text/);
  assert.throws(() => parseCSV("a,a\n1,2"), /unique/);
  const synthetic = delimited(headers, [
    [...recordValues("sessions", s), "synthetic", "qinghe-table-v1"],
  ]);
  await assert.rejects(
    () => readWorkbook(new File([synthetic], "demo.csv"), false),
    /Example tables/,
  );
});
test("validation reports all bad rows with worksheet line numbers and never returns a partial import", () => {
  const table = parseCSV(
    "日期,点位,cash_usd,credit_usd,snap_usd,market_bucks_usd,wic_usd,other_usd\n2026-02-30,A,10,0,0,0,0,0\n2026-11-01,B,no,0,0,0,0,0\n2026-11-02,C,10,0,0,0,0,0",
  );
  assert.throws(
    () =>
      prepareImport(
        table,
        guessMapping(table.headers, columnsFor("sessions")),
        "sessions",
        "Sheet A",
        false,
      ),
    (e) => {
      assert.ok(e instanceof ImportValidationError);
      assert.equal(e.issues.length, 2);
      assert.deepEqual(
        e.issues.map((i) => i.row),
        [2, 3],
      );
      return true;
    },
  );
});
test("record table exports preserve literal apostrophes and escaped text in CSV and TSV", async () => {
  const notes = [
    "'= a literal quote",
    "\tindented",
    "\rline",
    "  + amount",
    "''two quotes",
  ];
  const sessions = notes.map((note, i) => ({
    ...exampleData().sessions[0],
    id: `session-${i}`,
    market: "@ Market",
    session: `Day ${i}`,
    notes: note,
  }));
  const data = { sessions, inventory: [], quotes: [] };
  for (const [ext, sep] of [
    ["csv", ","],
    ["tsv", "\t"],
  ]) {
    const text = recordTable(data, "sessions", false, sep);
    assert.ok(text.includes("'@ Market"));
    const name = `records.${ext}`;
    const table = (await readWorkbook(new File([text], name), false))[name];
    const imported = prepareImport(
      table,
      guessMapping(table.headers, columnsFor("sessions")),
      "sessions",
      name,
      false,
    );
    assert.deepEqual(imported, data);
    assert.equal(mergeRecords(data, imported).skipped, notes.length);
  }
});
test("delivered cost rounds packs, obeys minimums, includes handling and yield, and exposes zero-demand break-even", () => {
  const q = {
    ...exampleData().quotes[0],
    pack_size: 20,
    pack_price: 3000,
    minimum_order: 10000,
    delivery: 1000,
    handling: 200,
    yield_pct: 80,
  };
  const p = {
      ...procurementDefaults,
      target: 30,
      demand: 50,
      price: 5,
      session_cost: 20,
    },
    r = procure(q, p);
  assert.equal(r.packs, 4);
  assert.equal(r.purchased, 80);
  assert.equal(r.usable, 64);
  assert.equal(r.delivered, 138);
  assert.equal(r.effective, 138 / 64);
  assert.equal(r.surplus, 14);
  assert.equal(r.contribution, 92);
  assert.equal(r.breakEven, 158 / 50);
  assert.equal(procure(q, p, 0).breakEven, null);
  assert.equal(procure(q, p, 100).unmet, 36);
  assert.throws(() => procure({ ...q, pack_price: 0 }, p), /zero-price/);
  assert.throws(() => procure(q, { ...p, target: 0 }));
  assert.notEqual(quoteGroup(q), quoteGroup({ ...q, unit: "box" }));
});
test("performance never compares full sales against partial costs or mixes unknown transaction populations", () => {
  const s = exampleData().sessions[0],
    rows = [
      {
        ...s,
        market: "A",
        transactions: 2,
        tenders: {
          ...s.tenders,
          cash: 1000,
          credit: 0,
          snap: 0,
          market_bucks: 0,
        },
        costs: { produce: 200, labor: 100, transport: 0, other: 0 },
      },
      {
        ...s,
        id: "missing",
        market: "A",
        transactions: null,
        costs: { ...s.costs, other: null },
      },
      {
        ...s,
        id: "cancel",
        market: "A",
        status: "cancelled",
        transactions: 0,
        tenders: {
          cash: 0,
          credit: 0,
          snap: 0,
          market_bucks: 0,
          wic: 0,
          other: 0,
        },
        costs: { produce: 0, labor: 100, transport: 0, other: 0 },
      },
    ];
  const p = performance(rows)[0];
  assert.equal(p.sessions, 2);
  assert.equal(p.complete, 1);
  assert.equal(p.cohortSales, 1000);
  assert.equal(p.cohortCosts, 300);
  assert.equal(p.contribution, 700);
  assert.equal(p.basket, 500);
  assert.equal(p.cancelledCosts, 100);
});

test("cancelled cost exports distinguish known partial costs, unknown costs and zero", async () => {
  const base = exampleData().sessions[0];
  const costs = { produce: null, labor: null, transport: null, other: null };
  const sessions = [
    { market: "Partial", costs: { ...costs, transport: 2500 } },
    { market: "Unknown", costs },
    { market: "Zero", costs: { produce: 0, labor: 0, transport: 0, other: 0 } },
  ].map((row, i) => ({
    ...base,
    id: `cancelled-${i}`,
    status: "cancelled",
    transactions: 0,
    tenders: Object.fromEntries(
      Object.keys(base.tenders).map((key) => [key, 0]),
    ),
    ...row,
  }));
  const book = await buildWorkbook(
    { sessions, inventory: [], quotes: [] },
    false,
  );
  const sheet = book.getWorksheet("Market performance");
  assert.equal(sheet.getCell("O1").value, "cancelled_known_costs");
  assert.equal(sheet.getCell("P1").value, "cancelled_complete_cost_sessions");
  assert.deepEqual(
    [2, 3, 4].map((row) => [
      sheet.getCell(`O${row}`).value,
      sheet.getCell(`P${row}`).value,
    ]),
    [
      [25, 0],
      [null, 0],
      [0, 1],
    ],
  );
});

test("Excel keeps cached zero and formula cents, distinguishes missing results, and rejects real sub-cent values", async () => {
  const book = await buildWorkbook(exampleData(), false, {
    contents: "records",
  });
  const sheet = book.getWorksheet("Market days");
  const load = async () =>
    readWorkbook(new File([await book.xlsx.writeBuffer()], "cash.xlsx"), false);
  sheet.getCell("H2").value = { formula: "0.1+0.2", result: 0.1 + 0.2 };
  sheet.getCell("I2").value = { formula: "1-1", result: 0 };
  sheet.getCell("N2").value = { formula: "1-1", result: 0 };
  sheet.getCell("O2").value = null;
  sheet.getCell("R2").value = null;
  const tables = await load();
  const prepared = prepareWorkbook(tables, "cash.xlsx").data;
  const first = prepared.sessions[0];
  assert.equal(first.tenders.cash, 30);
  assert.equal(first.tenders.credit, 0);
  assert.equal(first.costs.produce, 0);
  assert.equal(first.costs.labor, null);
  assert.equal(first.source_ref, "cash.xlsx / Market days");
  const table = tables["Market days"];
  const oneSheet = prepareImport(
    table,
    guessMapping(table.headers, columnsFor("sessions")),
    "sessions",
    "cash.xlsx",
    false,
    "Market days",
  );
  assert.equal(mergeRecords(prepared, oneSheet).skipped, 10);
  sheet.getCell("H2").value = { formula: "1/8", result: 0.125 };
  sheet.getCell("I3").value = { formula: "1-1" };
  const bad = await load();
  assert.throws(
    () => prepareWorkbook(bad, "cash.xlsx"),
    (error) => {
      assert.equal(error.issues.length, 2);
      assert.match(error.issues[0].message, /cash_usd.*two decimals/);
      assert.match(error.issues[1].message, /I3.*saved calculated/);
      return true;
    },
  );
});

test("an ambiguous record header cannot silently drop a sheet from a workbook", async () => {
  const book = await buildWorkbook(exampleData(), false);
  book.getWorksheet("Inventory").getCell("O1").value = "received";
  await assert.rejects(
    readWorkbook(new File([await book.xlsx.writeBuffer()], "logs.xlsx")),
    /Inventory.*Row 1.*duplicate column/,
  );
});

test("weekly and payment reports reconcile held rows across years and omit undefined shares", async () => {
  const zero = {
    cash: 0,
    credit: 0,
    snap: 0,
    market_bucks: 0,
    wic: 0,
    other: 0,
  };
  const sessions = ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-04"].map(
    (date, i) => ({
      ...exampleData().sessions[i],
      date,
      market: i === 0 ? "Campus" : "CAMPUS",
      status: i === 2 ? "cancelled" : "held",
      transactions: i === 2 ? 0 : 1,
      tenders: i === 2 ? zero : { ...zero, cash: 101, snap: 202 },
    }),
  );
  const book = await buildWorkbook(
    { sessions, inventory: [], quotes: [] },
    false,
    { tender: "cash" },
  );
  const weekly = book.getWorksheet("Weekly sales");
  assert.equal(weekly.rowCount, 3);
  assert.equal(weekly.getCell("A2").value, "2026-12-28");
  assert.equal(weekly.getCell("B2").value, 6.06);
  assert.equal(weekly.getCell("B3").value, 3.03);
  assert.equal(book.getWorksheet("Market performance").rowCount, 2);
  const mix = book.getWorksheet("Payment mix");
  assert.equal(mix.getCell("B2").value, 3.03);
  assert.equal(mix.getCell("C2").value, 1 / 3);
  const empty = await buildWorkbook(
    { sessions: [sessions[2]], inventory: [], quotes: [] },
    false,
  );
  assert.equal(empty.getWorksheet("Payment mix").getCell("C2").value, null);
});
