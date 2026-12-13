import { start } from "glim-node/server";
import { app } from "./app.ts";

await start([app]);
