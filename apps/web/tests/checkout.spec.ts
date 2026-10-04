import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test.describe("actual backend mock rail rehearsal", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeEach(async ({ request }) => {
    const status = await request.get("/api/checkout?view=info");
    test.skip(!status.ok(), "Operator rehearsal stack is not enabled.");
    test.skip((await status.json()).mode !== "mock", "Never automatically exercise real Grantex or Pine UAT.");
  });

  test("matching contract completes through backend rails; refresh and repeat cannot create another order", async ({ page }) => {
    await page.goto("/sandbox-checkout");
    await expect(page.getByRole("button", { name: "Start consent request" })).toBeDisabled();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Start consent request" }).click();
    await page.getByRole("button", { name: "Check final terms & simulate payment" }).waitFor();
    await page.getByRole("button", { name: "Check final terms & simulate payment" }).click();
    await expect(page.getByRole("heading", { name: "paid", exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.locator(".rail-receipt")).toContainText("SIM-");
    const runId = await page.locator(".rail-run-id").innerText();
    const firstReceipt = await page.locator(".rail-receipt").innerText();
    await page.reload();
    await expect(page.getByRole("heading", { name: "paid", exact: true })).toBeVisible();
    await expect(page.locator(".rail-run-id")).toHaveText(runId);
    await expect(page.locator(".rail-receipt")).toHaveText(firstReceipt, { useInnerText: true });
    const response = await page.evaluate(async () => {
      const result = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "execute" }) });
      return result.status;
    });
    expect(response).toBe(409);
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export redacted run evidence" }).click();
    const result = await pending;
    const evidence = JSON.parse(readFileSync((await result.path())!, "utf8"));
    expect(evidence.receipt.status).toBe("succeeded");
    expect(evidence.issuance.simulated_policy_ref).toBeTruthy();
    expect(JSON.stringify(evidence)).not.toMatch(/checkout_url|consent_url|grant_token|p3p_receipt/);
  });

  test("room restriction pauses the actual backend flow without a payment receipt", async ({ page }) => {
    await page.goto("/sandbox-checkout");
    await page.getByRole("radio", { name: /Room eligibility changes/ }).check();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Start consent request" }).click();
    await page.getByRole("button", { name: "Check final terms & simulate payment" }).click();
    await expect(page.getByRole("heading", { name: "Stopped. The contract changed." })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText("Fresh approval required", { exact: true })).toBeVisible();
    await expect(page.getByText("No payment receipt or policy issuance exists for this run.")).toBeVisible();
    await expect(page.locator(".rail-diff")).toContainText("Room eligibility changed");
    await expect(page.locator(".rail-diff")).toContainText("Premium");
    await expect(page.getByRole("link", { name: /Open Pine UAT checkout/ })).toHaveCount(0);
  });

  test("cross-origin browser commands are rejected", async ({ request }) => {
    const result = await request.post("/api/checkout", { headers: { Origin: "https://unrelated.example" }, data: { action: "execute" } });
    expect(result.status()).toBe(403);
  });
});
