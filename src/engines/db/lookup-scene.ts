/**
 * Explain diagram for one query (`viewBox="0 0 720 420"`): the index as a tree, the table as a field of pages, and the
 * plan the planner chose. What lights up is what the query reads. All numbers come from ./plan.ts.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, safeTheme, truncate } from "../sequence.ts";
import { INDEX_SQL, PAYMENTS, SHOP_ROWS, big, fmtMs, planFor, sqlFor, type MainIndex, type Plan, type PlanConfig, type ReadKind, type ShopSize } from "./plan.ts";

export interface LookupState extends PlanConfig {
  query: ReadKind;
  shop: ShopSize;
  page: number;
}
export interface LookupMetrics {
  name: string;
  ms: number;
  pages: number;
  looked: number;
  returned: number;
  /** The worst gap between expected and real rows in the plan. */
  estimate: { est: number; rows: number };
}

const START: LookupState = { query: "list", shop: "medium", page: 1, main: "none", email: "plain", stats: "fresh", paging: "keyset" };
const COLS = 40;
const ROWS = 5;
const CELLS = COLS * ROWS;
const LEAVES = 36;
const HOLD_S = 5;

export class LookupScene implements Engine<LookupState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private st: LookupState = START;
  private plan: Plan = planFor("list", START, START);
  private clock = 0;
  private runS = 3;
  /** Table squares in the order they are read. */
  private cells: number[] = [];

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(st: Partial<LookupState>): void {
    this.st = { ...START, ...st };
    this.plan = planFor(this.st.query, this.st, this.st);
    this.clock = 0;
    // a slow query takes visibly longer, but nobody has to wait 1,000 times longer
    this.runS = clamp(1.2 + Math.log10(1 + this.plan.ms * 10) * 1.3, 1.2, 7);
    this.cells = this.tableCells();
  }

  private onCustomers(): boolean {
    return this.st.query === "find" || this.st.query === "settle";
  }
  private tablePages(): number {
    return this.onCustomers() ? 20_000 : 200_000;
  }
  private scan(): boolean {
    return this.plan.name === "full scan" || this.plan.name === "hash join";
  }

  private tableCells(): number[] {
    const all = Array.from({ length: CELLS }, (_, i) => i);
    if (this.scan()) return all;
    const node = this.plan.nodes[this.plan.nodes.length - 1];
    const fetched = this.plan.name === "index only" ? 0 : this.st.query === "settle" ? node.loops : this.st.query === "find" ? 1 : node.rows + (node.removed ?? 0);
    // rows of one shop are spread over the table: each on a page of its own
    const hash = (i: number): number => Math.imul(i + 7, 2654435761) >>> 0;
    return all.sort((a, b) => hash(a) - hash(b)).slice(0, Math.min(CELLS, Math.round(fetched)));
  }

  /** Which leaves of the index are read: [from, to) as a share of all leaves. */
  private leafRange(): [number, number] | null {
    const { query, main, shop } = this.st;
    if (this.plan.name === "full scan") return null;
    if (query === "find") return [0.62, 0.62 + 1 / LEAVES];
    if (query === "settle") return [1 - 1 / LEAVES, 1];
    if (main === "date-shop") {
      const share = clamp(this.plan.looked / PAYMENTS, 1 / LEAVES, 1);
      return [1 - share, 1];
    }
    const from = 14 / LEAVES;
    return [from, from + Math.max(1 / LEAVES, SHOP_ROWS[shop] / PAYMENTS)];
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt) % (this.runS + HOLD_S);
  }
  private progress(): number {
    return this.reduced ? 1 : clamp(this.clock / this.runS, 0, 1);
  }

  private indexName(): string {
    const { query, main } = this.st;
    if (query === "find") return this.st.email === "lower" ? "customers_lower_email_idx (lower(email))" : "customers_email_idx (email)";
    if (query === "settle") return "payments_new_idx (created_at) WHERE status = 'NEW'";
    if (main === "none") return "";
    return `index on payments ${INDEX_SQL[main as MainIndex]}`;
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const p = this.progress();
    return this.sql(c) + this.counter(c, p) + this.tree(c, p) + this.table(c, p) + this.explain(c, p);
  }

  private sql(c: Theme): string {
    const lines = sqlFor(this.st.query, this.st, this.st).split("\n").slice(0, 3);
    return lines.map((l, i) => `<text x="20" y="${22 + i * 14}" font-size="10.5" ${MONO} fill="${c.ink}">${esc(truncate(l, 74))}</text>`).join("");
  }

  private counter(c: Theme, p: number): string {
    const slow = this.plan.nodes.some((x) => x.bad);
    const col = slow ? c.bad : c.ok;
    const ms = p >= 1 ? this.plan.ms : this.plan.ms * p;
    return (
      `<rect x="530" y="10" width="170" height="48" rx="8" fill="${c.surface}" stroke="${p >= 1 ? col : c.line}" stroke-width="1.3"/>` +
      `<text x="542" y="31" font-size="16" font-weight="700" fill="${p >= 1 ? col : c.ink}">${esc(p >= 1 ? fmtMs(ms) : this.plan.ms >= 10 ? fmtMs(ms) : "…")}</text>` +
      `<text x="542" y="48" font-size="9.5" ${MONO} fill="${c.muted}">${esc(big(Math.max(1, this.plan.pages * p)))} pages read</text>`
    );
  }

  private tree(c: Theme, p: number): string {
    const name = this.indexName();
    const range = this.leafRange();
    const x0 = 20;
    const w = 680 / LEAVES;
    if (!name)
      return `<rect x="20" y="78" width="680" height="78" rx="8" fill="none" stroke="${c.line}" stroke-width="1.3" stroke-dasharray="5 4"/><text x="360" y="121" text-anchor="middle" font-size="12" fill="${c.muted}">No index fits this query</text>`;
    let out = `<text x="20" y="80" font-size="10" font-weight="600" fill="${range ? c.ink : c.muted}">${esc(truncate(name, 72))}${range ? "" : ": not used"}</text>`;
    // down the tree first, then along the leaves
    const down = range ? clamp(p / 0.25, 0, 1) : 0;
    const along = range ? clamp((p - 0.2) / 0.8, 0, 1) : 0;
    const target = range ? (range[0] + range[1]) / 2 : 0.5;
    const branch = Math.min(5, Math.floor(target * 6));
    const box = (x: number, y: number, bw: number, on: boolean): string => `<rect x="${r(x)}" y="${y}" width="${r(bw)}" height="11" rx="2.5" fill="${on ? c.accent : c.lane}" stroke="${on ? c.accent : c.line}" stroke-width="1"/>`;
    const bx = (i: number): number => 20 + (i + 0.5) * (680 / 6);
    for (let i = 0; i < 6; i++) out += `<line x1="360" y1="99" x2="${r(bx(i))}" y2="111" stroke="${range && i === branch && down > 0.4 ? c.accent : c.line}" stroke-width="${range && i === branch && down > 0.4 ? 2 : 1}"/>`;
    out += box(330, 88, 60, down > 0);
    for (let i = 0; i < 6; i++) out += box(bx(i) - 26, 111, 52, i === branch && down > 0.4);
    if (range && down > 0.8) out += `<line x1="${r(bx(branch))}" y1="122" x2="${r(clamp(x0 + target * 680, 24, 696))}" y2="136" stroke="${c.accent}" stroke-width="2"/>`;
    const from = range ? Math.floor(range[0] * LEAVES + 1e-6) : 0;
    const to = range ? Math.ceil(range[1] * LEAVES - 1e-6) : 0;
    const wide = to - from > 2;
    for (let i = 0; i < LEAVES; i++) {
      // from the newest entry backwards
      const k = to - 1 - i;
      const on = Boolean(range) && i >= from && i < to && k < along * (to - from);
      out += `<rect x="${r(x0 + i * w + 1)}" y="136" width="${r(w - 2)}" height="15" rx="2" fill="${on ? (wide ? c.warn : c.accent) : c.lane}" stroke="${on ? "none" : c.line}" stroke-width="0.8"/>`;
    }
    const sorted = this.st.query === "find" ? ["a…", "z…"] : this.st.query === "settle" || this.st.main === "date-shop" ? ["100 days ago", "today"] : ["shop 1", "shop 50,000"];
    out += `<text x="20" y="162" font-size="8.8" fill="${c.muted}">${sorted[0]}</text><text x="700" y="162" text-anchor="end" font-size="8.8" fill="${c.muted}">${sorted[1]}</text>`;
    if (range && p >= 1) out += `<text x="360" y="162" text-anchor="middle" font-size="9.2" font-weight="600" fill="${wide ? c.warn : c.accent}">${esc(`${big(this.st.query === "settle" ? 80_000 : this.plan.looked)} ${this.plan.looked === 1 ? "entry" : "entries"} read`)}</text>`;
    return out;
  }

  private table(c: Theme, p: number): string {
    const per = this.tablePages() / CELLS;
    const w = 680 / COLS;
    const start = this.scan() || !this.indexName() ? 0 : 0.35;
    const shown = Math.ceil(clamp((p - start) / (1 - start), 0, 1) * this.cells.length);
    const lit = new Set(this.cells.slice(0, shown));
    const head = this.scan() && shown < CELLS ? shown - 1 : -1;
    const bad = this.plan.nodes.some((x) => x.bad);
    // every square touched, but only some pages in each: paler than a full scan
    const thin = !this.scan() && this.cells.length >= CELLS;
    const fill = this.scan() ? (bad ? c.bad : c.accent) : thin ? c.warn : c.accent;
    const opacity = this.scan() ? 0.72 : thin ? 0.42 : 1;
    let out = `<text x="20" y="184" font-size="10" font-weight="600" fill="${c.ink}">table ${this.onCustomers() ? "customers" : "payments"}</text><text x="700" y="184" text-anchor="end" font-size="9.2" fill="${c.muted}">${p >= 1 && thin ? `about ${big(this.st.query === "settle" ? 80_000 / CELLS : this.plan.looked / CELLS)} lookups in every square · ` : ""}${this.onCustomers() ? "1 M rows" : "10 M rows"} · one square is ${big(per)} pages</text>`;
    for (let i = 0; i < CELLS; i++) {
      const on = lit.has(i);
      out += `<rect x="${r(20 + (i % COLS) * w + 1)}" y="${190 + Math.floor(i / COLS) * 18}" width="${r(w - 2)}" height="16" rx="2" fill="${i === head ? c.ink : on ? fill : c.lane}"${on && opacity < 1 && i !== head ? ` opacity="${opacity}"` : ""}/>`;
    }
    if (!this.cells.length) out += `<rect x="230" y="222" width="260" height="24" rx="12" fill="${c.surface}" stroke="${c.ok}"/><text x="360" y="238" text-anchor="middle" font-size="11" font-weight="600" fill="${c.ok}">The table isn’t read at all</text>`;
    return out;
  }

  private explain(c: Theme, p: number): string {
    const top = 300;
    const xs = [482, 556, 630, 700] as const;
    let out = `<line x1="20" y1="289" x2="700" y2="289" stroke="${c.line}"/><text x="20" y="${top + 2}" font-size="10" font-weight="600" fill="${c.ink}">EXPLAIN ANALYZE</text>`;
    ["expected", "got", "pages", "time"].forEach((h, i) => (out += `<text x="${xs[i]}" y="${top + 2}" text-anchor="end" font-size="9" fill="${c.muted}">${h}${i === 1 ? " rows" : ""}</text>`));
    if (p < 1) return out + `<text x="20" y="${top + 24}" font-size="10" ${MONO} fill="${c.muted}">running …</text>`;
    let y = top + 19;
    for (const node of this.plan.nodes) {
      const off = node.est * 100 < node.rows;
      const col = node.bad ? c.bad : c.ink;
      const x = 20 + node.depth * 16;
      out += `<text x="${x}" y="${y}" font-size="10" ${MONO} font-weight="${node.bad ? 700 : 400}" fill="${col}">${node.depth ? "→ " : ""}${esc(truncate(node.op, 58))}</text>`;
      const cells = [big(node.est * node.loops), big(node.rows * node.loops), big(node.pages), fmtMs(node.ms * node.loops)];
      cells.forEach((v, i) => (out += `<text x="${xs[i]}" y="${y}" text-anchor="end" font-size="10" ${MONO} font-weight="${off && i < 2 ? 700 : 400}" fill="${off && i < 2 ? c.bad : col}">${esc(v)}</text>`));
      const extra = [node.cond, node.loops > 1 ? `run ${big(node.loops)} times` : "", node.removed ? `threw away ${big(node.removed)} rows` : ""].filter(Boolean).join(" · ");
      if (extra) {
        y += 12;
        out += `<text x="${x + 14}" y="${y}" font-size="8.6" ${MONO} fill="${c.muted}">${esc(truncate(extra, 122))}</text>`;
      }
      y += 16;
    }
    return out;
  }

  metrics(): LookupMetrics {
    const worst = this.plan.nodes.filter((x) => x.loops === 1).reduce((a, b) => (b.rows / Math.max(1, b.est) > a.rows / Math.max(1, a.est) ? b : a));
    return { name: this.plan.name, ms: this.plan.ms, pages: this.plan.pages, looked: this.plan.looked, returned: this.plan.returned, estimate: { est: worst.est, rows: worst.rows } };
  }

  describe(): string {
    const { query, shop, page } = this.st;
    const what: Record<ReadKind, string> = {
      list: `The newest 20 payments of a ${shop} shop (${big(SHOP_ROWS[shop])} payments)`,
      total: `This month’s total of a ${shop} shop (${big(SHOP_ROWS[shop])} payments)`,
      find: "A login by e-mail address",
      page: `Page ${big(page)} of a big shop’s export`,
      settle: "Today’s new payments with their customers",
    };
    const p = this.plan;
    const how: Record<string, string> = {
      "full scan": "reads the whole table, page by page",
      "index, then sort": "finds the rows in the index, fetches each from the table and sorts them",
      "walks the index by date": "walks back through the dates and skips the payments of other shops",
      "index, in order": "goes to one spot in the index and reads on from there, already in order",
      "index only": "gets everything from the index",
      "index, then the table": "finds the rows in the index and fetches each from the table",
      index: "goes down the tree to one entry, then to one page of the table",
      "nested loop": "looks up each payment’s customer separately, 80,000 times",
      "hash join": "reads all customers once into a hash table, then matches the payments",
    };
    return `${what[query]}: the database ${how[p.name] ?? p.name}. ${big(p.pages)} pages, ${fmtMs(p.ms)}.`;
  }
}
