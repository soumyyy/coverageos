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
    page.on("pageerror", (e) => errors.push(e.message));
    const externalRequests: string[] = [];
    page.on("request", (request) => {
      if (/pinepg|agenticorg|\/api\/.*(order|payment)/.test(request.url()))
        externalRequests.push(request.url());
    });
    await page.goto(route);
    await page
      .getByRole("button", {
        name: route === "/demo" ? "Consent & payment" : "Your decision",
        exact: true,
      })
      .click();
    const firstYes = page.getByRole("button", { name: "Yes, read it back" });
    await expect(firstYes).toBeDisabled();
    for (const box of await page.getByRole("checkbox").all()) await box.check();
    await firstYes.click();
    await expect(page.getByText("STEP 2 OF 2 · READ-BACK")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Checkout unavailable" }),
    ).toBeDisabled();
    const confirm = page.getByRole("button", {
      name: "Yes, I understood these terms",
    });
    await page.getByRole("checkbox").first().uncheck();
    await expect(confirm).toBeDisabled();
    await page.getByRole("checkbox").first().check();
    await confirm.click();
    await expect(
      page.getByText("Rehearsal confirmed", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Checkout unavailable" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Simulate changed terms" }).click();
    await expect(
      page.getByText("Approval invalidated", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/₹44,200 → ₹44,500/)).toBeVisible();
    await expect(page.getByText(/no cap → ₹3,000\/day/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Yes, I understood these terms" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Reset local rehearsal" }).click();
    await expect(firstYes).toBeDisabled();
    await page.getByRole("button", { name: "I don’t want to proceed" }).click();
    await expect(
      page.getByText("Proposal declined in roleplay", { exact: true }),
    ).toBeVisible();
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
  await page
    .getByRole("button", { name: "Evidence & activity", exact: true })
    .click();
  for (const name of [
    "Household & current policy",
    "Renewal quotes & trade-offs",
    "Continuity & approval rules",
  ]) {
    await page
      .getByRole("button", { name: new RegExp(name) })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading").first()).toBeVisible();
    await expect(dialog.locator(".source-text")).not.toBeEmpty();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("comparison exposes each option's continuity and limits", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Compare all options" }).click();
  await expect(page.locator(".quote-card")).toHaveCount(4);
  await page.getByRole("button", { name: "View trade-offs" }).nth(2).click();
  await expect(page.getByText("Arogya Shield: the full picture")).toBeVisible();
  await expect(
    page.getByText(/Credit on prior cover plus bonus \(₹8 lakh\)/),
  ).toBeVisible();
  await page.getByRole("button", { name: "View trade-offs" }).nth(3).click();
  await expect(
    page.getByText(/20% co-pay applies to both members/),
  ).toBeVisible();
});

test("case export preserves the paused handoff and contains no payment permission", async ({
  page,
}) => {
  await page.goto("/demo");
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

test("both views fit a phone viewport through comparison and consent", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/demo", "/demo/policyholder"]) {
    await page.goto(route);
    for (const name of [
      route === "/demo" ? "Case overview" : "Your cover",
      route === "/demo" ? "Policy comparison" : "Your options",
      route === "/demo" ? "Consent & payment" : "Your decision",
    ]) {
      await page.getByRole("button", { name, exact: true }).click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
  }
});
