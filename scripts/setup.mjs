import { constants } from "node:fs";
import { copyFile } from "node:fs/promises";

try {
  await copyFile(
    new URL("../.env.example", import.meta.url),
    new URL("../.env", import.meta.url),
    constants.COPYFILE_EXCL,
  );
  console.log("Created .env with local development settings.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Existing .env preserved.");
}

console.log(
  "Start PostgreSQL with npm run db:up, then the web app with npm run dev.",
);
