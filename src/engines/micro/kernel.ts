/**
 * A tiny discrete-event kernel: a clock, an event heap, processes written as generators, one-shot signals and
 * worker pools. A process yields either a number (sleep that many ms) or a Signal (wait until it resolves).
 */
export class Signal<T> {
  done = false;
  value: T | undefined;
  private waiters: Array<(v: T) => void> = [];

  /** First resolve wins; later ones are ignored (that's how a timeout races a reply). */
  resolve(v: T): void {
    if (this.done) return;
    this.done = true;
    this.value = v;
    for (const w of this.waiters) w(v);
    this.waiters = [];
  }
  then(fn: (v: T) => void): void {
    if (this.done) fn(this.value as T);
    else this.waiters.push(fn);
  }
}

export type Proc<T> = Generator<number | Signal<unknown>, T, unknown>;

export function* wait<T>(s: Signal<T>): Proc<T> {
  return (yield s as Signal<unknown>) as T;
}

interface Ev {
  t: number;
  seq: number;
  fn: () => void;
}

export class Kernel {
  now = 0;
  private heap: Ev[] = [];
  private seq = 0;

  at(t: number, fn: () => void): void {
    const ev: Ev = { t: Math.max(t, this.now), seq: this.seq++, fn };
    const h = this.heap;
    h.push(ev);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(h[i], h[p])) break;
      [h[i], h[p]] = [h[p], h[i]];
      i = p;
    }
  }

  spawn<T>(gen: Proc<T>, onDone?: (v: T) => void): void {
    const step = (v: unknown): void => {
      const r = gen.next(v);
      if (r.done) onDone?.(r.value);
      else if (typeof r.value === "number") this.at(this.now + r.value, () => step(undefined));
      else r.value.then(step);
    };
    step(undefined);
  }

  run(until: number): void {
    while (this.heap.length && this.heap[0].t <= until) {
      const ev = this.pop();
      this.now = ev.t;
      ev.fn();
    }
    this.now = until;
  }

  private pop(): Ev {
    const h = this.heap;
    const top = h[0];
    const last = h.pop() as Ev;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && before(h[l], h[m])) m = l;
        if (r < h.length && before(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top;
  }
}

function before(a: Ev, b: Ev): boolean {
  return a.t < b.t || (a.t === b.t && a.seq < b.seq);
}

/** A fixed number of workers with a bounded first-come-first-served queue. */
export class Pool {
  busy = 0;
  private queue: Array<Signal<boolean>> = [];
  readonly size: number;
  readonly maxQueue: number;

  constructor(size: number, maxQueue: number) {
    this.size = size;
    this.maxQueue = maxQueue;
  }
  get waiting(): number {
    return this.queue.length;
  }
  /** Resolves true once a worker is free, or false at once when the queue is full. */
  acquire(): Signal<boolean> {
    const s = new Signal<boolean>();
    if (this.busy < this.size) {
      this.busy++;
      s.resolve(true);
    } else if (this.queue.length >= this.maxQueue) s.resolve(false);
    else this.queue.push(s);
    return s;
  }
  release(): void {
    const next = this.queue.shift();
    if (next) next.resolve(true);
    else this.busy--;
  }
}
