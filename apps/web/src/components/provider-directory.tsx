"use client";
import { useState } from "react";
import directory from "../lib/provider-directory.json";

export function ProviderDirectory({ kind }: { kind: "life" | "health" }) {
  const [query, setQuery] = useState("");
  const providers = directory.providers.filter(
    (provider) =>
      (kind === "life" ? provider.kind === "life" : provider.kind !== "life") &&
      provider.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <details className="onboard-card provider-directory">
      <summary>Browse the broader provider directory</summary>
      <p>
        Company names from public industry council listings, read 4 October
        2026. This is company discovery. Current registration and product
        availability still need verification; a listed company is not a reviewed
        offer.
      </p>
      <p className="onboard-small">
        Life listings include historical entries. Health discovery includes
        general insurers; their retail health products are not confirmed here.
        Reinsurers are excluded. These listings do not establish complete
        current market coverage.
      </p>
      <p className="policy-directory-sources">
        {directory.sources.map((source) => (
          <a
            key={source.url}
            href={source.url}
            target="_blank"
            rel="noreferrer"
          >
            {source.url.includes("lifeinscouncil")
              ? "Life Insurance Council listing ↗"
              : "General Insurance Council listing ↗"}
          </a>
        ))}
      </p>
      <label>
        Search provider names
        <input
          aria-label="Search provider names"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Insurer name"
        />
      </label>
      <p>{providers.length} source-listed companies in this view</p>
      <ul className="provider-directory-list">
        {providers.map((provider) => (
          <li key={provider.name}>
            <strong>{provider.name}</strong>
            <span>
              {provider.kind === "life"
                ? "Life listing"
                : provider.kind === "standalone_health"
                  ? "Standalone health listing"
                  : "General insurer listing"}{" "}
              · offer not verified
            </span>
            {provider.note && <small>{provider.note}</small>}
          </li>
        ))}
      </ul>
      {!providers.length && (
        <p>No matching company in these source listings.</p>
      )}
    </details>
  );
}
