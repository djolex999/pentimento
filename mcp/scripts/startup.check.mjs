import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { assertSafeWorkingDir } from "../dist/mcp/src/startup.js";

const home = os.homedir();

assert.throws(
  () => assertSafeWorkingDir("/", home, {}),
  /PENTIMENTO_ALLOWED_DIRS/,
  "root without PENTIMENTO_ALLOWED_DIRS must throw",
);

assert.doesNotThrow(
  () => assertSafeWorkingDir("/", home, { PENTIMENTO_ALLOWED_DIRS: "/tmp" }),
  "root with PENTIMENTO_ALLOWED_DIRS must pass",
);

assert.throws(
  () => assertSafeWorkingDir(home, home, {}),
  /PENTIMENTO_ALLOWED_DIRS/,
  "home without PENTIMENTO_ALLOWED_DIRS must throw",
);

assert.throws(
  () => assertSafeWorkingDir(home, home, { PENTIMENTO_ALLOWED_DIRS: "" }),
  /PENTIMENTO_ALLOWED_DIRS/,
  "empty PENTIMENTO_ALLOWED_DIRS must throw",
);

assert.throws(
  () => assertSafeWorkingDir(home, home, { PENTIMENTO_ALLOWED_DIRS: "   " }),
  /PENTIMENTO_ALLOWED_DIRS/,
  "whitespace-only PENTIMENTO_ALLOWED_DIRS must throw",
);

assert.doesNotThrow(
  () => assertSafeWorkingDir(home, home, { PENTIMENTO_ALLOWED_DIRS: "/tmp" }),
  "home with PENTIMENTO_ALLOWED_DIRS must pass",
);

const project = path.join(os.tmpdir(), "pentimento-startup-check");
assert.doesNotThrow(
  () => assertSafeWorkingDir(project, home, {}),
  "a normal project folder must pass without env",
);

assert.doesNotThrow(
  () => assertSafeWorkingDir(path.join(home, "projects"), home, {}),
  "a folder under home must pass without env",
);

// A configured allowed folder must not be the root, home, or contain home.
for (const bad of ["/", home, path.dirname(home)]) {
  assert.throws(
    () => assertSafeWorkingDir(project, home, { PENTIMENTO_ALLOWED_DIRS: bad }),
    /PENTIMENTO_ALLOWED_DIRS entry/,
    `allowed dir ${bad} must be refused`,
  );
}
assert.throws(
  () =>
    assertSafeWorkingDir(project, home, {
      PENTIMENTO_ALLOWED_DIRS: `/tmp${path.delimiter}/`,
    }),
  /PENTIMENTO_ALLOWED_DIRS entry/,
  "one broad entry among several must be refused",
);

// A cwd that contains home (like /Users) is refused without env.
assert.throws(
  () => assertSafeWorkingDir(path.dirname(home), home, {}),
  /PENTIMENTO_ALLOWED_DIRS/,
  "a folder containing home must be refused",
);

// A symlink to home or root is judged by where it points.
import fs from "node:fs";
const linkDir = fs.mkdtempSync(path.join(os.tmpdir(), "pentimento-startup-link-"));
try {
  const toHome = path.join(linkDir, "to-home");
  const toRoot = path.join(linkDir, "to-root");
  fs.symlinkSync(home, toHome);
  fs.symlinkSync("/", toRoot);
  assert.throws(() => assertSafeWorkingDir(toHome, home, {}), /PENTIMENTO_ALLOWED_DIRS/);
  assert.throws(() => assertSafeWorkingDir(toRoot, home, {}), /PENTIMENTO_ALLOWED_DIRS/);
  assert.throws(
    () => assertSafeWorkingDir(project, home, { PENTIMENTO_ALLOWED_DIRS: toHome }),
    /PENTIMENTO_ALLOWED_DIRS entry/,
  );
} finally {
  fs.rmSync(linkDir, { recursive: true, force: true });
}

console.log("startup checks passed");
