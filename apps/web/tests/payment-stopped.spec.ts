import { test, expect } from "@playwright/test";

test("changed terms show a zero-charge stop and require fresh consent to the revised values", async ({
  page,
}) => {
  await page.goto("/payment-stopped");
  await expect(
    page.getByRole("heading", { name: "Coverage stopped this payment." }),
  ).toBeVisible();
  await expect(page.getByText("₹0 charged", { exact: true })).toBeVisible();
  await expect(page.getByText(/₹44,200 → ₹44,500/)).toBeVisible();
  await expect(page.getByText(/No cap → ₹3,000\/day/)).toBeVisible();
  await page.getByRole("link", { name: "Ask Kamla again" }).click();
  await expect(page).toHaveURL(/\/conversation\/changed$/);
  const first = page.getByRole("button", { name: "Yes, read it back" });
  await expect(first).toBeDisabled();
  await expect(
    page.getByText(/This misses your no-cap preference/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /Bonus transfer is still unresolved/ })
    .click();
  await page
    .getByRole("button", { name: /Final premium is not verified/ })
    .click();
  await page.getByRole("button", { name: "Kamla", exact: true }).click();
  await first.click();
  const readback = page
    .locator(".family-voice")
    .filter({ hasText: "Is this what you understood?" });
  await expect(readback).toContainText("₹44,500");
  await expect(readback).toContainText("₹3,000/day room cap");
  await page
    .getByRole("button", { name: "Yes, these terms are right" })
    .click();
  await expect(
    page.getByRole("button", { name: "Checkout unavailable" }),
  ).toBeDisabled();
});
