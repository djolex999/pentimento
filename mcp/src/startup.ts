import { realpathSync } from "node:fs";
import path from "node:path";

function realOrResolved(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

// True for the filesystem root, the home folder, or any folder that contains
// the home folder (such as /Users): allowing it would allow far too much.
function isTooBroad(realDir: string, realHome: string): boolean {
  if (path.parse(realDir).root === realDir) return true;
  const rel = path.relative(realDir, realHome);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

// MCP clients often start servers with cwd set to "/" or the home folder.
// Either would make the path guard's "working directory" root cover everything,
// so refuse to start until the user names the readable/writable folders.
// Paths are compared after realpath so symlinks cannot hide the match.
export function assertSafeWorkingDir(
  cwd: string,
  home: string,
  env: Record<string, string | undefined>,
): void {
  const realHome = realOrResolved(home);
  const configured = (env.PENTIMENTO_ALLOWED_DIRS ?? "")
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  for (const entry of configured) {
    if (isTooBroad(realOrResolved(path.resolve(cwd, entry)), realHome)) {
      throw new Error(
        `Refusing to start: PENTIMENTO_ALLOWED_DIRS entry "${entry}" is the ` +
          "filesystem root, your home folder, or a folder that contains it. " +
          "Name the specific folders the server may read and write.",
      );
    }
  }

  if (configured.length === 0 && isTooBroad(realOrResolved(cwd), realHome)) {
    throw new Error(
      "Refusing to start: the working directory is the filesystem root, " +
        "your home folder, or a folder that contains it, which would allow " +
        "the server to read and write everywhere. Set PENTIMENTO_ALLOWED_DIRS " +
        `to the folders the server may read and write (separated by "${path.delimiter}").`,
    );
  }
}
