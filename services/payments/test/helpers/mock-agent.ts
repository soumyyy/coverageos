import { MockAgent } from "undici";
import { makeOutbound, type Fetch } from "../../src/http.js";

/** MockAgent that rejects every un-intercepted request. */
export function strictAgent(): MockAgent {
  const agent = new MockAgent();
  agent.disableNetConnect();
  return agent;
}

/** Persistent catch-all interceptor that counts requests. */
export function spyOrigin(agent: MockAgent, origin: string, status = 500) {
  let count = 0;
  agent.get(origin).intercept({ path: /.*/, method: /.*/ })
    .reply(() => { count += 1; return { statusCode: status, data: "" }; }).persist();
  return { count: () => count };
}

export const fetchVia = (agent: MockAgent): Fetch => makeOutbound(agent);
