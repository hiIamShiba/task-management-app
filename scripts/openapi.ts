import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";
import { generateOpenApi } from "../src/contracts/openapi.ts";

const target = new URL("../docs/openapi.json", import.meta.url);
const output = await format(JSON.stringify(generateOpenApi()), {
  ...(await resolveConfig(fileURLToPath(target))),
  filepath: fileURLToPath(target),
});
if (process.argv.includes("--check")) {
  if ((await readFile(target, "utf8")) !== output)
    throw new Error("OpenAPI is stale; run npm run api:generate");
  console.log("OpenAPI matches runtime schemas.");
} else {
  await writeFile(target, output);
  console.log("Generated docs/openapi.json.");
}
