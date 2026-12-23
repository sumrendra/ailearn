/**
 * Player for short scripted stories (`viewBox="0 0 720 420"`): a sequence diagram that shows one exact order of events,
 * then how it ended. Spring Boot, Databases and Kafka use it.
 */
import type { Engine, EngineOptions, Theme } from "./types.ts";
import { MONO, clamp, esc, r, renderLanes, renderMessages, safeTheme, truncate, wrapText, type SeqStep } from "./sequence.ts";

export interface Story<L extends string> {
  title: string;
  lanes: L[];
  steps: SeqStep[];
  /** `db`: what is stored in the end, under the heading `place` ("database" when left out). */
  end: { ok: boolean; label: string; db: string; place?: string; text: string };
}

export interface StoryState<I extends string> {
  story: I;
  stepS: number;
  holdS: number;
}

export interface StoryMetrics {
  stepIndex: number;
  totalSteps: number;
  ok: boolean;
  label: string;
  db: string;
}

export class StoryPlayer<I extends string, L extends string> implements Engine<StoryState<I>> {
  private readonly stories: Readonly<Record<I, Story<L>>>;
  private readonly labels: Readonly<Record<L, string>>;
  private readonly first: I;
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private clock = 0;
  private stepS = 1.1;
  private holdS = 4;
  private story: Story<L>;

  constructor(stories: Readonly<Record<I, Story<L>>>, labels: Readonly<Record<L, string>>, first: I, options?: EngineOptions) {
    this.stories = stories;
    this.labels = labels;
    this.first = first;
    this.story = stories[first];
    this.reduced = Boolean(options?.reducedMotion);
  }

  setState(st: Partial<StoryState<I>>): void {
    this.story = this.stories[st.story ?? this.first] ?? this.stories[this.first];
    this.stepS = st.stepS && st.stepS > 0 ? st.stepS : 1.1;
    this.holdS = st.holdS ?? 4;
    this.clock = 0;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt) % (this.story.steps.length * this.stepS + this.holdS);
  }

  private reveal(): { count: number; newest: number | null; progress: number; done: boolean } {
    const n = this.story.steps.length;
    const done = this.reduced || this.clock >= n * this.stepS - 1e-9;
    if (done) return { count: n, newest: null, progress: 1, done };
    const i = Math.min(n - 1, Math.floor(this.clock / this.stepS + 1e-9));
    return { count: i + 1, newest: i, progress: clamp(this.clock / this.stepS - i, 0, 1), done };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const v = this.reveal();
    const lanes = renderLanes(this.story.lanes, this.labels, c);
    const msgs = renderMessages({ steps: this.story.steps, revealedCount: v.count, newestIndex: v.newest, stepProgress: v.progress }, lanes.laneX, c);
    return `<text x="20" y="11.2" font-size="9" ${MONO} fill="${c.muted}">${esc(truncate(this.story.title, 110))}</text>` + lanes.markup + msgs.markup + this.card(c, v.done);
  }

  private card(c: Theme, done: boolean): string {
    const e = this.story.end;
    let out = `<rect x="20" y="368" width="680" height="46" rx="8" fill="${c.surface}" stroke="${done && !e.ok ? c.bad : c.line}" stroke-width="1.2"/>`;
    if (!done) return out + `<text x="360" y="395" text-anchor="middle" font-size="12" ${MONO} fill="${c.muted}">…</text>`;
    const w = Math.round(e.label.length * 5.4 + 20);
    out += `<rect x="30" y="374" width="${w}" height="18" rx="9" fill="${e.ok ? c.ok : c.bad}"/><text x="${r(30 + w / 2)}" y="386.3" text-anchor="middle" font-size="9.5" font-weight="600" fill="${c.surface}">${esc(e.label)}</text>`;
    out += `<text x="30" y="406" font-size="9" ${MONO} fill="${c.muted}">${esc(e.place ?? "database")}: ${esc(e.db)}</text>`;
    const lines = wrapText(e.text, 72, 2);
    lines.forEach((l, i) => (out += `<text x="300" y="${lines.length === 1 ? 395 : 388 + i * 14}" font-size="9.8" fill="${e.ok ? c.ink : c.bad}">${esc(l)}</text>`));
    return out;
  }

  metrics(): StoryMetrics {
    const v = this.reveal();
    return { stepIndex: v.count - (v.done ? 0 : 1), totalSteps: this.story.steps.length, ok: this.story.end.ok, label: this.story.end.label, db: this.story.end.db };
  }

  describe(): string {
    return `${this.story.title}. ${this.story.end.text} In the end: ${this.story.end.db}.`;
  }
}
