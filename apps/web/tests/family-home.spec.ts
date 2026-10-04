import { test, expect } from "@playwright/test";

test("family home shows source-backed demo cover and keeps provenance in the drawer", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Demo", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Kamla", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Suresh", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Renews in 42 days", { exact: true }),
  ).toHaveCount(2);
  await expect(page.getByText("Coverage found a better plan")).toHaveCount(2);
  await expect(
    page.getByText(/Case 004821|Embedded KB snapshot|KB 01|KB 02/),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Evidence", exact: false }).click();
  await expect(page.getByRole("dialog")).toContainText("SHF-2019-004821");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Evidence", exact: false }),
  ).toBeFocused();
});
