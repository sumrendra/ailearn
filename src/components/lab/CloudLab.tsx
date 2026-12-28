"use client";

import type { CloudProblem } from "@/engines/cloud/kit";
import { cloudLab } from "@/engines/cloud/lab";
import { SetupLab } from "./SetupLab";

const note = (p: CloudProblem) => ({ title: p.id === "scan" ? "On AWS" : "On Google Cloud", text: p.google });

export function CloudLab() {
  return <SetupLab topic="cloud" title="Cloud Lab" lab={cloudLab} note={note} lookAt="Look at the numbers on top: a good answer names the limit and the price." />;
}
