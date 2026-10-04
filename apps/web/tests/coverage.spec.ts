import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { formatINR, snapshot } from "../src/lib/demo";

test("source snapshot matches all three KB documents and the recorded handoff", () => {
  const root = resolve(process.cwd(), "../..");
  for (const source of snapshot.sources)
    expect(source.content).toBe(
      readFileSync(resolve(root, "docs/round3/kb", source.name), "utf8"),
    );
  expect(snapshot.handoff).toEqual(
    JSON.parse(
      readFileSync(
        resolve(root, "docs/round3/runs/2026-10-03-checkout-handoff.json"),
        "utf8",
      ),
    ),
  );
  expect(formatINR(50000000)).toBe("₹5,00,000");
  expect(formatINR(4183000)).toBe("₹41,830");
  expect(formatINR(123)).toBe("₹1.23");
});

for (const route of ["/demo", "/demo/policyholder"]) {
  test(`${route}: consent is two-stage, never authorizes payment and changed terms invalidate it`, async ({
    page,
  }) => {
    const errors: string[] = [];
    const externalRequests: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (request) => {
      if (/pinepg|agenticorg|\/api\/.*(order|payment)/.test(request.url()))
        externalRequests.push(request.url());
    });
    await page.goto(route);
    await page.getByRole("link", { name: "Conversation", exact: true }).click();
    const firstYes = page.getByRole("button", { name: "Yes, read it back" });
    await expect(firstYes).toBeDisabled();
    await page
      .getByRole("button", { name: /Bonus transfer is still unresolved/ })
      .click();
    await page
      .getByRole("button", { name: /Final premium is not verified/ })
      .click();
    await page.getByRole("button", { name: "Kamla", exact: true }).click();
    await firstYes.click();
    await expect(
      page.getByText("Step 2 of 2 · Read-back", { exact: true }),
    ).toBeVisible();
    const confirm = page.getByRole("button", {
      name: "Yes, these terms are right",
    });
    await page
      .getByRole("button", { name: /Bonus transfer is still unresolved/ })
      .click();
    await expect(confirm).toBeDisabled();
    await page
      .getByRole("button", { name: /Bonus transfer is still unresolved/ })
      .click();
    await confirm.click();
    await expect(page.getByRole("status")).toContainText(
      "Demo read-back confirmed",
    );
    await expect(
      page.getByRole("button", { name: "Checkout unavailable" }),
    ).toBeDisabled();
    await page.getByRole("link", { name: "Try changed terms" }).click();
    await expect(page.getByText(/Approval invalidated/)).toBeVisible();
    await expect(page.getByText(/₹44,200 → ₹44,500/)).toBeVisible();
    await expect(page.getByText(/No cap → ₹3,000\/day/)).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await page.getByRole("link", { name: "Ask Kamla again" }).click();
    await expect(firstYes).toBeDisabled();
    await page.getByRole("button", { name: "Reset local rehearsal" }).click();
    await expect(firstYes).toBeDisabled();
    await page
      .getByRole("button", { name: "No, I don’t want to proceed", exact: true })
      .click();
    await expect(page.getByText(/Proposal declined in roleplay/)).toBeVisible();
    await expect(
      page.getByText(/Current renewal at ₹38,900 remains the fallback/),
    ).toBeVisible();
    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("all source documents open in a keyboard-dismissible evidence dialog", async ({
  page,
}) => {
  await page.goto("/demo");
  for (const name of [
    "Household & current policy",
    "Renewal quotes & trade-offs",
    "Continuity & approval rules",
  ]) {
    await page.getByRole("button", { name: "Evidence", exact: false }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name, exact: false }).click();
    await expect(
      dialog.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(dialog.locator(".source-text")).not.toBeEmpty();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("comparison exposes all four options and their continuity and limits, with alternatives collapsed first", async ({
  page,
}) => {
  await page.goto("/recommendation");
  await expect(
    page.getByText("₹5,300 more than renewing", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Arogya Shield", exact: true }),
  ).not.toBeVisible();
  await page.getByText("Why not the others", { exact: true }).click();
  await expect(page.locator(".family-option")).toHaveCount(3);
  const nirmal = page
    .locator(".family-option")
    .filter({
      has: page.getByRole("heading", { name: "Arogya Shield", exact: true }),
    });
  await nirmal.getByText("View trade-offs", { exact: true }).click();
  await expect(
    nirmal.getByText(/Credit on prior cover plus bonus \(₹8 lakh\)/),
  ).toBeVisible();
  const sahyog = page
    .locator(".family-option")
    .filter({
      has: page.getByRole("heading", { name: "Senior Care Plus", exact: true }),
    });
  await sahyog.getByText("View trade-offs", { exact: true }).click();
  await expect(
    sahyog.getByText(/20% co-pay applies to both members/),
  ).toBeVisible();
  const renew = page
    .locator(".family-option")
    .filter({
      has: page.getByRole("heading", { name: "Family Floater", exact: true }),
    });
  await renew.getByText("View trade-offs", { exact: true }).click();
  await expect(
    renew.getByText(
      /All served waiting periods and accrued bonus carry forward/,
    ),
  ).toBeVisible();
  await page
    .getByText("Waiting periods & open questions", { exact: false })
    .click();
  await expect(
    page.getByText(/Served waits carry on the first ₹5 lakh/),
  ).toBeVisible();
});

test("case export preserves the paused handoff and contains no payment permission", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Evidence", exact: false }).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export case", exact: true }).click();
  const file = await pending;
  const data = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(data.amount_paise).toBe(4420000);
  expect(data.terms_hash).toBe(snapshot.handoff.terms_hash);
  expect(data.payment_state).toBe("not_started");
  expect(data.checkout_ready).toBe(false);
  expect(data.final_terms_verified).toBe(false);
  expect(data.identity_verified).toBe(false);
  expect(data.ui_mode).toBe("synthetic_local_rehearsal");
});

test("both health entry points and the recommendation and consent fit a phone viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of [
    "/demo",
    "/demo/policyholder",
    "/recommendation",
    "/conversation",
  ]) {
    await page.goto(route);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});
