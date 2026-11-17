import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const handoff = "docs/pre-development";
const read = (file) => readFile(path.join(root, file), "utf8");
const manifest = JSON.parse(await read(`${handoff}/test-traceability.json`));
const copy = JSON.parse(await read(`${handoff}/bilingual-content.json`));
const storiesSource = await read(
  "docs/planning-documentation/03_User_Stories_Acceptance.md",
);
const uatSource = await read("docs/planning-documentation/07_Test_Plan_UAT.md");
const srs = await read("docs/planning-documentation/02_SRS_Business_Rules.md");
const decisions = await read(`${handoff}/decision-register.md`);

const sourceStories = new Map(
  [...storiesSource.matchAll(/\*\*(US-\d+) \((P[01])[^)]*\)/g)].map(
    ([, id, priority]) => [id, priority],
  ),
);
const sourceUat = new Set(
  [...uatSource.matchAll(/^\| (UAT-\d+) \|/gm)].map(([, id]) => id),
);
const sourceRequirements = new Set(srs.match(/\bFR-[A-Z0-9]+-\d+\b/g));
const sourceDecisions = new Set(decisions.match(/\bD-\d+\b/g));
assert(sourceStories.size > 0, "Could not read story IDs from the baseline");
assert(sourceUat.size > 0, "Could not read UAT IDs from the baseline");

async function existingProjectFile(file) {
  assert.equal(typeof file, "string");
  const resolved = path.resolve(root, file);
  const relative = path.relative(root, resolved);
  assert(
    !relative.startsWith("..") && !path.isAbsolute(relative),
    `File must remain inside the project: ${file}`,
  );
  assert((await stat(resolved)).isFile(), `Missing file: ${file}`);
}

const mappedStories = new Set();
const mappedUat = new Set();
const checkIds = new Set();
const allowedLevels = new Set(["unit", "integration", "api", "e2e", "manual"]);
for (const story of manifest.stories) {
  assert(!mappedStories.has(story.id), `Duplicate story: ${story.id}`);
  mappedStories.add(story.id);
  assert.equal(
    sourceStories.get(story.id),
    story.priority,
    `Unknown story or wrong priority: ${story.id}`,
  );
  assert(!checkIds.has(story.check_id), `Duplicate check: ${story.check_id}`);
  checkIds.add(story.check_id);
  assert(story.assertions.length > 0, `No assertions for ${story.id}`);
  assert(
    story.assertions.every((item) => typeof item === "string" && item.trim()),
  );
  assert(
    story.levels.length > 0 && story.levels.every((l) => allowedLevels.has(l)),
  );
  assert(story.requirements.length > 0, `No requirements for ${story.id}`);
  for (const id of story.requirements) {
    assert(sourceRequirements.has(id), `Unknown requirement ${id}`);
  }
  for (const id of story.decisions) {
    assert(sourceDecisions.has(id), `Unknown decision ${id}`);
  }
  for (const id of story.uat) {
    assert(sourceUat.has(id), `Unknown UAT reference ${id}`);
    mappedUat.add(id);
  }
  assert(["planned", "implemented"].includes(story.status));
  if (story.status === "planned") {
    assert(story.planned_files.length > 0, `No future suite for ${story.id}`);
    assert.equal(
      story.implemented_files.length,
      0,
      `${story.id}: ambiguous status`,
    );
  } else {
    assert(
      story.implemented_files.length > 0,
      `No actual suite for ${story.id}`,
    );
    for (const file of story.implemented_files) await existingProjectFile(file);
  }
}
assert.deepEqual([...mappedStories].sort(), [...sourceStories.keys()].sort());
assert.deepEqual([...mappedUat].sort(), [...sourceUat].sort());
for (const check of manifest.infrastructure_checks) {
  assert.equal(check.status, "implemented");
  for (const file of check.implemented_files) await existingProjectFile(file);
}

const keys = Object.keys(copy.en).sort();
assert(keys.length > 0, "The copy deck is empty");
assert.deepEqual(Object.keys(copy.vi).sort(), keys, "VI/EN key mismatch");
const parameters = (value) =>
  [...value.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();
for (const key of keys) {
  assert.equal(typeof copy.en[key], "string", key);
  assert.equal(typeof copy.vi[key], "string", key);
  assert(
    copy.en[key].trim() && copy.vi[key].trim(),
    `Empty translation: ${key}`,
  );
  assert.deepEqual(
    parameters(copy.en[key]),
    parameters(copy.vi[key]),
    `Placeholder mismatch: ${key}`,
  );
}

const documents = [
  "README.md",
  "docs/project-setup.md",
  "docs/planning-documentation/00_README.md",
  "docs/planning-documentation/08_Roadmap_Decisions.md",
  ...(await readdir(path.join(root, handoff)))
    .filter((entry) => entry.endsWith(".md"))
    .map((entry) => path.join(handoff, entry)),
];
for (const file of documents) {
  const content = await read(file);
  for (const [, target] of content.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const local = decodeURIComponent(target.split("#")[0]);
    await existingProjectFile(path.join(path.dirname(file), local));
  }
}

const p0 = manifest.stories.filter((story) => story.priority === "P0");
const implemented = p0.filter((story) => story.status === "implemented").length;
console.log(
  `Handoff valid: ${p0.length} P0 stories mapped, ${sourceUat.size} UAT references covered, ${keys.length} matching VI/EN copy keys.`,
);
console.log(
  `Business suites marked implemented: ${implemented}/${p0.length}. Documentation validation does not run acceptance tests.`,
);
