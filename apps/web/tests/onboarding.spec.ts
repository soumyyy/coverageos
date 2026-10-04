import { test, expect } from "@playwright/test";

for (const kind of ["life", "health"]) {
  test(`${kind}: guided review gates comparison and never authorizes a payment`, async ({
    page,
  }) => {
    await page.goto("/documents");
    if (kind === "health")
      await page.getByRole("button", { name: "Health insurance" }).click();
    await expect(
      page.getByRole("button", { name: /03.*Review facts/ }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: `Start with ${kind} insurance` })
      .click();
    await expect(
      page.getByRole("button", { name: "Choose PDF" }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: /Try a clearly labelled sample/ })
      .click();
    await page.getByRole("button", { name: "Review document facts" }).click();
    await expect(
      page.getByRole("button", { name: "Confirm facts & compare" }),
    ).toBeDisabled();
    await page.getByRole("checkbox", { name: /I checked these facts/ }).check();
    await page.getByRole("button", { name: "Confirm facts & compare" }).click();
    await expect(
      page.getByText("We won’t invent alternative premiums.", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Keep for follow-up" }).click();
    await page
      .getByRole("button", { name: "Continue with selected option" })
      .click();
    await expect(
      page.getByRole("button", { name: "Checkout unavailable" }),
    ).toBeDisabled();
    await page
      .getByRole("checkbox", { name: /I’m saving a follow-up preference/ })
      .check();
    await page
      .getByRole("button", { name: "Save follow-up preference" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Checkout stays blocked",
    );
    await page.getByRole("button", { name: /03.*Review facts/ }).click();
    await page.getByLabel("Cover amount (₹)", { exact: true }).fill("2000000");
    await expect(
      page.getByRole("button", { name: /04.*Compare cover/ }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /05.*Your next step/ }),
    ).toBeDisabled();
    await page.reload();
    await expect(
      page.getByRole("button", { name: /03.*Review facts/ }),
    ).toBeDisabled();
  });
}

test("category switching retains separate documents and does not compare across categories", async ({
  page,
}) => {
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page
    .getByRole("button", { name: /Try a clearly labelled sample/ })
    .click();
  await page.getByRole("button", { name: "Health insurance" }).click();
  await page
    .getByRole("button", { name: "Start with health insurance" })
    .click();
  await expect(page.getByText("Your first document goes here.")).toBeVisible();
  await page.getByRole("button", { name: "Life insurance" }).click();
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await expect(page.getByText("Sample life document")).toBeVisible();
});

test("onboarding fits phone screens", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/policyholder");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page
    .getByRole("button", { name: /Try a clearly labelled sample/ })
    .click();
  await page.getByRole("button", { name: "Review document facts" }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

test("switching dashboard and policyholder presentation preserves the review session", async ({
  page,
}) => {
  await page.goto("/documents");
  await page.getByRole("button", { name: "Start with life insurance" }).click();
  await page
    .getByRole("button", { name: /Try a clearly labelled sample/ })
    .click();
  await page.getByRole("button", { name: "Policyholder view" }).click();
  await expect(page.getByText("Sample life document")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard", exact: false }).click();
  await expect(page.getByText("Sample life document")).toBeVisible();
});
