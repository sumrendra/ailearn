import { playEveryChallenge } from "../cases/testkit.ts";
import { authCases } from "./cases.ts";

playEveryChallenge("login-security", authCases);
