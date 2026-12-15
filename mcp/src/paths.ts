import {
  mkdir,
  open,
  readdir,
  realpath,
  type FileHandle,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isTooBroad, parseAllowedDirEntries, realOrResolved } from "./startup";

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([".png", ".jpg", ".jpeg"]);

export type PathGuard = {
  assertInputFile(p: string): Promise<{ realPath: string; bytes: Buffer }>;
  resolveOutputDir(dir: string): Promise<string>;
  writeOutputFile(
    dir: string,
    stem: string,
    op: string,
    bytes: Uint8Array,
    ext?: string,
  ): Promise<string>;
};

// The working directory is an allowed root, except when it is the filesystem
// root, the home folder or a folder containing home AND folders are configured:
// then only the configured ones count (startup.ts refuses to start with a broad
// working directory and nothing configured).
export function readAllowedDirs(
  cwd: string,
  env: Record<string, string | undefined>,
  home: string = os.homedir(),
): string[] {
  const configured = parseAllowedDirEntries(env).map((entry) =>
    path.resolve(cwd, entry),
  );
  const cwdBroad = isTooBroad(realOrResolved(cwd), realOrResolved(home));
  if (cwdBroad && configured.length > 0) return configured;
  return [path.resolve(cwd), ...configured];
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

function isInside(realPath: string, root: string): boolean {
  if (realPath === root) return true;
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return realPath.startsWith(prefix);
}

// Resolve a path that may not exist yet: realpath the nearest existing ancestor
// and append the remaining segments. This catches symlink escapes before mkdir.
async function realPathAllowMissing(target: string): Promise<string> {
  let current = path.resolve(target);
  const tail: string[] = [];
  for (;;) {
    try {
      const real = await realpath(current);
      return tail.length === 0 ? real : path.join(real, ...tail.reverse());
    } catch (error) {
      const code = errorCode(error);
      if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

async function openNew(filePath: string): Promise<FileHandle | null> {
  try {
    return await open(filePath, "wx");
  } catch (error) {
    if (errorCode(error) === "EEXIST") return null;
    throw error;
  }
}

function sanitizePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "_");
}

export function createPathGuard(options: {
  allowedDirs: string[];
}): PathGuard {
  let rootsPromise: Promise<string[]> | undefined;

  function roots(): Promise<string[]> {
    rootsPromise ??= Promise.all(
      options.allowedDirs.map(async (dir) => {
        try {
          return await realpath(dir);
        } catch {
          return path.resolve(dir);
        }
      }),
    );
    return rootsPromise;
  }

  async function isInsideRoots(candidate: string): Promise<boolean> {
    const allowed = await roots();
    return allowed.some((root) => isInside(candidate, root));
  }

  async function assertInside(realPath: string, original: string): Promise<void> {
    if (!(await isInsideRoots(realPath))) {
      throw new Error(`Path is outside the allowed folders: ${original}`);
    }
  }

  async function assertNotHiddenOutputDir(
    candidate: string,
    original: string,
  ): Promise<void> {
    const allowed = await roots();
    let matchingRoot: string | undefined;
    for (const root of allowed) {
      if (!isInside(candidate, root)) continue;
      if (matchingRoot === undefined || root.length > matchingRoot.length) {
        matchingRoot = root;
      }
    }
    if (matchingRoot === undefined) return;
    const relative = path.relative(matchingRoot, candidate);
    const hidden = relative
      .split(path.sep)
      .some((segment) => segment.length > 0 && segment.startsWith("."));
    if (hidden) {
      throw new Error(
        `Output folder may not be inside a hidden folder: ${original}`,
      );
    }
  }

  async function resolveOutputDir(dir: string): Promise<string> {
    const candidate = await realPathAllowMissing(path.resolve(dir));
    await assertInside(candidate, dir);
    await assertNotHiddenOutputDir(candidate, dir);
    await mkdir(candidate, { recursive: true });
    const real = await realpath(candidate);
    await assertInside(real, dir);
    return real;
  }

  async function assertInputFile(
    p: string,
  ): Promise<{ realPath: string; bytes: Buffer }> {
    if (!ALLOWED_EXTENSIONS.has(path.extname(p).toLowerCase())) {
      throw new Error(`Only PNG and JPEG files are supported: ${p}`);
    }

    let realPath: string;
    try {
      realPath = await realpath(p);
    } catch (error) {
      // Do not leak whether a path outside the allowed folders exists: report
      // "outside" before any ENOENT/EACCES difference can be observed. Roots
      // are realpath-resolved, so compare a canonical candidate as well as the
      // lexically resolved one (e.g. /tmp is a symlink on macOS).
      const resolved = path.resolve(p);
      let canonical = resolved;
      try {
        canonical = await realPathAllowMissing(resolved);
      } catch {
        // Unresolvable ancestor: keep the lexical candidate.
      }
      if (
        !(await isInsideRoots(canonical)) &&
        !(await isInsideRoots(resolved))
      ) {
        throw new Error(`Path is outside the allowed folders: ${p}`);
      }
      if (errorCode(error) === "ENOENT") {
        throw new Error(`File not found: ${p}`);
      }
      throw error;
    }

    await assertInside(realPath, p);

    const handle = await open(realPath, "r");
    let bytes: Buffer;
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error(`Not a regular file: ${p}`);

      if (info.size > MAX_INPUT_BYTES) {
        throw new Error(
          `File is too large (${info.size} bytes, maximum ${MAX_INPUT_BYTES}): ${p}`,
        );
      }

      bytes = await handle.readFile();
      if (bytes.length > MAX_INPUT_BYTES) {
        throw new Error(
          `File is too large (${bytes.length} bytes, maximum ${MAX_INPUT_BYTES}): ${p}`,
        );
      }
    } finally {
      await handle.close();
    }

    let current: string;
    try {
      current = await realpath(p);
    } catch {
      throw new Error(`Path changed while reading: ${p}`);
    }
    if (current !== realPath) {
      throw new Error(`Path changed while reading: ${p}`);
    }

    return { realPath, bytes };
  }

  async function writeOutputFile(
    dir: string,
    stem: string,
    op: string,
    bytes: Uint8Array,
    ext = "png",
  ): Promise<string> {
    const realDir = await resolveOutputDir(dir);
    const cleanOp = sanitizePart(op);
    const base = `${sanitizePart(stem)}-${cleanOp}`;
    const extension = sanitizePart(ext);
    // An svg call can return an SVG and a raster preview together, so its
    // counter is shared across extensions (-1.svg, -2.png). Other ops keep the
    // per-extension counter.
    const sharedNumbers = cleanOp === "svg";

    for (let n = 1; ; n += 1) {
      if (sharedNumbers) {
        const taken = (await readdir(realDir)).some((name) =>
          name.startsWith(`${base}-${n}.`),
        );
        if (taken) continue;
      }
      const filePath = path.join(realDir, `${base}-${n}.${extension}`);
      const handle = await openNew(filePath);
      if (!handle) continue;
      try {
        await handle.writeFile(bytes);
      } finally {
        await handle.close();
      }
      return filePath;
    }
  }

  return { assertInputFile, resolveOutputDir, writeOutputFile };
}
