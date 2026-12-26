import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { pi: unknown; files: unknown; comchatx: { skills: Record<string, unknown>; prompts: Record<string, unknown> } };
const scratches: string[] = [];
afterEach(() => { for (const scratch of scratches.splice(0)) rmSync(scratch, { recursive: true, force: true }); });

const walk = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]));

it("the pinned pi lists the package's skills and templates as its manifest names them, with nothing it could not read", async () => {
  const home = mkdtempSync(join(tmpdir(), "pi-package-"));
  scratches.push(home);
  const agentDir = join(home, "agent");
  const cwd = join(home, "project");
  for (const directory of [agentDir, cwd]) mkdirSync(directory);
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always", packages: [ROOT] }));
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir) });
  await loader.reload();
  const { skills, diagnostics } = loader.getSkills();
  expect(diagnostics).toEqual([]);
  expect(manifest.pi).toEqual({ skills: ["./skills"], prompts: ["./prompts"] });
  // The Plugins page names a package's skills from its `comchatx` field alone.
  expect(skills.map((skill) => skill.name).sort()).toEqual(Object.keys(manifest.comchatx.skills).sort());
  for (const skill of skills) expect(skill.description.trim(), skill.name).not.toBe("");
  // Its Try it cards are its templates, each named in the field for its Chinese, each with words pi reads from its front matter.
  const { prompts, diagnostics: unread } = loader.getPrompts();
  expect(unread).toEqual([]);
  expect(prompts.map((prompt) => prompt.name).sort()).toEqual(Object.keys(manifest.comchatx.prompts).sort());
  for (const prompt of prompts) expect(prompt.description.trim(), prompt.name).not.toBe("");
});

it("ships its skills, its templates, its READMEs and its license, and nothing else", () => {
  const answer = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8" })) as { files: { path: string }[] }[] | Record<string, { files: { path: string }[] }>;
  const packed = Array.isArray(answer) ? answer : Object.values(answer);
  const shipped = ["skills", "prompts"].flatMap((directory) => walk(join(ROOT, directory)).map((path) => relative(ROOT, path)));
  expect(packed[0]!.files.map((file) => file.path).sort()).toEqual(["LICENSE", "README.md", "README.zh-CN.md", "package.json", ...shipped].sort());
  expect(manifest.files).toEqual(["skills", "prompts", "README.zh-CN.md"]);
});

it("states the estimate in tokens per product beside the existing key terms", () => {
  expect(manifest.comchatx).toMatchObject({ source: { name: "keepa", each: { units: 12, of: { en: "product", zh: "商品" } }, ownKey: { en: expect.any(String), zh: expect.any(String) } } });
});

it("teaches every Keepa call through the raw door: no shipped file names `cx get`, `cx estimate` or a typed product path, and the manifest names no typed aspects", () => {
  const shipped = ["skills", "prompts"].flatMap((directory) => walk(join(ROOT, directory)));
  for (const file of shipped) expect(readFileSync(file, "utf8"), relative(ROOT, file)).not.toMatch(/cx (get|estimate)\b|amazon\/(us|jp|<market>)\/(ASIN|<asin>)\/product/);
  expect(readFileSync(join(ROOT, "skills/keepa/SKILL.md"), "utf8")).toContain("cx raw keepa --method GET --path /product --query domain=1 --query asin=ASIN");
  expect((manifest.comchatx as { source?: Record<string, unknown> }).source).not.toHaveProperty("aspects");
});

it("says the 50-token reserve is the platform key's alone, that the seller's own key is metered by Keepa with nothing reserved here, and what `percentageWon` is", () => {
  const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
  const shipped = ["skills", "prompts"].flatMap((directory) => walk(join(ROOT, directory)));
  for (const file of shipped) expect(readFileSync(file, "utf8"), relative(ROOT, file)).not.toMatch(/Every (raw request|call) reserves/);
  for (const path of ["skills/keepa/SKILL.md", "skills/keepa/references/raw-routes.md"]) {
    expect(read(path), path).toMatch(/On the platform's key,? a (call|raw request) reserves 50 tokens/);
    expect(read(path), path).toMatch(/seller's (own )?(key|plan)[^.]*ComChatX reserves and settles nothing/);
    expect(read(path), path).toContain("A failed reply may carry no usable `tokensConsumed`.");
  }
  const product = read("skills/keepa/references/product-file.md");
  expect(product).toContain("https://github.com/keepacom/api_backend/blob/683bfa839b84d172a156085bda0b29ce8c3eee45/src/main/java/com/keepa/api/backend/structs/Stats.java");
  expect(product).toContain("\"an approximation of the percentage the seller won the buy box\": history over that interval, not who wins now.");
});
