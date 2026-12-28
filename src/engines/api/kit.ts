/** What the API Lab adds to a set-up (../setups/kit.ts): how it’s done in Spring. */
import type { SetupProblem } from "../setups/kit.ts";

export * from "../setups/kit.ts";
export interface ApiProblem extends SetupProblem {
  spring: string;
}
