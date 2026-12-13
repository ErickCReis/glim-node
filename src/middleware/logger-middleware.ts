import type { Logger } from "@core/helpers/logger";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context as HonoContext, MiddlewareHandler, Next } from "hono";
import { createMiddleware } from "hono/factory";

type Context = {
  Variables: {
    logger: Logger;
  };
};

declare module "hono" {
  interface ContextVariableMap {
    logger: Logger;
  }
}

export function loggerMiddleware(obj: { logger: Logger }): MiddlewareHandler<Context> {
  return createMiddleware<Context>((c, next) =>
    logRequest(c, next, obj.logger.child({ "trace-id": c.var.requestId })),
  );
}

export async function logRequest(c: HonoContext, next: Next, logger: Logger) {
  c.set("logger", logger);

  const start = Date.now();

  const { method, url } = c.req;
  const path = new URL(url).pathname;

  const info = getConnInfo(c);
  const host = c.req.header("host") ?? "";
  const remoteAddress = info.remote.address ?? "";
  const remotePort = info.remote.port ?? 0;

  logger.info(
    {
      req: {
        method,
        url: path,
        host,
        remoteAddress,
        remotePort,
      },
    },
    "incoming request",
  );

  await next();

  const responseTime = Date.now() - start;

  if (!c.error) {
    logger.info(
      {
        res: {
          statusCode: c.res.status,
        },
        responseTime,
      },
      "request completed",
    );
  }
}
