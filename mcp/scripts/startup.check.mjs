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

console.log("startup checks passed");
