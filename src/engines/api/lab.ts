/** The API Lab: how its problems are run and explained is in ../setups/lab.ts. */
import { setupLab } from "../setups/lab.ts";
import { PROBLEMS } from "./problems.ts";

export const apiLab = setupLab(PROBLEMS);
export const CHALLENGES = apiLab.challenges;
