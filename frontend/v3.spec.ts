import { expect, test } from "@playwright/test";
test.use({
  channel: "chrome",
  baseURL: process.env.CARE_TEST_ORIGIN || "http://127.0.0.1:3100",
});
test("workspace intent is bounded and keyboard selectable", async ({
  page,
}) => {
  await page.goto("/sign-up?role=admin");
  const radios = page.getByRole("radio");
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await radios.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(radios.last()).toBeChecked();
  await page.goto("/sign-up?role=care");
  await expect(radios.first()).toBeChecked();
  await page.goto("/sign-up?role=agency");
  await expect(radios.last()).toBeChecked();
});
for (const width of [1440, 850, 390, 320]) {
  test("agency workspace interactions at " + width, async ({ page }) => {
    test.setTimeout(75000);
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true }).first();
    const capture = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => true));
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        name,
      ).toBeLessThanOrEqual(width);
      if (process.env.CARE_SHOTS && [390, 1440].includes(width))
        await page.screenshot({
          path: process.env.CARE_SHOTS + "/" + name + "-" + width + ".png",
          animations: "disabled",
        });
    };
    const go = async (name: string) => {
      const menu = page.locator("aside nav");
      if (!(await menu.isVisible())) await btn("Toggle sidebar").click();
      await menu.getByRole("button", { name, exact: true }).click();
    };
    await page.goto("/");
    await btn("Enter as agency admin").click();
    await btn("Toggle sidebar").waitFor();
    await go("Parent Leads");
    const search = page.getByRole("searchbox", { name: "Search records" });
    await search.fill("no-match-v3-123456");
    await expect(page.getByText("No leads match these filters.")).toBeVisible();
    await search.clear();
    await btn("Pipeline").click();
    await expect(page.locator(".pipeline")).toBeVisible();
    await btn("List").click();
    const row = page.locator("td .sheet summary").first();
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await capture("lead-sheet");
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
    await go("Campaigns");
    await btn("Add campaign").click();
    const form = page.locator("form.campaign-plan:visible").first();
    await form.getByLabel("Campaign name").fill("Autumn open day");
    await form.getByLabel("Lifetime budget").fill("300");
    await form.getByLabel("Total spend").fill("60");
    await expect(form.locator("output")).toContainText("Remaining 240.00");
    await form.evaluate((el) => el.scrollIntoView());
    await capture("campaign-budget");
    await go("Conversations");
    await page.locator(".msglist button").first().click();
    const thread = page.locator(".talk");
    await expect(thread).toBeVisible();
    await thread.evaluate((el) => el.scrollIntoView());
    await capture("conversation-thread");
    if (await btn("View details").isVisible()) {
      await btn("View details").click();
      await expect(thread).toBeHidden();
      await capture("conversation-details");
      await btn("Back to conversation").click();
      await expect(thread).toBeVisible();
    } else {
      await expect(page.locator(".parentinfo")).toBeVisible();
      await capture("conversation-details");
    }
    await go("Documents");
    await page.getByPlaceholder("Search files").fill("no-match-v3");
    await expect(page.getByText("No matching files.")).toBeVisible();
    await capture("documents-empty");
    await go("Team Management");
    await btn("Invite member").click();
    await expect(page.getByRole("dialog", { name: "Invite" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(btn("Invite member")).toBeFocused();
    await page.getByRole("button", { name: /Notifications,/ }).click();
    const select = page.getByLabel("Notification filter");
    for (const value of ["Unread", "Read", ""]) {
      await select.selectOption(value);
      await expect(select).toHaveValue(value);
    }
    await page.keyboard.press("Escape");
    await go("Enrollments");
    await btn("Applications").click();
    await expect(page.getByLabel("Application status")).toBeVisible();
    await btn("Register").click();
    await expect(page.getByText("Enrollment register")).toBeVisible();
  });
}
