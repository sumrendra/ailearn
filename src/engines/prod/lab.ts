/** The On-Call Lab: how its problems are run and explained is in ../setups/lab.ts. */
import { setupLab } from "../setups/lab.ts";
import { PROBLEMS } from "./problems.ts";

export const prodLab = setupLab(PROBLEMS);
export const CHALLENGES = prodLab.challenges;
