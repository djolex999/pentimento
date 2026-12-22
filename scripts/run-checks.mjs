// Runs every *.check.mjs in this folder and fails if any of them fails.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const failed = readdirSync(dir)
  .filter((name) => name.endsWith(".check.mjs"))
  .sort()
  .filter((name) => {
    const { status } = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", `${dir}${name}`],
      { stdio: "inherit" },
    );
    return status !== 0;
  });

if (failed.length > 0) {
  console.error(`Failed: ${failed.join(", ")}`);
  process.exit(1);
}
