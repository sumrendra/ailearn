import { playEveryChallenge } from "../cases/testkit.ts";
import { llmCases } from "./cases.ts";

playEveryChallenge("llm-production", llmCases);
