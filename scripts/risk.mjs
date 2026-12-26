// How closely the owner should look at a change before merging it, from the files it touches.
//   node scripts/risk.mjs HEAD^1        compares the checked-out merge with main
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export const TIERS = {
  low: { title: "low, merge when green", then: "Words for the team only. Merge once the checks are green." },
  look: { title: "medium, open the preview first", then: "Customers will see this. Open the preview on your phone, then merge." },
  money: { title: "high, read before merging", then: "This can move money, open access or change how releases work. Read \"What could go wrong\" and the security review in the pull request before you merge." },
};
const ORDER = ["low", "look", "money"];

// The first match wins. A file nobody thought of counts as "look".
const RULES = [
  ["money", /^netlify\//, "payments, orders or the database"],
  ["money", /^services\//, "the meter service"],
  ["money", /^(netlify\.toml|package(-lock)?\.json)$/, "how the site is built"],
  ["money", /^(\.github|scripts)\//, "the release checks themselves"],
  ["money", /(^|\/)(\.claude\/|\.mcp\.json$|(CLAUDE|AGENTS|REVIEW)\.md$)/, "the agents' rules"],
  ["money", /^site\/settings\.json$/, "what the site says is on sale"],
  ["money", /^site\/build\.mjs$/, "how the site is built"],
  // Everything of the apps except their screens and tests: project files, signing, permissions, build scripts.
  ["money", /^ena-point-app\/(ios|android)\/(?!web\/|test\/|.*\.(md|png|jpe?g|svg)$)/, "how the apps are built and signed"],
  ["look", /^test\/|\/test\//, "tests"],
  ["low", /\.md$/, "documents"],
  ["low", /^ena-point-app\/(proof|growth|taste)\//, "proof and drafts"],
  ["look", /^(public|site)\//, "website pages"],
  ["look", /^ena-point-app\/(ios|android)\//, "the apps"],
];

export function risk(files) {
  let tier = "low";
  const reasons = new Map();
  for (const file of files) {
    const [t, , why] = RULES.find(([, pattern]) => pattern.test(file)) ?? ["look", null, "other files"];
    if (ORDER.indexOf(t) > ORDER.indexOf(tier)) tier = t;
    reasons.set(why, [...(reasons.get(why) ?? []), file]);
  }
  return { tier, reasons };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  // Without renames, a file moved away still counts as a change to the place it left.
  const files = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", process.argv[2] ?? "origin/main"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const { tier, reasons } = risk(files);
  const text = [`## Risk: ${TIERS[tier].title}`, "", TIERS[tier].then, "", ...[...reasons].map(([why, list]) => `- ${why}: ${list.length} file${list.length === 1 ? "" : "s"}`), ""].join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `title=${TIERS[tier].title}\n`);
}
