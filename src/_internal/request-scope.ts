import { AsyncLocalStorage } from "node:async_hooks";
import type { Logger } from "@core/helpers/logger";
import type { Context } from "hono";

type RequestScope = {
  context: Context;
  loggers: Map<Logger, Logger>;
};

const storage = new AsyncLocalStorage<RequestScope>();

export function runInRequestScope<T>(context: Context, fn: () => T): T {
  return storage.run({ context, loggers: new Map() }, fn);
}

export function getRequestContext(): Context | null {
  return storage.getStore()?.context ?? null;
}

/** `base` tagged with the current request's trace id, or `base` itself outside a request. */
export function getRequestLogger(base: Logger): Logger {
  const scope = storage.getStore();
  if (!scope) {
    return base;
  }

  let logger = scope.loggers.get(base);
  if (!logger) {
    logger = base.child({ "trace-id": scope.context.var.requestId });
    scope.loggers.set(base, logger);
  }

  return logger;
}
