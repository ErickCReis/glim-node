import { describe, expect, it, mock } from "bun:test";
import { generateMigrationWithRuntime } from "../../src/bin/commands/migrate-gen";
import { runMigrationsWithRuntime } from "../../src/bin/commands/migrate-up";

function tempConfig(path: string) {
  const dispose = mock(async () => undefined);
  return { config: { path, [Symbol.asyncDispose]: dispose }, dispose };
}

describe("migration commands", () => {
  it("generates migrations using module paths when the project is modular", async () => {
    const { config, dispose } = tempConfig("/tmp/drizzle.generate.ts");
    const createTempDrizzleConfig = mock(async () => config);
    const runDrizzleKit = mock(async (_args: string[]) => undefined);

    await generateMigrationWithRuntime("billing", {
      createTempDrizzleConfig,
      drizzleKit: () => runDrizzleKit,
      isAppStructure: async () => false,
      log: {
        info: mock(() => undefined),
        step: mock(() => undefined),
      },
    });

    expect(createTempDrizzleConfig).toHaveBeenCalledWith({
      dialect: "postgresql",
      schema: "./modules/billing/db/models/",
      out: "./modules/billing/db/migrations",
    });
    expect(runDrizzleKit).toHaveBeenCalledWith(["generate", "--config=/tmp/drizzle.generate.ts"]);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("runs migrations using app paths when the project is an app", async () => {
    const { config, dispose } = tempConfig("/tmp/drizzle.migrate.ts");
    const createTempDrizzleConfig = mock(async () => config);
    const runDrizzleKit = mock(async (_args: string[]) => undefined);

    await runMigrationsWithRuntime("ignored", {
      createTempDrizzleConfig,
      drizzleKit: () => runDrizzleKit,
      getPostgresEnv: (() => ({
        url: "postgresql://user:pw@db.local/app",
      })) as never,
      isAppStructure: async () => true,
      log: {
        info: mock(() => undefined),
        step: mock(() => undefined),
      },
    });

    expect(createTempDrizzleConfig).toHaveBeenCalledWith({
      dialect: "postgresql",
      dbCredentials: {
        url: "postgresql://user:pw@db.local/app",
      },
      out: "./src/db/migrations",
    });
    expect(runDrizzleKit).toHaveBeenCalledWith(["migrate", "--config=/tmp/drizzle.migrate.ts"]);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("wraps command failures with stable error messages and still removes the config", async () => {
    const generate = tempConfig("/tmp/drizzle.generate.ts");
    const migrate = tempConfig("/tmp/drizzle.migrate.ts");
    const fail = () => async () => {
      throw new Error("boom");
    };

    expect(
      generateMigrationWithRuntime("billing", {
        createTempDrizzleConfig: async () => generate.config,
        drizzleKit: fail,
        isAppStructure: async () => false,
        log: {
          info: mock(() => undefined),
          step: mock(() => undefined),
        },
      }),
    ).rejects.toThrow("Não foi possível gerar as migrations");

    expect(
      runMigrationsWithRuntime("billing", {
        createTempDrizzleConfig: async () => migrate.config,
        drizzleKit: fail,
        getPostgresEnv: (() => ({
          url: "postgresql://user:pw@db.local/billing",
        })) as never,
        isAppStructure: async () => false,
        log: {
          info: mock(() => undefined),
          step: mock(() => undefined),
        },
      }),
    ).rejects.toThrow("Não foi possível aplicar as migrations");

    expect(generate.dispose).toHaveBeenCalledTimes(1);
    expect(migrate.dispose).toHaveBeenCalledTimes(1);
  });

  it("fails before writing a temp config when drizzle-kit is missing", async () => {
    const createTempDrizzleConfig = mock(async () => tempConfig("/tmp/drizzle.ts").config);

    const genError = await generateMigrationWithRuntime("billing", {
      createTempDrizzleConfig,
      drizzleKit: () => {
        throw new Error("missing drizzle-kit");
      },
      isAppStructure: async () => false,
      log: {
        info: mock(() => undefined),
        step: mock(() => undefined),
      },
    }).catch((error: unknown) => error);

    const upError = await runMigrationsWithRuntime("billing", {
      createTempDrizzleConfig,
      drizzleKit: () => {
        throw new Error("missing drizzle-kit");
      },
      getPostgresEnv: (() => ({
        url: "postgresql://user:pw@db.local/billing",
      })) as never,
      isAppStructure: async () => false,
      log: {
        info: mock(() => undefined),
        step: mock(() => undefined),
      },
    }).catch((error: unknown) => error);

    expect(genError).toBeInstanceOf(Error);
    expect((genError as Error).message).toBe("missing drizzle-kit");
    expect(upError).toBeInstanceOf(Error);
    expect((upError as Error).message).toBe("missing drizzle-kit");
    expect(createTempDrizzleConfig).not.toHaveBeenCalled();
  });
});
