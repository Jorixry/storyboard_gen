import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

it("keeps the agent reading list and local documentation links reachable after archival", () => {
  const missing: string[] = [];
  const instructions = readFileSync("AGENTS.md", "utf8");
  const required = [...instructions.matchAll(/^\d+\. `(docs\/[^`\n]+\.md)`/gm)];
  expect(required.length, "Expected the numbered reading list in AGENTS.md").toBeGreaterThan(0);
  for (const [, file] of required) {
    if (!existsSync(file)) missing.push(`AGENTS.md -> ${file}`);
  }

  const docs = readdirSync("docs", { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".md"))
    .map((file) => path.join("docs", file));
  for (const file of ["README.md", "AGENTS.md", ...docs]) {
    const prose = readFileSync(file, "utf8").replace(/^```[^]*?^```/gm, "");
    for (const [, link] of prose.matchAll(/\]\(([^\s)]+)\)/g)) {
      if (/^(?:[a-z]+:|\/\/|#)/i.test(link)) continue;
      const target = decodeURIComponent(link.split(/[?#]/)[0]);
      if (!existsSync(path.resolve(path.dirname(file), target))) missing.push(`${file} -> ${link}`);
    }
  }
  expect(missing, "Update inbound links when moving a document or its evidence").toEqual([]);
});
