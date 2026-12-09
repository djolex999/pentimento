import path from "node:path";

// MCP clients often start servers with cwd set to "/" or the home folder.
// Either would make the path guard's "working directory" root cover everything,
// so refuse to start until the user names the readable/writable folders.
export function assertSafeWorkingDir(
  cwd: string,
  home: string,
  env: Record<string, string | undefined>,
): void {
  const resolvedCwd = path.resolve(cwd);
  const isFileSystemRoot = path.parse(resolvedCwd).root === resolvedCwd;
  const isHome = resolvedCwd === path.resolve(home);
  const allowedDirs = (env.PENTIMENTO_ALLOWED_DIRS ?? "").trim();

  if ((isFileSystemRoot || isHome) && allowedDirs.length === 0) {
    throw new Error(
      "Refusing to start: the working directory is the filesystem root or " +
        "your home folder, which would allow the server to read and write " +
        "everywhere. Set PENTIMENTO_ALLOWED_DIRS to the folders the server " +
        `may read and write (separated by "${path.delimiter}").`,
    );
  }
}
