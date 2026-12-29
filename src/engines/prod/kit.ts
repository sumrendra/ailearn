/** What the On-Call Lab adds to a set-up (../setups/kit.ts): how it’s done with Spring, Prometheus or Kubernetes. */
import type { SetupProblem } from "../setups/kit.ts";

export * from "../setups/kit.ts";
export interface ProdProblem extends SetupProblem {
  tool: string;
}

/** The promise of the whole course: 99.9% in 30 days. That leaves so many minutes of a full outage. */
export const BUDGET_MIN = 30 * 24 * 60 * 0.001;
/** How much of the month’s budget a failure takes: its share of failed requests, and how long it lasts. */
export const budgetUsed = (share: number, minutes: number): number => (share * minutes) / BUDGET_MIN;

export const pct1 = (x: number): string => `${x * 100 < 10 ? Math.round(x * 1000) / 10 : Math.round(x * 100)}%`;
export const mins = (m: number): string => (m < 1 ? "under a minute" : m < 1.5 ? "1 minute" : m < 120 ? `${Math.round(m)} minutes` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`);
/** Minutes after a time of day, as “20:04”. */
export const clockAt = (start: string, minutes: number): string => {
  const [h, m] = start.split(":").map(Number);
  const t = (h * 60 + m + Math.round(minutes)) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
