"use client";

import type { ReactNode } from "react";
import type { ProdProblem } from "@/engines/prod/kit";
import { prodLab } from "@/engines/prod/lab";
import { SetupLab } from "./SetupLab";

const note = (p: ProdProblem) => ({ title: "In real tools", text: p.tool });

export function OnCallLab({ tools }: { tools?: ReactNode }) {
  return <SetupLab topic="production" title="On-Call Lab" lab={prodLab} note={note} tools={tools} lookAt="Look at the numbers on top: they’re what customers feel, or what you’d be woken for." />;
}
