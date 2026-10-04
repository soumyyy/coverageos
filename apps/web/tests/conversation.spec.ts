import { test, expect } from "@playwright/test";

test("English chat preserves unclear replies, helper restrictions, acknowledgements and two separate confirmations", async ({
  page,
}) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (/pinepg|agenticorg|\/api\/.*(order|payment)/.test(request.url()))
      external.push(request.url());
  });
  await page.goto("/conversation");
  const first = page.getByRole("button", { name: "Yes, read it back" });
  await expect(first).toBeDisabled();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Yes, but how much is the premium?",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("Step 2 of 2 · Read-back", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: /Bonus transfer is still unresolved/ })
    .click();
  await expect(first).toBeDisabled();
  await page
    .getByRole("button", { name: /Final premium is not verified/ })
    .click();
  await page.getByRole("button", { name: "Anjali", exact: true }).click();
  await expect(first).toBeDisabled();
  await expect(page.getByText(/cannot approve for Kamla/)).toBeVisible();
  await page.getByRole("button", { name: "Kamla", exact: true }).click();
  await first.click();
  await expect(
    page.getByText("Step 2 of 2 · Read-back", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Checkout unavailable" }),
  ).toBeDisabled();
  const confirm = page.getByRole("button", {
    name: "Yes, these terms are right",
    exact: true,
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
  await page.getByRole("button", { name: "Reset local rehearsal" }).click();
  await expect(first).toBeDisabled();
  await page
    .getByRole("button", { name: "No, I don’t want to proceed", exact: true })
    .click();
  await expect(
    page.getByText(/Current renewal at ₹38,900 remains the fallback/),
  ).toBeVisible();
  expect(external).toEqual([]);
});

test("English is the default; the senior participant must opt into Hindi", async ({
  page,
}) => {
  await page.goto("/conversation");
  await expect(
    page.getByRole("heading", { name: "Let’s talk it through, Kamla." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "English", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Haan, terms dobara sunaaiye" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Hindi (opt in)", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Kamla, pehle baat kar lete hain." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Haan, terms dobara sunaaiye" }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Bonus transfer abhi clear nahi hai" })
    .click();
  await page
    .getByRole("button", { name: "Final premium abhi verify nahi hua" })
    .click();
  await page.getByRole("button", { name: "Kamla", exact: true }).click();
  await page
    .getByRole("button", { name: "Haan, terms dobara sunaaiye" })
    .click();
  await page
    .getByRole("button", { name: "Haan, sahi hai", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Payment paused");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "English", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});
