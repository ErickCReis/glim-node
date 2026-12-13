/** Runtimes a generated project can use: the build writes one template set per profile. */
export const runtimes = {
  bun: {
    label: "Bun",
    image: "oven/bun:1.3.11-slim",
    cacheVolume: { name: "bun_cache", path: "/root/.bun/install/cache" },
    engines: { bun: ">=1.3.11" },
    packageManager: "bun@1.3.11",
    install: "bun install",
    lockfile: { command: "bun", args: ["install", "--lockfile-only"] },
    dev: (entry: string) => `bun --watch --env-file=.env ${entry}`,
    run: (script: string) => `bun run ${script}`,
  },
  node: {
    label: "Node.js",
    image: "node:26-slim",
    cacheVolume: { name: "npm_cache", path: "/root/.npm" },
    engines: { node: ">=24.4.0" },
    packageManager: undefined,
    install: "npm install",
    lockfile: { command: "npm", args: ["install", "--package-lock-only"] },
    dev: (entry: string) => `node --watch --env-file=.env ${entry}`,
    run: (script: string) => `node --run ${script}`,
  },
} as const;

export type Runtime = keyof typeof runtimes;

export function isRuntime(value: unknown): value is Runtime {
  return typeof value === "string" && Object.hasOwn(runtimes, value);
}

export function currentRuntime(): Runtime {
  return process.versions.bun ? "bun" : "node";
}
