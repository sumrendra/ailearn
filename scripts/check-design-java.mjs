/**
 * Compiles every version of every Java design in the Design Lab, with and without the wish, so that the code on
 * screen is code that works. Needs a JDK (17 or later). Usage: node scripts/check-design-java.mjs <empty folder>
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CAR_PARK } from "../src/engines/design/car-park.ts";
import { PROBLEMS } from "../src/engines/design/problems.ts";

const out = process.argv[2];
if (!out) throw new Error("say where to put the Java files");
const all = [];
const every = (p) => p.settings.reduce((cs, s) => cs.flatMap((c) => s.options.map(([v]) => ({ ...c, [s.key]: v }))), [{}]);
const IMPORTS = "import java.time.*;\nimport java.time.temporal.ChronoUnit;\nimport java.util.*;\nimport java.util.concurrent.*;\nimport java.util.concurrent.atomic.*;\n";
let n = 0;
for (const p of PROBLEMS) {
  if (p.id === "plan") continue;
  const seen = new Set();
  for (const c of every(p))
    for (const wish of [false, true]) {
      const body = [...p.files(c, wish).map((f) => f.code), p.hidden ?? ""].join("\n\n");
      if (seen.has(body)) continue;
      seen.add(body);
      const pkg = `v${++n}`;
      mkdirSync(join(out, pkg), { recursive: true });
      const file = join(out, pkg, "Design.java");
      writeFileSync(file, `// ${p.id} ${JSON.stringify(c)}${wish ? " with the wish" : ""}\npackage ${pkg};\n${IMPORTS}\n${body}\n`);
      all.push(file);
    }
}
mkdirSync(join(out, "park"), { recursive: true });
all.push(join(out, "park", "CarPark.java"));
writeFileSync(all.at(-1), `package park;\n${IMPORTS}\n${CAR_PARK}\n`);
execFileSync("javac", ["--release", "17", "-encoding", "UTF-8", "-d", join(out, "classes"), ...all], { stdio: "inherit" });
console.log(`${n} versions compile`);
const said = execFileSync("java", ["-cp", join(out, "classes"), "park.Main"], { encoding: "utf8" });
if (!/spot=1[^]*Optional\.empty[^]*2000[^]*spot=1/.test(said)) throw new Error(`the car park says:\n${said}`);
console.log("the whole car park runs");
