import fs from "node:fs/promises";
import path from "node:path";
import { cancel, isCancel, log, select, tasks } from "@clack/prompts";
import { currentRuntime, type Runtime, runtimes } from "@core/bin/runtimes";
import { execCommand } from "@core/bin/utils";

type TaskDefinition = {
  title: string;
  task: () => Promise<string> | string;
};

type CreateProjectRuntime = {
  cancel: typeof cancel;
  cwd: () => string;
  execCommand: typeof execCommand;
  exit: typeof process.exit;
  fs: typeof fs;
  getTemplatesDir: () => string;
  isCancel: typeof isCancel;
  log: Pick<typeof log, "info" | "step">;
  path: typeof path;
  select: typeof select;
  tasks: (tasks: TaskDefinition[]) => Promise<unknown>;
};

function getDefaultTemplatesDir() {
  return process.env.GLIM_TEMPLATES_DIR ?? path.join(import.meta.dirname, "..", "templates");
}

const defaultExit: typeof process.exit = (code) => process.exit(code);

function resolveRuntime(runtime: Partial<CreateProjectRuntime> = {}): CreateProjectRuntime {
  return {
    cancel: runtime.cancel ?? cancel,
    cwd: runtime.cwd ?? (() => process.cwd()),
    execCommand: runtime.execCommand ?? execCommand,
    exit: runtime.exit ?? defaultExit,
    fs: runtime.fs ?? fs,
    getTemplatesDir: runtime.getTemplatesDir ?? getDefaultTemplatesDir,
    isCancel: runtime.isCancel ?? isCancel,
    log: runtime.log ?? log,
    path: runtime.path ?? path,
    select: runtime.select ?? select,
    tasks: runtime.tasks ?? tasks,
  };
}

async function getAvailableTemplates(runtime: CreateProjectRuntime, templatesDir: string) {
  const entries = await runtime.fs.readdir(templatesDir, {
    withFileTypes: true,
  });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

async function prompt<T extends string>(
  runtime: CreateProjectRuntime,
  options: Parameters<typeof select<T>>[0],
) {
  const selected = await runtime.select(options);

  if (runtime.isCancel(selected)) {
    runtime.cancel("Operação cancelada.");
    runtime.exit(1);
  }

  return selected as T;
}

async function selectTemplate(runtime: CreateProjectRuntime, templates: string[]) {
  if (templates.length === 1) {
    runtime.log.info(`Utilizando o único template disponível: ${templates[0]}`);
    return templates[0] as string;
  }

  return prompt(runtime, {
    message: "Selecione um template para o projeto",
    options: templates.map((template) => ({ label: template, value: template })),
  });
}

async function selectProjectRuntime(runtime: CreateProjectRuntime, choice?: Runtime) {
  if (choice) {
    return choice;
  }

  return prompt<Runtime>(runtime, {
    message: "Selecione o runtime do projeto",
    initialValue: currentRuntime(),
    options: Object.entries(runtimes).map(([value, profile]) => ({
      label: profile.label,
      value: value as Runtime,
    })),
  });
}

export async function createProject(projectName: string, projectRuntime?: Runtime) {
  return createProjectWithRuntime(projectName, projectRuntime);
}

export async function createProjectWithRuntime(
  projectName: string,
  projectRuntime?: Runtime,
  runtime: Partial<CreateProjectRuntime> = {},
) {
  const resolvedRuntime = resolveRuntime(runtime);
  resolvedRuntime.log.step("Criando novo projeto");

  const selectedRuntime = await selectProjectRuntime(resolvedRuntime, projectRuntime);
  const profile = runtimes[selectedRuntime];
  resolvedRuntime.log.info(`Utilizando runtime: ${profile.label}`);

  const templatesDir = resolvedRuntime.path.join(
    resolvedRuntime.getTemplatesDir(),
    selectedRuntime,
  );
  const templates = await getAvailableTemplates(resolvedRuntime, templatesDir);
  const selectedTemplate = await selectTemplate(resolvedRuntime, templates);

  resolvedRuntime.log.info(`Utilizando template: ${selectedTemplate}`);

  const templatePath = resolvedRuntime.path.join(templatesDir, selectedTemplate);
  const targetPath = resolvedRuntime.path.join(resolvedRuntime.cwd(), projectName);

  try {
    await resolvedRuntime.fs.access(targetPath);
    throw new Error(`Diretório "${projectName}" já existe`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  try {
    await resolvedRuntime.tasks([
      {
        title: "Copiando template",
        task: async () => {
          await resolvedRuntime.fs.cp(templatePath, targetPath, { recursive: true });
          await resolvedRuntime.fs.rename(
            resolvedRuntime.path.join(targetPath, "_gitignore"),
            resolvedRuntime.path.join(targetPath, ".gitignore"),
          );

          const packageJsonPath = resolvedRuntime.path.join(targetPath, "package.json");
          const packageJson = JSON.parse(
            await resolvedRuntime.fs.readFile(packageJsonPath, "utf-8"),
          );
          packageJson.name = projectName;
          await resolvedRuntime.fs.writeFile(
            packageJsonPath,
            `${JSON.stringify(packageJson, null, 2)}\n`,
          );

          await resolvedRuntime.fs.copyFile(
            resolvedRuntime.path.join(targetPath, ".env.example"),
            resolvedRuntime.path.join(targetPath, ".env"),
          );

          return "Template copiado com sucesso!";
        },
      },
      {
        title: "Configurando permissões dos scripts",
        task: async () => {
          const dockerPath = resolvedRuntime.path.join(targetPath, "docker");
          const scripts = ["init-app.sh", "init-localstack.sh"];

          for (const script of scripts) {
            await resolvedRuntime.execCommand("chmod", ["+x", script], {
              cwd: dockerPath,
            });
          }

          return "Permissões configuradas com sucesso!";
        },
      },
      {
        title: "Gerando lockfile",
        task: async () => {
          try {
            await resolvedRuntime.execCommand(
              profile.lockfile.command,
              [...profile.lockfile.args],
              {
                cwd: targetPath,
                stdio: "ignore",
              },
            );
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
              throw error;
            }

            return `${profile.lockfile.command} não encontrado, o lockfile será gerado no primeiro "docker compose up"`;
          }

          return "Lockfile gerado com sucesso!";
        },
      },
      {
        title: "Iniciando git",
        task: async () => {
          await resolvedRuntime.execCommand("git", ["init"], {
            cwd: targetPath,
            stdio: "ignore",
          });
          await resolvedRuntime.execCommand("git", ["add", "."], {
            cwd: targetPath,
            stdio: "ignore",
          });
          await resolvedRuntime.execCommand("git", ["commit", "-m", "initial commit"], {
            cwd: targetPath,
            stdio: "ignore",
          });

          return "Git iniciado com sucesso!";
        },
      },
    ]);

    resolvedRuntime.log.info(`Próximos passos:
  1. cd ${projectName}
  2. docker compose up`);
  } catch (error) {
    throw new Error(`Falha ao criar projeto: ${(error as Error).message}`);
  }
}
