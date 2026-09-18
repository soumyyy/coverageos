import { compile } from "json-schema-to-typescript";
import { readFileSync, writeFileSync } from "node:fs";

const schemaUrl = new URL("../schemas/all.json", import.meta.url);
const outUrl = new URL("../src/types.ts", import.meta.url);
const schema = JSON.parse(readFileSync(schemaUrl, "utf8"));

const ts = await compile(schema, "CoverageOSContracts", {
  bannerComment:
    "/* GENERATED from services/core/app/contracts by packages/contracts/scripts/generate.ts. Do not edit by hand; run `make contracts`. */",
  unreachableDefinitions: true,
  additionalProperties: false,
  format: true,
});
writeFileSync(outUrl, ts);
