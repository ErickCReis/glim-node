import { log } from "@clack/prompts";
import { createTempDrizzleConfig, drizzleKit, isAppStructure } from "@core/bin/utils";

type GenerateMigrationRuntime = {
  createTempDrizzleConfig?: typeof createTempDrizzleConfig;
  drizzleKit?: typeof drizzleKit;
  isAppStructure?: typeof isAppStructure;
  log?: Pick<typeof log, "info" | "step">;
};

function resolveRuntime(runtime: GenerateMigrationRuntime = {}) {
  return {
    createTempDrizzleConfig: runtime.createTempDrizzleConfig ?? createTempDrizzleConfig,
    drizzleKit: runtime.drizzleKit ?? drizzleKit,
    isAppStructure: runtime.isAppStructure ?? isAppStructure,
    log: runtime.log ?? log,
  };
}

export async function generateMigration(moduleInput: string) {
  return generateMigrationWithRuntime(moduleInput);
}

export async function generateMigrationWithRuntime(
  moduleInput: string,
  runtime: GenerateMigrationRuntime = {},
) {
  const resolvedRuntime = resolveRuntime(runtime);
  resolvedRuntime.log.step("Gerando migrations");

  const isApp = await resolvedRuntime.isAppStructure();
  const schemaPath = isApp ? "./src/db/models/" : `./modules/${moduleInput}/db/models/`;
  const outPath = isApp ? "./src/db/migrations" : `./modules/${moduleInput}/db/migrations`;

  const runDrizzleKit = resolvedRuntime.drizzleKit();

  await using drizzleConfig = await resolvedRuntime.createTempDrizzleConfig({
    dialect: "postgresql",
    schema: schemaPath,
    out: outPath,
  });

  try {
    await runDrizzleKit(["generate", `--config=${drizzleConfig.path}`]);
    resolvedRuntime.log.info("Migrations geradas com sucesso!");
  } catch {
    throw new Error("Não foi possível gerar as migrations");
  }
}
