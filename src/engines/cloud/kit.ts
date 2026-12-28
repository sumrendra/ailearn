/** What the Cloud Lab adds to a set-up (../setups/kit.ts): the other cloud, and the prices. */
import type { SetupProblem } from "../setups/kit.ts";

export * from "../setups/kit.ts";
export interface CloudProblem extends SetupProblem {
  /** The same thing on Google Cloud. */
  google: string;
}

/** Prices as printed on the AWS and Google Cloud price pages in December 2026, US regions. */
export const PRICE = {
  lambdaGbS: 0.0000166667,
  lambdaPerMillion: 0.2,
  /** Kept warm, whether used or not. */
  warmGbS: 0.0000041667,
  /** Running, on an environment that is kept warm. */
  warmRunGbS: 0.0000097222,
  fargateVcpuS: 0.000011244,
  fargateGbS: 0.000001235,
  natHour: 0.045,
  natGb: 0.045,
  outGb: 0.09,
  bigQueryTib: 6.25,
} as const;
export const HOURS = 730;
export const MONTH_S = HOURS * 3600;
