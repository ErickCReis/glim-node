import { describe, expect, it, mock } from "bun:test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createProjectWithRuntime } from "../../src/bin/commands/create";
import { withTempDir, writeTemplate } from "../support";

type ExecCall = [string, string[], { cwd?: string } | undefined];

const runTasks = async (entries: Array<{ task: () => Promise<string> | string }>) => {
  for (const entry of entries) {
    await entry.task();
  }
};

const quietLog = () => ({
  info: mock(() => undefined),
  step: mock(() => undefined),
});

describe("createProjectWithRuntime", () => {
  it("creates a Bun project from the bun templates", async () => {
    await withTempDir("glim-create-template", async (templateRoot) => {
      const templatesDir = path.join(templateRoot, "templates");
      await writeTemplate(templatesDir, "bun");
      await writeTemplate(templatesDir, "node");

      await withTempDir("glim-create-target", async (targetRoot) => {
        const execCommand = mock(async () => undefined);

        await createProjectWithRuntime("acme-app", "bun", {
          cwd: () => targetRoot,
          execCommand: execCommand as never,
          getTemplatesDir: () => templatesDir,
          log: quietLog(),
          tasks: runTasks,
        });

        const projectDir = path.join(targetRoot, "acme-app");
        const packageJson = JSON.parse(
          await readFile(path.join(projectDir, "package.json"), "utf8"),
        );
        expect(packageJson.name).toBe("acme-app");
        expect(packageJson.runtime).toBe("bun");
        expect(await readFile(path.join(projectDir, ".env"), "utf8")).toBe("APP_NAME=test\n");
        expect(await readFile(path.join(projectDir, ".gitignore"), "utf8")).toBe("node_modules\n");
        expect(
          (execCommand.mock.calls as unknown as ExecCall[]).map(([command, args, options]) => ({
            args,
            command,
            cwd: options?.cwd,
          })),
        ).toEqual([
          {
            command: "chmod",
            args: ["+x", "init-app.sh"],
            cwd: path.join(projectDir, "docker"),
          },
          {
            command: "chmod",
            args: ["+x", "init-localstack.sh"],
            cwd: path.join(projectDir, "docker"),
          },
          { command: "bun", args: ["install", "--lockfile-only"], cwd: projectDir },
          { command: "git", args: ["init"], cwd: projectDir },
          { command: "git", args: ["add", "."], cwd: projectDir },
          { command: "git", args: ["commit", "-m", "initial commit"], cwd: projectDir },
        ]);
      });
    });
  });

  it("creates a Node project and skips the lockfile when npm is missing", async () => {
    await withTempDir("glim-create-template", async (templateRoot) => {
      const templatesDir = path.join(templateRoot, "templates");
      await writeTemplate(templatesDir, "bun");
      await writeTemplate(templatesDir, "node");

      await withTempDir("glim-create-target", async (targetRoot) => {
        const execCommand = mock(async (command: string) => {
          if (command === "npm") {
            throw Object.assign(new Error("spawn npm ENOENT"), { code: "ENOENT" });
          }
        });

        await createProjectWithRuntime("acme-app", "node", {
          cwd: () => targetRoot,
          execCommand: execCommand as never,
          getTemplatesDir: () => templatesDir,
          log: quietLog(),
          tasks: runTasks,
        });

        const projectDir = path.join(targetRoot, "acme-app");
        const packageJson = JSON.parse(
          await readFile(path.join(projectDir, "package.json"), "utf8"),
        );
        expect(packageJson.runtime).toBe("node");
        expect(execCommand).toHaveBeenCalledWith("npm", ["install", "--package-lock-only"], {
          cwd: projectDir,
          stdio: "ignore",
        });
      });
    });
  });

  it("asks for the runtime when none is given", async () => {
    await withTempDir("glim-create-template", async (templateRoot) => {
      const templatesDir = path.join(templateRoot, "templates");
      await writeTemplate(templatesDir, "bun");
      await writeTemplate(templatesDir, "node");

      await withTempDir("glim-create-target", async (targetRoot) => {
        const select = mock(async () => "node");

        await createProjectWithRuntime("acme-app", undefined, {
          cwd: () => targetRoot,
          execCommand: mock(async () => undefined) as never,
          getTemplatesDir: () => templatesDir,
          log: quietLog(),
          select: select as never,
          tasks: runTasks,
        });

        expect(select).toHaveBeenCalledTimes(1);
        const packageJson = JSON.parse(
          await readFile(path.join(targetRoot, "acme-app", "package.json"), "utf8"),
        );
        expect(packageJson.runtime).toBe("node");
      });
    });
  });

  it("fails when the target directory already exists", async () => {
    await withTempDir("glim-create-existing", async (targetRoot) => {
      const templatesDir = path.join(targetRoot, "templates");
      await mkdir(path.join(templatesDir, "bun", "single-app"), { recursive: true });
      await mkdir(path.join(targetRoot, "acme-app"));

      expect(
        createProjectWithRuntime("acme-app", "bun", {
          cwd: () => targetRoot,
          getTemplatesDir: () => templatesDir,
          log: quietLog(),
          tasks: runTasks,
        }),
      ).rejects.toThrow('Diretório "acme-app" já existe');
    });
  });
});
