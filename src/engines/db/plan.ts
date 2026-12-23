/**
 * A small query planner for one PostgreSQL-like database of a payment company. It lists the ways to run a query,
 * estimates each one from table sizes and statistics, picks the cheapest, and says what running it really costs.
 * That gap between estimate and reality is where slow plans come from, so both numbers stay visible.
 */
export type MainIndex = "none" | "shop" | "date-shop" | "shop-date" | "covering";
export type ReadKind = "list" | "total" | "find" | "page" | "settle";
export type ShopSize = "small" | "medium" | "big";

export interface PlanConfig {
  /** The index that serves a shop's payments. */
  main: MainIndex;
  /** The index for the login: on email, or on lower(email). */
  email: "plain" | "lower";
  /** What the planner knows about today's payments. */
  stats: "stale" | "fresh";
  paging: "offset" | "keyset";
}

/* ------------------------------------------------------------------ the data */
export const PAYMENTS = 10_000_000;
export const CUSTOMERS = 1_000_000;
export const ROWS_PER_PAGE = 50;
export const ENTRIES_PER_PAGE = 250;
/** The table holds the last 100 days; "this month" is 30 of them. */
export const MONTH = 0.3;
export const LIST_SIZE = 20;
export const PAGE_ROWS = 100;
/** Payments waiting for settlement today. */
export const NEW_TODAY = 80_000;
export const SHOP_ROWS: Readonly<Record<ShopSize, number>> = { small: 200, medium: 10_000, big: 200_000 };

/* ------------------------------------------------------------------ what things cost, in ms of one core */
/** The next page in a row, including looking at its rows. */
const SEQ_PAGE = 0.004;
/** A page somewhere else in the table. */
export const RANDOM_PAGE = 0.03;
/** One entry in an index leaf. */
const ENTRY = 0.0001;
const LEVELS = 4;
const DESCENT = 0.04;
const HASH_ROW = 0.0001;
const sortMs = (n: number): number => (n < 2 ? 0 : n * Math.log2(n) * 0.000015);

/* ------------------------------------------------------------------ plans */
export interface PlanNode {
  depth: number;
  op: string;
  /** Condition or filter, as EXPLAIN prints it. */
  cond?: string;
  est: number;
  rows: number;
  loops: number;
  pages: number;
  ms: number;
  /** Rows read and thrown away. */
  removed?: number;
  /** The line to look at. */
  bad?: boolean;
}

export interface Plan {
  kind: ReadKind;
  /** Short name of the way it was run. */
  name: string;
  nodes: PlanNode[];
  /** What it really costs. */
  ms: number;
  pages: number;
  /** What the planner expected it to cost. */
  estMs: number;
  /** Rows or index entries it had to look at. */
  looked: number;
  returned: number;
}

type Draft = Omit<Plan, "kind">;
const n = (depth: number, op: string, est: number, rows: number, pages: number, ms: number, more: Partial<PlanNode> = {}): PlanNode => ({ depth, op, est, rows, loops: 1, pages, ms, ...more });
const draft = (name: string, nodes: PlanNode[], looked: number, returned: number, estMs = nodes[0].ms): Draft => ({ name, nodes, ms: nodes[0].ms, pages: nodes[0].pages, estMs, looked, returned });
const cheapest = (kind: ReadKind, list: Draft[]): Plan => ({ kind, ...list.reduce((a, b) => (b.estMs < a.estMs ? b : a)) });

const TABLE_PAGES = PAYMENTS / ROWS_PER_PAGE;
const SEQ_ALL = TABLE_PAGES * SEQ_PAGE;
const leaf = (entries: number): number => Math.ceil(entries / ENTRIES_PER_PAGE);

/** The newest `take` payments of a shop. */
function newest(c: PlanConfig, kind: "list" | "page", shop: ShopSize, take: number, skip: number, allColumns: boolean): Plan {
  const own = SHOP_ROWS[shop];
  const need = Math.min(own, take + skip);
  const got = Math.max(0, need - skip);
  const seqSort = own === need ? sortMs(own) : own * Math.log2(need + 1) * 0.000008;
  const seq = SEQ_ALL + seqSort;
  const drafts: Draft[] = [
    draft("full scan", [
      n(0, "Limit", got, got, TABLE_PAGES, seq),
      n(1, "Sort", own, need, TABLE_PAGES, seq, { cond: "Sort Key: created_at DESC" }),
      n(2, "Seq Scan on payments", own, own, TABLE_PAGES, SEQ_ALL, { cond: "Filter: shop_id = $1", removed: PAYMENTS - own, bad: true }),
    ], PAYMENTS, got),
  ];
  if (c.main === "shop") {
    const read = DESCENT + own * (ENTRY + RANDOM_PAGE);
    drafts.push(draft("index, then sort", [
      n(0, "Limit", got, got, own + LEVELS, read + sortMs(own)),
      n(1, "Sort", own, need, own + LEVELS, read + sortMs(own), { cond: "Sort Key: created_at DESC" }),
      n(2, "Index Scan using payments_shop_idx", own, own, own + LEVELS, read, { cond: "Index Cond: shop_id = $1", bad: own > 1000 }),
    ], own, got));
  }
  if (c.main === "date-shop") {
    const entries = Math.min(PAYMENTS, Math.round((need * PAYMENTS) / own));
    const ms = DESCENT + entries * ENTRY + leaf(entries) * SEQ_PAGE + need * RANDOM_PAGE;
    drafts.push(draft("walks the index by date", [
      n(0, "Limit", got, got, leaf(entries) + need + LEVELS, ms),
      n(1, "Index Scan Backward using payments_date_shop_idx", need, need, leaf(entries) + need + LEVELS, ms, { cond: "Index Cond: created_at >= $2 AND shop_id = $1", bad: entries > 100_000 }),
    ], entries, got));
  }
  if (c.main === "shop-date" || c.main === "covering") {
    const only = c.main === "covering" && !allColumns;
    const ms = DESCENT + need * ENTRY + leaf(need) * SEQ_PAGE + (only ? 0 : need * RANDOM_PAGE);
    const pages = LEVELS + leaf(need) - 1 + (only ? 0 : need);
    drafts.push(draft(only ? "index only" : "index, in order", [
      n(0, "Limit", got, got, pages, ms),
      n(1, `Index ${only ? "Only " : ""}Scan Backward using payments_shop_date_idx`, need, need, pages, ms, { cond: "Index Cond: shop_id = $1 AND created_at >= $2", bad: skip > 1000 }),
    ], need, got));
  }
  return cheapest(kind, drafts);
}

/** The sum of a shop's payments this month. */
function total(c: PlanConfig, shop: ShopSize): Plan {
  const own = SHOP_ROWS[shop];
  const month = own * MONTH;
  const sum = (d: Draft): Draft => ({ ...d, returned: 1 });
  const drafts: Draft[] = [
    sum(draft("full scan", [
      n(0, "Aggregate", 1, 1, TABLE_PAGES, SEQ_ALL + month * ENTRY),
      n(1, "Seq Scan on payments", month, month, TABLE_PAGES, SEQ_ALL, { cond: "Filter: shop_id = $1 AND created_at >= $2", removed: PAYMENTS - month, bad: true }),
    ], PAYMENTS, 1)),
  ];
  const viaIndex = (index: string, entries: number, fetched: number, cond: string, only = false): void => {
    const ms = DESCENT + entries * ENTRY + leaf(entries) * SEQ_PAGE + (only ? 0 : fetched * RANDOM_PAGE);
    const pages = LEVELS + leaf(entries) + (only ? 0 : fetched);
    drafts.push(sum(draft(only ? "index only" : "index, then the table", [
      n(0, "Aggregate", 1, 1, pages, ms),
      n(1, `Index ${only ? "Only " : ""}Scan using ${index}`, month, month, pages, ms, { cond, removed: fetched > month ? fetched - month : undefined, bad: ms > 50 }),
    ], entries, 1)));
  };
  if (c.main === "shop") viaIndex("payments_shop_idx", own, own, "Index Cond: shop_id = $1  Filter: created_at >= $2");
  if (c.main === "date-shop") viaIndex("payments_date_shop_idx", PAYMENTS * MONTH, month, "Index Cond: created_at >= $2 AND shop_id = $1");
  if (c.main === "shop-date") viaIndex("payments_shop_date_idx", month, month, "Index Cond: shop_id = $1 AND created_at >= $2");
  if (c.main === "covering") viaIndex("payments_shop_date_idx", month, month, "Index Cond: shop_id = $1 AND created_at >= $2", true);
  return cheapest("total", drafts);
}

/** A customer logs in with an e-mail address, in any mix of capitals. */
function find(c: PlanConfig): Plan {
  const pages = CUSTOMERS / ROWS_PER_PAGE;
  const seq = pages * SEQ_PAGE;
  const drafts = [draft("full scan", [n(0, "Seq Scan on customers", c.email === "plain" ? CUSTOMERS / 200 : 1, 1, pages, seq, { cond: "Filter: lower(email) = lower($1)", removed: CUSTOMERS - 1, bad: true })], CUSTOMERS, 1)];
  if (c.email === "lower") drafts.push(draft("index", [n(0, "Index Scan using customers_lower_email_idx", 1, 1, LEVELS + 1, DESCENT + RANDOM_PAGE, { cond: "Index Cond: lower(email) = lower($1)" })], 1, 1));
  return cheapest("find", drafts);
}

/** Today's new payments, each with its customer. */
function settle(c: PlanConfig): Plan {
  const real = NEW_TODAY;
  const est = c.stats === "stale" ? 1 : real;
  const outerPages = LEVELS + leaf(real) + real / ROWS_PER_PAGE;
  const outerMs = (rows: number): number => DESCENT + rows * ENTRY + (rows / ROWS_PER_PAGE + leaf(rows)) * SEQ_PAGE;
  const lookup = RANDOM_PAGE;
  const custPages = CUSTOMERS / ROWS_PER_PAGE;
  const nested = (rows: number): number => outerMs(rows) + rows * lookup;
  const hash = (rows: number): number => outerMs(rows) + custPages * SEQ_PAGE + CUSTOMERS * HASH_ROW + rows * HASH_ROW;
  const outer = (depth: number): PlanNode => n(depth, "Index Scan using payments_new_idx", est, real, outerPages, outerMs(real), { cond: "Index Cond: created_at >= today  (WHERE status = 'NEW')", bad: est * 100 < real });
  return cheapest("settle", [
    draft("nested loop", [
      n(0, "Nested Loop", est, real, outerPages + real, nested(real)),
      outer(1),
      { ...n(1, "Index Scan using customers_pkey", 1, 1, real, lookup, { cond: "Index Cond: id = payments.customer_id", bad: true }), loops: real },
    ], real * 2, real, nested(est)),
    draft("hash join", [
      n(0, "Hash Join", est, real, outerPages + custPages, hash(real), { cond: "Hash Cond: payments.customer_id = customers.id" }),
      outer(1),
      n(1, "Hash", CUSTOMERS, CUSTOMERS, custPages, custPages * SEQ_PAGE + CUSTOMERS * HASH_ROW),
      n(2, "Seq Scan on customers", CUSTOMERS, CUSTOMERS, custPages, custPages * SEQ_PAGE),
    ], real + CUSTOMERS, real, hash(est)),
  ]);
}

export interface PlanArgs {
  shop?: ShopSize;
  /** Which page of the export, from 1. */
  page?: number;
}

export function planFor(kind: ReadKind, c: PlanConfig, a: PlanArgs = {}): Plan {
  const shop = a.shop ?? "medium";
  switch (kind) {
    case "list":
      return newest(c, "list", shop, LIST_SIZE, 0, false);
    case "page":
      return newest(c, "page", shop, PAGE_ROWS, c.paging === "offset" ? ((a.page ?? 1) - 1) * PAGE_ROWS : 0, true);
    case "total":
      return total(c, shop);
    case "find":
      return find(c);
    case "settle":
      return settle(c);
  }
}

export const INDEX_SQL: Readonly<Record<MainIndex, string>> = {
  none: "no index for it",
  shop: "(shop_id)",
  "date-shop": "(created_at, shop_id)",
  "shop-date": "(shop_id, created_at)",
  covering: "(shop_id, created_at) INCLUDE (amount, status)",
};

export function sqlFor(kind: ReadKind, c: PlanConfig, a: PlanArgs = {}): string {
  switch (kind) {
    case "list":
      return `SELECT created_at, amount, status FROM payments\nWHERE shop_id = $1 AND created_at >= $2\nORDER BY created_at DESC LIMIT ${LIST_SIZE}`;
    case "total":
      return "SELECT sum(amount) FROM payments\nWHERE shop_id = $1 AND created_at >= $2";
    case "find":
      return "SELECT * FROM customers\nWHERE lower(email) = lower($1)";
    case "page":
      return c.paging === "offset"
        ? `SELECT * FROM payments WHERE shop_id = $1\nORDER BY created_at DESC, id DESC\nLIMIT ${PAGE_ROWS} OFFSET ${((a.page ?? 1) - 1) * PAGE_ROWS}`
        : `SELECT * FROM payments WHERE shop_id = $1\n  AND (created_at, id) < ($last_date, $last_id)\nORDER BY created_at DESC, id DESC LIMIT ${PAGE_ROWS}`;
    case "settle":
      return "SELECT … FROM payments p JOIN customers c ON c.id = p.customer_id\nWHERE p.status = 'NEW' AND p.created_at >= today";
  }
}

/** 10,000,000 → "10 M", 200,000 → "200,000". */
export const big = (x: number): string => (x >= 1_000_000 ? `${Number((x / 1_000_000).toFixed(1))} M` : Math.round(x).toLocaleString("en-US"));
export const fmtMs = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : ms >= 10 || ms === 0 ? `${Math.round(ms)} ms` : ms >= 1 ? `${ms.toFixed(1)} ms` : `${ms.toFixed(2)} ms`);
