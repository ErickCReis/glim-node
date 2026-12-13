import { describe, expect, it } from "bun:test";
import { Hono } from "hono";
import { createAppWithRuntime, createModuleWithRuntime } from "../../src/_internal/gn-factory";
import { getRequestContext } from "../../src/_internal/request-scope";
import { createServerApp } from "../../src/server/index";
import { createNodeServerEnv } from "../fixtures";
import { withEnv } from "../support";

type Bindings = Record<string, unknown>;

type RecordingLogger = {
  bindings: Bindings[];
  lines: Bindings[][];
  child: (bindings: Bindings) => RecordingLogger;
  info: () => void;
  error: () => void;
};

function createRecordingLogger(
  bindings: Bindings[] = [],
  lines: Bindings[][] = [],
): RecordingLogger {
  return {
    bindings,
    lines,
    child: (next) => createRecordingLogger([...bindings, next], lines),
    info: () => {
      lines.push(bindings);
    },
    error: () => undefined,
  };
}

const env = { APP_NAME: "glim", APP_ENV: "development", APP_CORS_ORIGIN: "*" };

describe("request scope", () => {
  it("does not grow the module logger across requests", async () => {
    await withEnv(env, async () => {
      const base = createRecordingLogger();
      const module = await createModuleWithRuntime(
        "billing",
        {},
        { createLogger: (() => base) as never },
      );

      const seen: RecordingLogger[] = [];
      module.loadRouter(
        new Hono().get("/ping", (c) => {
          seen.push(module.logger as unknown as RecordingLogger);
          return c.text("pong");
        }),
      );
      const app = await createServerApp([module] as never, { mainLogger: base as never });

      for (let i = 0; i < 3; i++) {
        await app.request("http://localhost/billing/ping", {}, createNodeServerEnv());
      }

      expect(module.logger as unknown).toBe(base);
      expect(seen.map((logger) => logger.bindings.length)).toEqual([1, 1, 1]);
    });
  });

  it("keeps context and logger isolated between overlapping requests", async () => {
    await withEnv(env, async () => {
      const module = await createModuleWithRuntime(
        "billing",
        {},
        { createLogger: (() => createRecordingLogger()) as never },
      );

      let releaseFirst!: () => void;
      const firstWaiting = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });

      module.loadRouter(
        new Hono().get("/items/:id", async (c) => {
          if (c.req.param("id") === "1") {
            await firstWaiting;
          }

          const logger = module.logger as unknown as RecordingLogger;
          return c.json({
            path: module["~context"]?.req.path,
            traceId: logger.bindings[0]?.["trace-id"],
            requestId: c.var.requestId,
          });
        }),
      );
      const app = await createServerApp([module] as never, {
        mainLogger: createRecordingLogger() as never,
      });

      const first = app.request("http://localhost/billing/items/1", {}, createNodeServerEnv());
      const second = await app.request(
        "http://localhost/billing/items/2",
        {},
        createNodeServerEnv(),
      );
      releaseFirst();

      type Result = { path: string; traceId: string; requestId: string };
      const results = [(await (await first).json()) as Result, (await second.json()) as Result];
      expect(results.map((r) => r.path)).toEqual(["/billing/items/1", "/billing/items/2"]);
      for (const r of results) {
        expect(r.traceId).toBe(r.requestId);
      }
      expect(results[0]?.traceId).not.toBe(results[1]?.traceId);
      expect(getRequestContext()).toBeNull();
    });
  });

  it("tags each line once when an app and a module share a server", async () => {
    await withEnv(env, async () => {
      const appLogger = createRecordingLogger();
      const moduleLogger = createRecordingLogger();
      const app = await createAppWithRuntime({}, { createLogger: (() => appLogger) as never });
      const module = await createModuleWithRuntime(
        "billing",
        {},
        { createLogger: (() => moduleLogger) as never },
      );

      app.loadRouter(new Hono().get("/home", (c) => c.text("home")));
      module.loadRouter(
        new Hono().get("/ping", (c) => {
          (module.logger as unknown as RecordingLogger).info();
          return c.text("pong");
        }),
      );
      const server = await createServerApp([app, module] as never, {
        mainLogger: createRecordingLogger() as never,
      });

      for (const path of ["/billing/ping", "/home", "/billing/missing"]) {
        await server.request(`http://localhost${path}`, {}, createNodeServerEnv());
      }

      const traceIds = (lines: Bindings[][]) =>
        lines.map((line) => line.filter((bindings) => "trace-id" in bindings).length);
      expect(traceIds(moduleLogger.lines)).toEqual([1, 1, 1, 1, 1]);
      expect(traceIds(appLogger.lines)).toEqual([1, 1, 1, 1]);
    });
  });
});
