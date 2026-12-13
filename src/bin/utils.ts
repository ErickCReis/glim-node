import { type SpawnOptions, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { Config } from "drizzle-kit";

/**
 * Verifica se o projeto está usando a estrutura de app (GnApp)
 * em vez da estrutura de módulo (GnModule)
 */
export async function isAppStructure(
  cwd = process.cwd(),
  fileSystem: Pick<typeof fs, "access"> = fs,
): Promise<boolean> {
  try {
    // Verifica se existe o diretório src/db/models que é característico da estrutura de app
    await fileSystem.access(path.join(cwd, "src", "db", "models"));
    return true;
  } catch {
    // Se não existir, estamos na estrutura de módulo
    return false;
  }
}

export async function createTempDrizzleConfig(config: Config) {
  const dir = await fs.mkdtempDisposable(path.join(os.tmpdir(), "glim-drizzle-"));
  const configPath = path.join(dir.path, "drizzle.config.ts");
  // No imports: "drizzle-kit" isn't resolvable from the temp dir.
  await fs.writeFile(configPath, `export default ${JSON.stringify(config)};\n`);

  return { path: configPath, [Symbol.asyncDispose]: () => dir.remove() };
}

type ExecCommandRuntime = {
  spawn?: typeof spawn;
};

export async function execCommand(
  command: string,
  args: string[],
  options: SpawnOptions = {},
  runtime: ExecCommandRuntime = {},
) {
  const spawnCommand = runtime.spawn ?? spawn;
  return new Promise<void>((resolve, reject) => {
    const child = spawnCommand(command, args, {
      stdio: "inherit",
      ...options,
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Process exited with code ${code}`));
      }
    });
  });
}

/** Resolves the bin of a package installed in the project, to run it without npx or bunx. */
export function resolvePackageBin(packageName: string, cwd = process.cwd()) {
  const notInstalled = new Error(
    `Pacote "${packageName}" não encontrado. Instale-o no projeto como dependência de desenvolvimento.`,
  );

  let entry: string;
  try {
    entry = createRequire(path.resolve(cwd, "package.json")).resolve(packageName);
  } catch {
    throw notInstalled;
  }

  for (let dir = path.dirname(entry); ; dir = path.dirname(dir)) {
    const packageJsonPath = path.join(dir, "package.json");
    if (existsSync(packageJsonPath)) {
      const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8")) as {
        name?: string;
        bin?: string | Record<string, string>;
      };

      if (packageJson.name === packageName) {
        const bin =
          typeof packageJson.bin === "string" ? packageJson.bin : packageJson.bin?.[packageName];
        if (!bin) {
          throw new Error(`Pacote "${packageName}" não possui executável.`);
        }

        return path.join(dir, bin);
      }
    }

    if (path.dirname(dir) === dir) {
      throw notInstalled;
    }
  }
}

export function drizzleKit(cwd = process.cwd()) {
  const bin = resolvePackageBin("drizzle-kit", cwd);
  return (args: string[]) => execCommand(process.execPath, [bin, ...args], { cwd });
}
