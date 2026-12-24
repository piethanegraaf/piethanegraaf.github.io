#!/usr/bin/env node
// Writes the copies of the rule catalog that the settings page and the docs use (settings page of 23 Dec 2026):
//   harness/core/ruleset.mjs      -> site-src/settings/ruleset.js          (byte copy: the page imports it)
//   schema() of the catalog       -> harness/schema/config.schema.json and site-src/settings/config.schema.json
// Run it after a change to the catalog: node harness/settings-copy.mjs   (--check: only report drift, exit 1)
// test/settings-config.test.mjs fails while a copy is out of date.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { schema } from "./core/ruleset.mjs";

const HARNESS = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.dirname(HARNESS);
const check = process.argv.includes("--check");

// Line endings do not count: git on Windows (core.autocrlf) checks text files out with CRLF.
export const sameText = (a, b) => typeof a === "string" && typeof b === "string" && a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");

export function copies() {
  const json = JSON.stringify(schema(), null, 2) + "\n";
  return [
    [path.join(REPO, "site-src", "settings", "ruleset.js"), fs.readFileSync(path.join(HARNESS, "core", "ruleset.mjs"), "utf8")],
    [path.join(HARNESS, "schema", "config.schema.json"), json],
    [path.join(REPO, "site-src", "settings", "config.schema.json"), json],
  ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let stale = 0;
  for (const [file, content] of copies()) {
    let cur = null;
    try { cur = fs.readFileSync(file, "utf8"); } catch { /* missing */ }
    if (sameText(cur, content)) continue;
    stale++;
    if (check) { console.error(`out of date: ${path.relative(REPO, file)}`); continue; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    console.log(`written: ${path.relative(REPO, file)}`);
  }
  if (check && stale) process.exit(1);
  if (!stale) console.log("up to date");
}
