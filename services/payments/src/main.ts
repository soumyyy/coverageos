import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";

const config = loadConfig();
await buildServer({ config }).listen({ port: config.port, host: "127.0.0.1" });
