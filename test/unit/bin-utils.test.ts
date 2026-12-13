import { describe, expect, it, mock } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isRuntime } from "../../src/bin/runtimes";
import {
  createTempDrizzleConfig,
  execCommand,
  isAppStructure,
  resolvePackageBin,
} from "../../src/bin/utils";

describe("bin utils", () => {
  it("detects app structure from the provided cwd", async () => {
    expect(
      await isAppStructure("/tmp/app", {
        access: async (target) => {
          expect(target).toBe("/tmp/app/src/db/models");
        },
      }),
    ).toBe(true);
  });

  it("returns false when the app structure is missing", async () => {
    expect(
      await isAppStructure("/tmp/module", {
        access: async () => {
          throw new Error("missing");
        },
      }),
    ).toBe(false);
  });

  it("writes a temp drizzle config and removes it on dispose", async () => {
    let configPath: string;
    {
      await using config = await createTempDrizzleConfig({
        dialect: "postgresql",
        schema: "./src/db/models",
        out: "./src/db/migrations",
      });
      configPath = config.path;

      expect(path.basename(configPath)).toBe("drizzle.config.ts");
      expect(await readFile(configPath, "utf8")).toBe(
        'export default {"dialect":"postgresql","schema":"./src/db/models","out":"./src/db/migrations"};\n',
      );
    }

    expect(existsSync(path.dirname(configPath))).toBe(false);
  });

  it("resolves successful commands through the injected spawn implementation", async () => {
    const spawn = mock(() => {
      const child = new EventEmitter() as EventEmitter & {
        on: (event: string, listener: (...args: unknown[]) => void) => typeof child;
      };
      queueMicrotask(() => child.emit("close", 0));
      return child as never;
    });

    expect(execCommand("bun", ["test"], {}, { spawn: spawn as never })).resolves.toBeUndefined();
    expect(spawn).toHaveBeenCalledWith("bun", ["test"], {
      stdio: "inherit",
    });
  });

  it("rejects failed commands through the injected spawn implementation", async () => {
    const spawn = mock(() => {
      const child = new EventEmitter() as EventEmitter & {
        on: (event: string, listener: (...args: unknown[]) => void) => typeof child;
      };
      queueMicrotask(() => child.emit("close", 2));
      return child as never;
    });

    expect(execCommand("bun", ["test"], {}, { spawn: spawn as never })).rejects.toThrow(
      "Process exited with code 2",
    );
  });
});

describe("resolvePackageBin", () => {
  const repoRoot = path.join(import.meta.dir, "..", "..");

  it("resolves the executable of a package installed in the project", () => {
    const bin = resolvePackageBin("drizzle-kit", repoRoot);
    expect(bin.endsWith(path.join("drizzle-kit", "bin.cjs"))).toBe(true);
    expect(existsSync(bin)).toBe(true);
  });

  it("resolves the executable when cwd is a relative path", () => {
    const relativeRoot = path.relative(process.cwd(), repoRoot) || ".";
    const bin = resolvePackageBin("drizzle-kit", relativeRoot);
    expect(bin.endsWith(path.join("drizzle-kit", "bin.cjs"))).toBe(true);
    expect(existsSync(bin)).toBe(true);
  });

  it("explains how to fix a missing package", () => {
    expect(() => resolvePackageBin("definitely-not-installed-pkg", repoRoot)).toThrow(
      'Pacote "definitely-not-installed-pkg" não encontrado',
    );
  });
});

describe("isRuntime", () => {
  it("accepts only own runtime keys", () => {
    expect(isRuntime("bun")).toBe(true);
    expect(isRuntime("node")).toBe(true);
    expect(isRuntime("toString")).toBe(false);
    expect(isRuntime("constructor")).toBe(false);
    expect(isRuntime("deno")).toBe(false);
  });
});
