import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { IssuanceRecord, StoredProposal, StoredQuote } from "./types.js";

interface Snapshot {
  version: 1;
  quotes: Record<string, StoredQuote>;
  proposals: Record<string, StoredProposal>;
  issuances: Record<string, IssuanceRecord>;
}

export class SimStore {
  private quotes = new Map<string, StoredQuote>();
  private proposals = new Map<string, StoredProposal>();
  private issuances = new Map<string, IssuanceRecord>();

  constructor(private readonly file: string | null) {
    if (file && existsSync(file)) {
      const s = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
      this.quotes = new Map(Object.entries(s.quotes));
      this.proposals = new Map(Object.entries(s.proposals));
      this.issuances = new Map(Object.entries(s.issuances));
    }
  }

  putQuote(q: StoredQuote): void { this.quotes.set(q.quote_ref, q); this.flush(); }
  getQuote(ref: string): StoredQuote | undefined { return this.quotes.get(ref); }
  putProposal(p: StoredProposal): void { this.proposals.set(p.proposal_id, p); this.flush(); }
  getProposal(id: string): StoredProposal | undefined { return this.proposals.get(id); }
  putIssuance(r: IssuanceRecord): void { this.issuances.set(r.quote_ref, r); this.flush(); }
  getIssuance(ref: string): IssuanceRecord | undefined { return this.issuances.get(ref); }

  private flush(): void {
    if (!this.file) return;
    const snap: Snapshot = {
      version: 1,
      quotes: Object.fromEntries(this.quotes),
      proposals: Object.fromEntries(this.proposals),
      issuances: Object.fromEntries(this.issuances),
    };
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(snap, null, 2));
    renameSync(tmp, this.file);
  }
}
