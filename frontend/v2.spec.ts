import { test, expect } from "@playwright/test";
test.use({
  channel: "chrome",
  baseURL: process.env.CARE_TEST_ORIGIN || "http://127.0.0.1:3100",
});
test("demo intake keeps the draft and confirms only a request", async ({
  page,
}) => {
  await page.goto("/book-demo");
  for (const [name, value] of Object.entries({
    name: "Example",
    email: "demo@example.org",
    business: "Example Nursery",
    size: "One",
  }))
    await page.locator('[name="' + name + '"]').fill(value);
  await page.getByText("Choose a time", { exact: true }).click();
  await page.locator('[name="preferred"]').fill("2099-01-15T11:30");
  await page.getByText("Review request", { exact: true }).click();
  await page.getByText("Back", { exact: true }).click();
  await expect(page.locator('[name="preferred"]')).toHaveValue(
    "2099-01-15T11:30",
  );
  await page.getByText("Review request", { exact: true }).click();
  await page.getByRole("checkbox").check();
  await page.getByText("Confirm demo request").click();
  await expect(
    page.getByRole("heading", { name: "Demo request received" }),
  ).toBeVisible();
});
for (const owner of [true, false])
  test("setup preview " + (owner ? "owner" : "agency"), async ({ page }) => {
    await page.goto("/onboarding");
    await page
      .getByRole("radio")
      .nth(owner ? 0 : 1)
      .check();
    const next = () =>
      page.getByRole("button", { name: "Continue", exact: true }).click();
    await next();
    await page.getByLabel(/Country code/).fill("US");
    for (const [name, value] of Object.entries({
      contact: "Morgan",
      email: "demo@example.org",
      name: "Example",
      ...(owner
        ? { street: "1 Road", city: "Chicago", region: "IL", postal: "60601" }
        : {}),
    }))
      await page.locator('[name="' + name + '"]').fill(value);
    await next();
    await next();
    await page.getByText("Continue without connecting").click();
    await expect(page.getByText("Example", { exact: true })).toBeVisible();
    await page.getByText("Finish preview").click();
    await expect(page.getByText("Setup preview complete")).toBeVisible();
  });
test("public pages and authorised dashboards fit small screens", async ({
  page,
}) => {
  test.setTimeout(90000);
  const fit = async (label: string) => {
    for (const width of [1440, 850, 390, 320]) {
      await page.setViewportSize({
        width,
        height: width === 1440 ? 1000 : 844,
      });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      if (process.env.CARE_SHOTS && [1440, 390].includes(width))
        await page.screenshot({
          path: process.env.CARE_SHOTS + "/" + label + width + ".png",
        });
      expect
        .soft(
          await page.evaluate(() => document.documentElement.scrollWidth),
          label + " " + width,
        )
        .toBeLessThanOrEqual(width);
    }
  };
  for (const route of [
    "",
    "pricing",
    "solutions",
    "book-demo",
    "sign-in",
    "sign-up",
    "onboarding",
    "owner",
  ]) {
    await page.goto("/" + route);
    await fit(route || "home");
  }
  await page.getByText("Explore independent owner demo").click();
  await expect(page.getByText("Recent enquiries")).toBeVisible();
  await fit("dashboard-owner");
  const menu = page.getByLabel("Toggle sidebar");
  await menu.click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await page.goto("/");
  await page.getByText("Enter as agency admin").click();
  await expect(page.getByText("Recent prospects")).toBeVisible();
  await fit("dashboard-agency");
});
