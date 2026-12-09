import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createZip } from "../lib/zip.ts";

const encoder = new TextEncoder();
const files = [
  { name: "01-first.txt", data: encoder.encode("hello zip\n") },
  {
    name: "02-ünïcode-→.txt",
    data: new Uint8Array([0, 1, 2, 3, 250, 251, 252, 253, 254, 255]),
  },
  { name: "03-third.txt", data: encoder.encode("last file") },
];

assert.throws(() => createZip([]), /no files/);
assert.throws(
  () => createZip([files[0], files[0]]),
  /duplicate/i,
);

const zip = createZip(files, new Date(2026, 11, 9, 12, 34, 56));
const directory = mkdtempSync(join(tmpdir(), "pentimento-zip-"));
const zipPath = join(directory, "test.zip");

try {
  writeFileSync(zipPath, zip);

  const testOutput = execFileSync("unzip", ["-t", zipPath], {
    encoding: "utf8",
  });
  assert.match(testOutput, /No errors detected/);

  const extracted = execFileSync("unzip", ["-p", zipPath, files[0].name]);
  assert.deepEqual(new Uint8Array(extracted), files[0].data);
} finally {
  rmSync(directory, { recursive: true, force: true });
}

console.log("zip checks passed");
