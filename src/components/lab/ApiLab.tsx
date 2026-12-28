"use client";

import type { ApiProblem } from "@/engines/api/kit";
import { apiLab } from "@/engines/api/lab";
import { SetupLab } from "./SetupLab";

const note = (p: ApiProblem) => ({ title: "In Spring", text: p.spring });

export function ApiLab() {
  return <SetupLab topic="api-design" title="API Lab" lab={apiLab} note={note} lookAt="Look at the numbers on top: a good answer names the price of each choice as well." />;
}
