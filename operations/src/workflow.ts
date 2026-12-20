import {
  sales,
  totalCosts,
  type Cost,
  type Inventory,
  type Session,
  type Tender,
} from "../shared/domain.ts";

export const pages = [
  "overview",
  "sessions",
  "inventory",
  "exchange",
  "planning",
  "procurement",
] as const;
export type Page = (typeof pages)[number];
export type Register = "sessions" | "inventory";
export type Period = "day" | "week" | "month";

export const emptyScope = { market: "", from: "", to: "" };
export type Scope = typeof emptyScope;
type RecordStatus =
  "" | "held" | "cancelled" | "complete" | "incomplete" | "spoiled";
type RecordSort = "date_desc" | "date_asc" | "sales_desc" | "product";
export type RegisterFilters = {
  search: string;
  status: RecordStatus;
  tender: Tender | "";
  cost: Cost | "";
  session: string;
  sort: RecordSort;
};
export const defaultRegisterFilters: RegisterFilters = {
  search: "",
  status: "",
  tender: "",
  cost: "",
  session: "",
  sort: "date_desc",
};
export type RecordFocus = Partial<
  Scope & Omit<RegisterFilters, "search" | "sort">
> & {
  label: [string, string];
};

export function matchesMarket(row: Pick<Session, "market">, market: string) {
  return (
    !market || row.market.trim().toLowerCase() === market.trim().toLowerCase()
  );
}

export function inScope(row: Pick<Session, "date" | "market">, scope: Scope) {
  return (
    matchesMarket(row, scope.market) &&
    (!scope.from || row.date >= scope.from) &&
    (!scope.to || row.date <= scope.to)
  );
}

export function filterSessions(rows: Session[], filters: RegisterFilters) {
  const query = filters.search.trim().toLowerCase();
  return rows
    .filter((row) => {
      const matchesStatus = {
        "": true,
        held: row.status === "held",
        cancelled: row.status === "cancelled",
        complete: row.status === "held" && totalCosts(row) !== null,
        incomplete: row.status === "held" && totalCosts(row) === null,
        spoiled: false,
      }[filters.status];
      return (
        matchesStatus &&
        (!filters.tender || row.tenders[filters.tender] > 0) &&
        (!filters.cost ||
          (row.status === "held" && row.costs[filters.cost] === null)) &&
        (!filters.session ||
          row.session.toLowerCase() === filters.session.toLowerCase()) &&
        (!query ||
          [row.date, row.market, row.session, row.source_ref, row.notes]
            .join(" ")
            .toLowerCase()
            .includes(query))
      );
    })
    .sort((a, b) => {
      if (filters.sort === "sales_desc") return sales(b) - sales(a);
      if (filters.sort === "date_asc") return a.date.localeCompare(b.date);
      return b.date.localeCompare(a.date);
    });
}

export function filterInventory(rows: Inventory[], filters: RegisterFilters) {
  const query = filters.search.trim().toLowerCase();
  return rows
    .filter(
      (row) =>
        (filters.status !== "spoiled" || row.spoiled > 0) &&
        (!query ||
          [
            row.date,
            row.market,
            row.session,
            row.product,
            row.unit,
            row.source_ref,
            row.notes,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query)),
    )
    .sort((a, b) => {
      if (filters.sort === "product") return a.product.localeCompare(b.product);
      if (filters.sort === "date_asc") return a.date.localeCompare(b.date);
      return b.date.localeCompare(a.date);
    });
}

// Chart buckets use calendar dates in UTC, independent of the browser's timezone.
export function periodRange(
  key: string,
  period: Period,
  selection: { from: string; to: string } = { from: "", to: "" },
) {
  const start = period === "month" ? key.slice(0, 7) + "-01" : key;
  const end = new Date(start + "T12:00:00Z");
  if (period === "week") end.setUTCDate(end.getUTCDate() + 6);
  if (period === "month") end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const last = end.toISOString().slice(0, 10);
  return {
    from: selection.from && selection.from > start ? selection.from : start,
    to: selection.to && selection.to < last ? selection.to : last,
  };
}
