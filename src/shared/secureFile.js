import { chmod, lstat, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

async function writeSensitiveFile(filename, contents) {
  if (!/^[A-Za-z0-9._-]+$/.test(filename)) {
    throw new Error("Invalid sensitive file name");
  }

  const directory = path.resolve(process.cwd(), ".secrets");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const directoryInfo = await lstat(directory);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
    throw new Error("Sensitive output path must be a regular directory");
  }
  await chmod(directory, 0o700);

  const filePath = path.join(directory, filename);
  await writeFile(filePath, contents, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600
  });
  await chmod(filePath, 0o600);
  return filePath;
}

export { writeSensitiveFile };
