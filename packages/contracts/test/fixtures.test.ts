import { describe, it, expect } from "vitest";
import Ajv from "ajv";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const schema = JSON.parse(readFileSync(join(root, "packages/contracts/schemas/all.json"), "utf8"));
const ajv = new Ajv({ strict: false, allErrors: true });
ajv.addSchema(schema, "all");

describe("fixtures/api validate in TS", () => {
  const dir = join(root, "fixtures/api");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    it(file, () => {
      const validate = ajv.getSchema(`all#/definitions/${file.replace(".json", "")}`);
      expect(validate).toBeDefined();
      const ok = validate!(JSON.parse(readFileSync(join(dir, file), "utf8")));
      expect(ajv.errorsText(validate!.errors)).toBe("No errors");
      expect(ok).toBe(true);
    });
  }
});
