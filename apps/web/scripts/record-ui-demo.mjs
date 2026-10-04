// Own-app recording only. No accounts, private policy PDFs, insurer calls or payments.
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const repo = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const folder = resolve(repo, "data/demos");
const target =
  process.env.DEMO_BASE_URL || "https://coverage.eclipsn.com/dashboard";
if (
  !["https://coverage.eclipsn.com/dashboard", "http://127.0.0.1:3100"].includes(
    target,
  )
)
  throw Error("Only the Coverage demo is supported");
await mkdir(folder, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: {
    dir: resolve(folder, "raw"),
    size: { width: 1440, height: 900 },
  },
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const hold = () => page.waitForTimeout(1600); // Brief readable pauses for the recording.
const requireCount = async (locator, expected) => {
  const count = await locator.count();
  if (count !== expected)
    throw Error(`Expected ${expected} elements, saw ${count}`);
};
try {
  const response = await page.goto(target);
  if (response.status() !== 200) throw Error("Hosted dashboard did not load");
  await hold();
  await page.getByRole("button", { name: "Policyholder view" }).click();
  await hold();
  await page
    .getByRole("button", { name: "Explore insurer options", exact: true })
    .click();
  await requireCount(page.locator(".policy-reference"), 5);
  await hold();
  await page
    .getByText("Browse the broader provider directory", { exact: true })
    .click();
  await page.getByLabel("Search provider names").fill("Bandhan");
  await requireCount(page.locator(".provider-directory-list li"), 1);
  await hold();
  await page
    .getByText("Browse the broader provider directory", { exact: true })
    .click();
  await page.getByRole("button", { name: "Health insurance" }).click();
  await page
    .getByRole("button", {
      name: "Shortlist Niva Bupa ReAssure 3.0",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "Shortlist HDFC ERGO my:Optima Secure",
      exact: true,
    })
    .click();
  await page
    .getByRole("heading", { name: "Compare the product terms." })
    .scrollIntoViewIfNeeded();
  await hold();
  await page.screenshot({
    path: resolve(folder, "official-health-reference-comparison.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: /Back to my documents/ }).click();
  await page.getByRole("button", { name: "Life insurance" }).click();
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page
    .getByRole("button", { name: /Try a clearly labelled sample/ })
    .click();
  await hold();
  await page.getByRole("button", { name: "Review document facts" }).click();
  await hold();
  await page.getByRole("checkbox", { name: /I checked these facts/ }).check();
  await page.getByRole("button", { name: "Confirm facts & compare" }).click();
  const resultPromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/comparison") &&
      response.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Check comparable offers", exact: true })
    .click();
  const resultResponse = await resultPromise;
  const result = await resultResponse.json();
  if (
    resultResponse.status() !== 200 ||
    result.payment_authorized !== false ||
    result.preferred_followup_document !== null
  )
    throw Error("Missing-evidence comparison did not remain paused");
  await page.locator(".reviewed-analysis details summary").click();
  await page.locator(".reviewed-analysis-result").scrollIntoViewIfNeeded();
  await hold();
  await page.screenshot({
    path: resolve(folder, "reviewed-comparison-needs-evidence.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Keep for follow-up", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Continue with selected option" })
    .click();
  if (
    !(await page
      .getByRole("button", { name: "Checkout unavailable" })
      .isDisabled())
  )
    throw Error("Checkout became enabled");
  await hold();
  await page.screenshot({
    path: resolve(folder, "follow-up-with-checkout-blocked.png"),
    fullPage: true,
  });
  const check = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return { status: response.status, body: await response.json() };
  }, `${target}/api/checkout?view=info`);
  if (target.startsWith("https") && check.status !== 503)
    throw Error("Public rail execution should remain disabled");
  await page.setViewportSize({ width: 390, height: 844 });
  if (
    !(await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ))
  )
    throw Error("Page exceeds phone width");
  if (errors.length) throw Error(errors.join("; "));
  const report = {
    checked_at: new Date().toISOString(),
    url: target,
    fixture: "synthetic UI sample only",
    comparison_status: resultResponse.status(),
    outcome: result.outcome,
    payment_authorized: result.payment_authorized,
    final_offer_verified: result.final_offer_verified,
    underwriting_verified: result.underwriting_verified,
    continuity_computed: result.continuity_computed,
    public_checkout_info_status: check.status,
    phone_width_ok: true,
    javascript_errors: errors,
    limitation: "Own-app UI proof, not platform agent/voice/payment evaluation",
  };
  await writeFile(
    resolve(folder, "ui-verification.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  const video = page.video();
  await context.close();
  await video.saveAs(resolve(folder, "coverage-ui-walkthrough.webm"));
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
