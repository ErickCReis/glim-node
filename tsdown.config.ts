import fs from "node:fs/promises";
import path from "node:path";
import { defineConfig } from "tsdown";
import YAML from "yaml";

import pkg from "./package.json" with { type: "json" };
import { type Runtime, runtimes } from "./src/bin/runtimes.ts";

const rootDir = import.meta.dirname;
const outDir = path.join(rootDir, "dist");
const oxlintConfigPath = path.join(rootDir, "oxlint.config.ts");
const oxfmtConfigPath = path.join(rootDir, "oxfmt.config.ts");

type ComposeFile = {
  services: { app: { image: string; volumes: string[]; working_dir: string } };
  volumes: Record<string, null>;
};

/** Turns an example (a workspace member of this repo) into a standalone project for `runtime`. */
async function writeTemplate(source: string, target: string, runtime: Runtime) {
  const profile = runtimes[runtime];
  const exclude = [
    ".DS_Store",
    "node_modules",
    ".env",
    "dist",
    "logs",
    "bun.lock",
    "bun.lockb",
    "package-lock.json",
  ];

  await fs.cp(source, target, {
    recursive: true,
    filter: (file) => !exclude.includes(path.basename(file)) && !file.endsWith(".log"),
  });

  await fs.rename(path.join(target, ".gitignore"), path.join(target, "_gitignore"));
  await fs.copyFile(oxlintConfigPath, path.join(target, "oxlint.config.ts"));
  await fs.copyFile(oxfmtConfigPath, path.join(target, "oxfmt.config.ts"));
  await fs.writeFile(
    path.join(target, "docker", "init-app.sh"),
    `#!/bin/sh\n\n${profile.install}\n\n${profile.run("migrate:up")}\n\n${profile.run("dev")}\n`,
  );

  const packageJsonPath = path.join(target, "package.json");
  const packageJson = JSON.parse(await fs.readFile(packageJsonPath, "utf-8"));
  packageJson.dependencies["glim-node"] = `^${pkg.version}`;
  for (const [name, script] of Object.entries<string>(packageJson.scripts)) {
    packageJson.scripts[name] = script.replace("bun ../../dist/bin/index.js", "gn");
  }
  packageJson.scripts.dev = profile.dev(packageJson.main);
  packageJson.engines = profile.engines;
  packageJson.packageManager = profile.packageManager;
  await fs.writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);

  // The examples mount the whole repo; a generated project mounts only itself.
  const composePath = path.join(target, "docker-compose.yml");
  const compose = YAML.parse(await fs.readFile(composePath, "utf-8")) as ComposeFile;
  const cache = profile.cacheVolume;
  compose.services.app.image = profile.image;
  compose.services.app.working_dir = "/app";
  compose.services.app.volumes = [
    ".:/app",
    "app_data:/app/node_modules",
    `${cache.name}:${cache.path}`,
  ];
  delete compose.volumes[runtimes.bun.cacheVolume.name];
  compose.volumes[cache.name] = null;
  await fs.writeFile(composePath, YAML.stringify(compose));
}

async function writeTemplates() {
  const examplesDir = path.join(rootDir, "examples");
  const examples = (await fs.readdir(examplesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

  await Promise.all(
    (Object.keys(runtimes) as Runtime[]).flatMap((runtime) =>
      examples.map((example) =>
        writeTemplate(
          path.join(examplesDir, example),
          path.join(outDir, "templates", runtime, example),
          runtime,
        ),
      ),
    ),
  );
}

const common = {
  outDir,
  format: "esm",
  platform: "node",
  fixedExtension: false,
} as const;

export default defineConfig([
  {
    entry: {
      index: "./src/index.ts",
      "server/index": "./src/server/index.ts",
      "helpers/index": "./src/helpers/index.ts",
      "middleware/index": "./src/middleware/index.ts",
    },
    ...common,
    sourcemap: true,
    dts: true,
    hooks: { "build:done": writeTemplates },
  },
  {
    entry: { "bin/index": "./src/bin/index.ts" },
    ...common,
    dts: false,
    minify: true,
    banner: "#!/usr/bin/env node",
    deps: { alwaysBundle: () => true, onlyBundle: false },
    outputOptions: { codeSplitting: false },
  },
]);
