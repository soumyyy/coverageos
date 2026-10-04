import { test, expect } from "@playwright/test";

const lifeNames = [
  "Axis Max Life Smart Term Plan Plus",
  "SBI Life Smart Shield Plus",
  "LIC New Tech-Term",
];

test("reference shortlists stay separate from quote documents and preserve the journey", async ({
  page,
}) => {
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page
    .getByRole("button", { name: /Try a clearly labelled sample/ })
    .click();
  await page
    .getByRole("button", { name: "Explore insurer options", exact: true })
    .click();
  await expect(page.locator(".policy-reference")).toHaveCount(5);
  await expect(
    page.getByText("Your premium: not obtained", { exact: true }),
  ).toHaveCount(5);
  await page
    .getByRole("button", { name: `Shortlist ${lifeNames[0]}`, exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: /Scroll shortlisted/ }),
  ).toContainText("Not obtained");
  await expect(
    page.getByRole("button", { name: /03.*Review facts/ }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: /04.*Compare cover/ }),
  ).toBeDisabled();
  await page.getByRole("button", { name: /Back to my documents/ }).click();
  await expect(
    page.getByText("Sample life document", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Review document facts" }).click();
  await page.getByRole("checkbox", { name: /I checked these facts/ }).check();
  await page.getByRole("button", { name: "Confirm facts & compare" }).click();
  await expect(page.locator(".onboard-option")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Smart Term Plan Plus", exact: true }),
  ).toHaveCount(0);
});

test("each category has its own bounded shortlist; export cannot authorize a payment", async ({
  page,
}) => {
  await page.goto("/options");
  for (const name of lifeNames)
    await page
      .getByRole("button", { name: `Shortlist ${name}`, exact: true })
      .click();
  await expect(
    page.getByRole("button", { name: /Shortlist HDFC Life/ }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Health insurance" }).click();
  await expect(page.locator(".policy-reference")).toHaveCount(5);
  await expect(
    page.getByRole("region", { name: /Scroll shortlisted/ }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Shortlist Niva Bupa ReAssure 3.0",
      exact: true,
    })
    .click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download quote checklist" }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const exported = JSON.parse(Buffer.concat(chunks).toString());
  expect(exported.payment_authorized).toBe(false);
  expect(exported.quote_obtained).toBe(false);
  expect(exported.reference_options).toHaveLength(1);
  expect(exported.reference_options[0].personalised_premium).toBeNull();
  expect(exported.reference_options[0].kind).toBe("health");
  expect(exported.reference_options[0].final_offer_verified).toBe(false);
  await page.getByRole("button", { name: "Life insurance" }).click();
  await expect(
    page.getByRole("region", { name: /Scroll shortlisted/ }),
  ).toContainText("Smart Shield Plus");
  await page
    .getByRole("button", { name: "Remove LIC New Tech-Term", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: /Shortlist HDFC Life/ }),
  ).toBeEnabled();
});

test("source gaps and current UINs remain visible instead of fabricating contract evidence", async ({
  page,
}) => {
  await page.goto("/options");
  await page.getByLabel("Filter product evidence").selectOption("wording");
  await expect(page.locator(".policy-reference")).toHaveCount(4);
  await expect(page.getByText("UIN 101N189V03", { exact: true })).toBeVisible();
  await page.getByLabel("Filter product evidence").selectOption("pending");
  await expect(page.locator(".policy-reference")).toHaveCount(1);
  await expect(page.getByText("UIN 105N205V07", { exact: true })).toBeVisible();
  await expect(page.getByText(/direct download was rejected/)).toBeVisible();
  await page.getByRole("button", { name: "Health insurance" }).click();
  await expect(page.locator(".policy-reference")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Elevate", exact: true }),
  ).toBeVisible();
  const sources = await page
    .locator(".policy-reference a")
    .evaluateAll((links) =>
      links.map((link) => (link as HTMLAnchorElement).href),
    );
  expect(
    sources.every((url) => url.startsWith("https://www.icicilombard.com/")),
  ).toBeTruthy();
});

test("withdrawn Axis version triggers a sourced historical-evidence notice", async ({
  page,
}) => {
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page
    .getByRole("button", { name: /Try a clearly labelled sample/ })
    .click();
  await page.getByRole("button", { name: "Review document facts" }).click();
  await page.getByLabel("Product UIN", { exact: true }).fill("104N127V05");
  await expect(page.getByRole("note")).toContainText("historical evidence");
  await expect(
    page.getByRole("link", { name: /Check the insurer’s version list/ }),
  ).toHaveAttribute(
    "href",
    "https://www.axismaxlife.com/customer-servicing/withdrawn-plans",
  );
  await page.getByLabel("Product UIN", { exact: true }).fill("104N132V01");
  await expect(page.getByRole("note")).toHaveCount(0);
});

test("phone comparison scrolls inside its table without widening the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/options");
  await page.getByRole("button", { name: "Health insurance" }).click();
  for (const name of [
    "HDFC ERGO my:Optima Secure",
    "Care Health Insurance Care Supreme",
    "Niva Bupa ReAssure 3.0",
  ]) {
    await page
      .getByRole("button", { name: `Shortlist ${name}`, exact: true })
      .click();
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await expect(
    page.getByRole("region", { name: /Scroll shortlisted/ }),
  ).toContainText("0–50%");
});

test("provider discovery is searchable and does not become a quote", async ({
  page,
}) => {
  await page.goto("/options");
  await page
    .getByText("Browse the broader provider directory", { exact: true })
    .click();
  await expect(page.locator(".provider-directory-list li")).toHaveCount(26);
  await page.getByLabel("Search provider names").fill("Bandhan");
  await expect(page.locator(".provider-directory-list li")).toHaveCount(1);
  await expect(page.locator(".provider-directory")).toContainText(
    "offer not verified",
  );
  await page.getByLabel("Search provider names").fill("");
  await page.getByRole("button", { name: "Health insurance" }).click();
  await expect(page.locator(".provider-directory-list li")).toHaveCount(34);
  await expect(page.locator(".provider-directory-list")).not.toContainText(
    "SCOR",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await expect(
    page.getByRole("button", { name: /04.*Compare cover/ }),
  ).toBeDisabled();
});
