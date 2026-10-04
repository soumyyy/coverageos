import { test, expect } from "@playwright/test";

// Fabricated, identity-free reader responses test presentation, not PDF accuracy.
test("upload reveals actual returned facts one at a time with page links and retains review gates", async ({
  page,
}) => {
  await page.route("**/api/intake", (route) =>
    route.fulfill({
      json: {
        kind: "life",
        pages: 4,
        document_type: "benefit_illustration",
        sha256: "a".repeat(64),
        fields: {
          provider: { value: "Example Life", page: 1 },
          cover: { value: "10000000", page: 2 },
          premium_first: { value: "9749", page: 3 },
        },
      },
    }),
  );
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page.getByRole("checkbox", { name: /I have removed identity/ }).check();
  await page.clock.install();
  await page
    .getByLabel("Upload redacted PDF")
    .setInputFiles({
      name: "test-only.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("fabricated fixture"),
    });
  await expect(page.getByRole("status")).toHaveText("Reading page 1 of 4…");
  await expect(page.locator(".family-extracted-fact")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Review document facts" }),
  ).toBeDisabled();
  await page.clock.runFor(230);
  await expect(page.locator(".family-extracted-fact")).toHaveCount(1);
  await expect(
    page.getByRole("link", { name: "Open page 1 for Insurer" }),
  ).toHaveAttribute("href", /#page=1$/);
  await page.clock.runFor(510);
  await expect(page.locator(".family-extracted-fact")).toHaveCount(2);
  await expect(
    page.getByRole("link", { name: "Open page 2 for Cover amount (₹)" }),
  ).toBeVisible();
  await page.clock.runFor(1600);
  await expect(page.getByRole("status")).toHaveText("Here’s what we found.");
  await expect(page.locator(".family-extracted-fact")).toHaveCount(3);
  await page.getByRole("button", { name: "Review document facts" }).click();
  await expect(
    page.getByLabel("Cover amount (₹)", { exact: true }),
  ).toHaveValue("10000000");
  await expect(
    page.getByLabel("Year-two total premium (₹)", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Confirm facts & compare" }),
  ).toBeDisabled();
});

test("unfamiliar documents keep missing facts unknown and never animate sample benefits", async ({
  page,
}) => {
  await page.route("**/api/intake", (route) =>
    route.fulfill({
      json: {
        kind: "unknown",
        pages: 2,
        document_type: "unclassified",
        sha256: "b".repeat(64),
        fields: {},
      },
    }),
  );
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page.getByRole("checkbox", { name: /I have removed identity/ }).check();
  await page
    .getByLabel("Upload redacted PDF")
    .setInputFiles({
      name: "unfamiliar.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("fabricated fixture"),
    });
  await expect(
    page.getByText(/No page-backed benefit facts were extracted/),
  ).toBeVisible();
  await expect(page.locator(".family-extracted-fact")).toHaveCount(0);
  await page.getByRole("button", { name: "Review document facts" }).click();
  await expect(
    page.getByLabel("Cover amount (₹)", { exact: true }),
  ).toHaveValue("");
});
