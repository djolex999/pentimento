import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createPathGuard,
  readAllowedDirs,
} from "../dist/mcp/src/paths.js";

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "pentimento-paths-"));

async function rejectionMessage(fn) {
  try {
    await fn();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  assert.fail("expected the call to be rejected");
}

try {
  const root = path.join(tmp, "root");
  const outside = path.join(tmp, "outside");
  const sibling = path.join(tmp, "rootbar");
  await fs.mkdir(root);
  await fs.mkdir(outside);
  await fs.mkdir(sibling);

  const insidePng = path.join(root, "inside.png");
  const outsidePng = path.join(outside, "outside.png");
  const siblingPng = path.join(sibling, "sibling.png");
  await fs.writeFile(insidePng, Uint8Array.from([1, 2, 3]));
  await fs.writeFile(outsidePng, Uint8Array.from([4, 5, 6]));
  await fs.writeFile(siblingPng, Uint8Array.from([7]));

  // Allowed dirs: cwd first, then the path-delimited env entries.
  assert.deepEqual(readAllowedDirs(path.join(tmp, "cwd"), {}), [
    path.resolve(tmp, "cwd"),
  ]);
  assert.deepEqual(
    readAllowedDirs(path.join(tmp, "cwd"), {
      PENTIMENTO_ALLOWED_DIRS: ["/a", "", "/b"].join(path.delimiter),
    }),
    [path.resolve(tmp, "cwd"), "/a", "/b"],
  );

  // A too-broad working directory is dropped when folders are configured.
  {
    const fakeHome = path.join(tmp, "fake-home");
    await fs.mkdir(fakeHome, { recursive: true });
    const only = path.join(fakeHome, "Pictures");
    await fs.mkdir(only);
    const env = { PENTIMENTO_ALLOWED_DIRS: ` ${only} ` }; // padded: must be trimmed
    for (const broadCwd of [fakeHome, "/", path.dirname(fakeHome)]) {
      assert.deepEqual(readAllowedDirs(broadCwd, env, fakeHome), [only]);
    }
    // A normal project folder stays allowed alongside configured ones.
    assert.deepEqual(readAllowedDirs(path.join(tmp, "cwd"), env, fakeHome), [
      path.resolve(tmp, "cwd"),
      only,
    ]);
    // A symlinked working directory pointing at home is judged by its target.
    const link = path.join(tmp, "home-link");
    await fs.symlink(fakeHome, link);
    assert.deepEqual(readAllowedDirs(link, env, fakeHome), [only]);

    const broadGuard = createPathGuard({
      allowedDirs: readAllowedDirs(fakeHome, env, fakeHome),
    });
    const other = path.join(fakeHome, "Documents-secret.png");
    const inOnly = path.join(only, "ok.png");
    await fs.writeFile(other, Uint8Array.from([1]));
    await fs.writeFile(inOnly, Uint8Array.from([2]));
    await assert.rejects(broadGuard.assertInputFile(other), /outside the allowed folders/);
    assert.equal((await broadGuard.assertInputFile(inOnly)).bytes.length, 1);
  }

  const guard = createPathGuard({ allowedDirs: [root] });

  // Input inside the allowed root.
  const inside = await guard.assertInputFile(insidePng);
  assert.equal(inside.realPath, await fs.realpath(insidePng));
  assert.equal(inside.bytes.equals(Buffer.from([1, 2, 3])), true);

  // A normal file still reads through the open handle, including via a
  // symlink that stays inside the root.
  const readablePng = path.join(root, "readable.png");
  const readableBytes = Buffer.from([137, 80, 78, 71, 1, 2, 3, 4]);
  await fs.writeFile(readablePng, readableBytes);
  const readable = await guard.assertInputFile(readablePng);
  assert.equal(readable.realPath, await fs.realpath(readablePng));
  assert.equal(readable.bytes.equals(readableBytes), true);
  const internalLink = path.join(root, "internal-link.png");
  await fs.symlink(readablePng, internalLink);
  const viaLink = await guard.assertInputFile(internalLink);
  assert.equal(viaLink.realPath, await fs.realpath(readablePng));
  assert.equal(viaLink.bytes.equals(readableBytes), true);

  // Outside the allowed root, direct and through "..".
  await assert.rejects(
    guard.assertInputFile(outsidePng),
    /Path is outside the allowed folders/,
  );
  const traversal = `${root}${path.sep}..${path.sep}outside${path.sep}outside.png`;
  await assert.rejects(
    guard.assertInputFile(traversal),
    /Path is outside the allowed folders/,
  );

  // A symlink inside the root that points outside is refused by realpath.
  const link = path.join(root, "link.png");
  await fs.symlink(outsidePng, link);
  await assert.rejects(
    guard.assertInputFile(link),
    /Path is outside the allowed folders/,
  );

  // A sibling with the same prefix (/root vs /rootbar) is not inside /root.
  await assert.rejects(
    guard.assertInputFile(siblingPng),
    /Path is outside the allowed folders/,
  );

  // No existence oracle: a missing file outside the roots reports the same
  // "outside the allowed folders" error as an existing one.
  const missingOutside = path.join(outside, "missing.png");
  const outsidePrefix = "Path is outside the allowed folders: ";
  const existingOutsideMessage = await rejectionMessage(() =>
    guard.assertInputFile(outsidePng),
  );
  const missingOutsideMessage = await rejectionMessage(() =>
    guard.assertInputFile(missingOutside),
  );
  assert.equal(existingOutsideMessage, `${outsidePrefix}${outsidePng}`);
  assert.equal(missingOutsideMessage, `${outsidePrefix}${missingOutside}`);
  assert.equal(missingOutsideMessage.includes("File not found"), false);

  // Extension, existence and file type.
  const gif = path.join(root, "note.gif");
  await fs.writeFile(gif, Uint8Array.from([1]));
  await assert.rejects(
    guard.assertInputFile(gif),
    /Only PNG and JPEG files are supported/,
  );
  await assert.rejects(
    guard.assertInputFile(path.join(root, "missing.png")),
    /File not found/,
  );
  const directory = path.join(root, "directory.png");
  await fs.mkdir(directory);
  await assert.rejects(
    guard.assertInputFile(directory),
    /Not a regular file/,
  );

  // Over 20 MB (sparse file).
  const big = path.join(root, "big.png");
  await fs.writeFile(big, Uint8Array.from([1]));
  await fs.truncate(big, MAX_INPUT_BYTES + 1);
  await assert.rejects(guard.assertInputFile(big), /File is too large/);

  // Output directory inside the root is created and returned.
  const outDir = path.join(root, "out", "nested");
  const realOut = await guard.resolveOutputDir(outDir);
  assert.equal(realOut, await fs.realpath(outDir));
  assert.equal((await fs.stat(outDir)).isDirectory(), true);

  // A hidden folder below the allowed root is refused and not created.
  const hiddenOut = path.join(root, ".git", "x");
  assert.equal(
    await rejectionMessage(() => guard.resolveOutputDir(hiddenOut)),
    `Output folder may not be inside a hidden folder: ${hiddenOut}`,
  );
  await assert.rejects(fs.stat(path.join(root, ".git")), /ENOENT/);
  const hiddenDirect = path.join(root, ".cache");
  assert.equal(
    await rejectionMessage(() => guard.resolveOutputDir(hiddenDirect)),
    `Output folder may not be inside a hidden folder: ${hiddenDirect}`,
  );
  await assert.rejects(fs.stat(hiddenDirect), /ENOENT/);

  // An allowed root that itself lives under a dot-folder still accepts normal
  // output folders below it.
  const dotRoot = path.join(tmp, ".config", "x");
  await fs.mkdir(dotRoot, { recursive: true });
  const dotGuard = createPathGuard({ allowedDirs: [dotRoot] });
  const dotOut = path.join(dotRoot, "out", "nested");
  const realDotOut = await dotGuard.resolveOutputDir(dotOut);
  assert.equal(realDotOut, await fs.realpath(dotOut));
  assert.equal((await fs.stat(dotOut)).isDirectory(), true);
  const hiddenBelowDotRoot = path.join(dotRoot, ".hidden", "x");
  await assert.rejects(
    dotGuard.resolveOutputDir(hiddenBelowDotRoot),
    /Output folder may not be inside a hidden folder/,
  );
  await assert.rejects(fs.stat(path.join(dotRoot, ".hidden")), /ENOENT/);

  // Output directory outside the root is refused and not created.
  const outsideOut = path.join(outside, "new-out");
  await assert.rejects(
    guard.resolveOutputDir(outsideOut),
    /Path is outside the allowed folders/,
  );
  await assert.rejects(fs.stat(outsideOut), /ENOENT/);

  // Two writes produce -1 and -2; the first file is never overwritten.
  const first = await guard.writeOutputFile(
    outDir,
    "pic",
    "layers",
    Uint8Array.from([1, 2]),
  );
  const second = await guard.writeOutputFile(
    outDir,
    "pic",
    "layers",
    Uint8Array.from([9]),
  );
  assert.equal(path.basename(first), "pic-layers-1.png");
  assert.equal(path.basename(second), "pic-layers-2.png");
  assert.deepEqual([...(await fs.readFile(first))], [1, 2]);
  assert.deepEqual([...(await fs.readFile(second))], [9]);

  // Characters outside [A-Za-z0-9._-] become underscores.
  const sanitized = await guard.writeOutputFile(
    outDir,
    "../evil/x",
    "bad/op",
    Uint8Array.from([0]),
  );
  assert.equal(
    path.basename(sanitized),
    ".._evil_x-bad_op-1.png",
  );

  console.log("paths checks passed");
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}
