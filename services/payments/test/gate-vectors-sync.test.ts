import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { loadVectors, LOCAL_COPY, ROOT_FILE } from "./helpers/vectors.js";

describe("checked-in gate vectors stay identical to S06's fixtures/gate_token_vectors.json", () => {
  it("matches the root file when it exists", (ctx) => {
    if (!existsSync(ROOT_FILE)) {
      console.warn("fixtures/gate_token_vectors.json is not on this branch yet: the local copy is the S06 branch output");
      ctx.skip();
    }
    expect(loadVectors(LOCAL_COPY)).toEqual(loadVectors(ROOT_FILE));
  });
});
