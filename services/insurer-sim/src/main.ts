import { loadConfig } from "./config.js";
import { buildServerFromConfig } from "./server.js";

const config = loadConfig();
const app = buildServerFromConfig(config);
await app.listen({ port: config.port, host: config.host });
console.log(
  `insurer-sim (simulated insurer) http://${config.host}:${config.port} ` +
  `scenario=${config.defaultScenario} merchant_mode=${config.merchantMode} corpus=${config.corpusSource}`,
);
