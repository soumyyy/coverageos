import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProductVersion, QuoteSnapshot } from "@coverageos/contracts";

export interface Corpus {
  source: "min" | "verified";
  products: Map<string, ProductVersion>;
  quotes: QuoteSnapshot[];
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function listJson(dir: string, recursive: boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return recursive ? listJson(p, true) : [];
      return e.name.endsWith(".json") ? [p] : [];
    })
    .sort();
}

type Overlay = Record<string, { optional_covers?: string[] }>;

function applyOverlay(p: ProductVersion, overlay: Overlay): ProductVersion {
  const o = overlay[p.product_id];
  if (!o?.optional_covers) return p;
  return {
    ...p,
    terms: {
      ...p.terms,
      optional_covers: { status: "known", value: o.optional_covers, evidence_ids: [], verified_by_human: false },
    },
  };
}

export function loadCorpus(opts: { repoRoot: string; source: "min" | "verified" }): Corpus {
  const { repoRoot, source } = opts;
  let productFiles: string[];
  let quoteFiles: string[];
  let overlay: Overlay = {};
  if (source === "min") {
    const dir = join(repoRoot, "fixtures", "corpus_min");
    productFiles = listJson(dir, false);
    quoteFiles = listJson(join(dir, "quotes"), true);
    const overlayPath = join(repoRoot, "services", "insurer-sim", "config", "fixture_overlays.json");
    if (existsSync(overlayPath)) overlay = readJson<Overlay>(overlayPath);
  } else {
    const dir = join(repoRoot, "corpus", "products");
    productFiles = listJson(dir, true).filter((f) => f.endsWith("terms.verified.json"));
    quoteFiles = listJson(join(repoRoot, "corpus", "quotes"), true);
  }
  const products = new Map<string, ProductVersion>();
  for (const f of productFiles) {
    const p = readJson<ProductVersion>(f);
    if (source === "verified" && p.tier_a_verified !== true) continue;
    products.set(p.product_id, applyOverlay(p, overlay));
  }
  if (products.size === 0) throw new Error(`corpus is empty (source=${source}, root=${repoRoot})`);
  const quotes = quoteFiles.map((f) => readJson<QuoteSnapshot>(f)).filter((q) => products.has(q.product_id));
  return { source, products, quotes };
}

export function findQuote(c: Corpus, productId: string, personaId: string, sumInsuredPaise: number): QuoteSnapshot | undefined {
  return c.quotes.find((q) => q.product_id === productId && q.persona_id === personaId && q.sum_insured_paise === sumInsuredPaise);
}

export function optionalCovers(p: ProductVersion): string[] {
  const f = p.terms.optional_covers;
  return f.status === "known" && Array.isArray(f.value) ? f.value : [];
}
