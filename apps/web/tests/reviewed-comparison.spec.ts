import { test, expect } from "@playwright/test";

// Intake is a deterministic fixture here; the comparison BFF and core are real.
// Uploaded bytes and all entries below are fabricated, with no policyholder identity.
test("two reviewed offers reach the real comparison service without sending benefit text", async ({
  page,
}) => {
  let intake = 0;
  await page.route("**/api/intake", async (route) => {
    intake++;
    await route.fulfill({
      json: {
        kind: "unknown",
        document_type: "unclassified",
        fields: {},
        pages: 1,
        sha256: String(intake).repeat(64),
      },
    });
  });
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page.getByRole("checkbox", { name: /I have removed identity/ }).check();
  for (const index of [1, 2]) {
    await page.getByLabel("Upload redacted PDF").setInputFiles({
      name: `fabricated-${index}.pdf`,
      mimeType: "application/pdf",
      buffer: Buffer.from("fabricated intake fixture"),
    });
    await expect(
      page.getByText(`Life document ${index}`, { exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "Review document facts" }).click();
  const docs = page.locator(".onboard-review");
  // Keep dates relative to the test date instead of silently expiring the fixture.
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  });
  const expiry = new Date(Date.now() + 14 * 86400000).toLocaleDateString(
    "en-CA",
    { timeZone: "Asia/Kolkata" },
  );
  for (const index of [0, 1]) {
    const doc = docs.nth(index);
    await doc.getByRole("combobox").selectOption("quote");
    const values: Record<string, string> = {
      Insurer: "Synthetic insurer",
      Product: `Synthetic offer ${index + 1}`,
      "Product UIN": "111N150V01",
      "Variant / benefit option": "synthetic level benefit",
      "Exclusions / loadings": "SYNTHETIC BENEFIT TEXT MUST NOT LEAVE BROWSER",
      "Cover amount (₹)": "10000000",
      "First-year total premium (₹)": index ? "9000" : "10000",
      "Year-two total premium (₹)": index ? "11000" : "12000",
      "Payment frequency": "Annual",
      "Document / illustration date": today,
      "Quote validity date": expiry,
      "Policy term (years)": "35",
      "Premium-paying term (years)": "35",
      "Riders and options": "None — synthetic",
    };
    for (const [label, value] of Object.entries(values))
      await doc.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByRole("checkbox", { name: /I checked these facts/ }).check();
  await page.getByRole("button", { name: "Confirm facts & compare" }).click();
  await page.getByLabel("Minimum base cover (₹)").fill("10000000");
  await page.getByLabel("Maximum premium per payment (₹)").fill("15000");
  const request = page.waitForRequest("**/api/comparison");
  const response = page.waitForResponse("**/api/comparison");
  await page
    .getByRole("button", { name: "Check comparable offers", exact: true })
    .click();
  const sent = (await request).postData()!;
  expect(sent).not.toContain("SYNTHETIC BENEFIT TEXT");
  expect(sent).not.toContain("Synthetic offer");
  expect((await response).status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Follow up: Synthetic offer 2" }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download comparison checks" })
    .click();
  const stream = await (await download).createReadStream();
  const chunks = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const result = JSON.parse(Buffer.concat(chunks).toString()).result;
  expect(result.payment_authorized).toBe(false);
  expect(result.final_offer_verified).toBe(false);
  expect(result.continuity_computed).toBe(false);
  expect(result.rows).toHaveLength(2);
  await page.getByLabel("Maximum premium per payment (₹)").fill("10000");
  await expect(
    page.getByRole("heading", { name: "Follow up: Synthetic offer 2" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Check comparable offers", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "More evidence or a human choice is needed.",
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: /03.*Review facts/ }).click();
  await page
    .locator(".onboard-review")
    .nth(1)
    .getByLabel("Exclusions / loadings", { exact: true })
    .fill("Pending insurer confirmation");
  await page.getByRole("checkbox", { name: /I checked these facts/ }).check();
  await page.getByRole("button", { name: "Confirm facts & compare" }).click();
  await page.getByLabel("Minimum base cover (₹)").fill("10000000");
  await page.getByLabel("Maximum premium per payment (₹)").fill("15000");
  const unknownRequest = page.waitForRequest("**/api/comparison");
  await page
    .getByRole("button", { name: "Check comparable offers", exact: true })
    .click();
  expect(
    (await unknownRequest).postDataJSON().documents[1].basis.exclusions,
  ).toBeNull();
  await expect(
    page.getByRole("heading", {
      name: "More evidence or a human choice is needed.",
    }),
  ).toBeVisible();
});

test("missing facts stay unknown and cross-origin or oversized input is rejected", async ({
  page,
  request,
}) => {
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page
    .getByRole("button", { name: /Try a clearly labelled sample/ })
    .click();
  await page.getByRole("button", { name: "Review document facts" }).click();
  await page.getByRole("checkbox", { name: /I checked these facts/ }).check();
  await page.getByRole("button", { name: "Confirm facts & compare" }).click();
  await page
    .getByRole("button", { name: "Check comparable offers", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "More evidence or a human choice is needed.",
    }),
  ).toBeVisible();
  await page.locator(".reviewed-analysis details summary").click();
  await expect(page.locator(".reviewed-analysis")).toContainText(
    "Needs evidence",
  );
  await expect(
    page.getByRole("button", { name: "Keep suggested offer for follow-up" }),
  ).toHaveCount(0);
  const cross = await request.post("/api/comparison", {
    headers: { origin: "https://different.example" },
    data: {},
  });
  expect(cross.status()).toBe(403);
  const oversized = await request.post("/api/comparison", {
    headers: { origin: "http://127.0.0.1:3100" },
    data: "x".repeat(65537),
  });
  expect(oversized.status()).toBe(413);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
