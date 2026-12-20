import { test, expect } from "@playwright/test";
test.use({
  channel: "chrome",
  baseURL: process.env.CARE_TEST_ORIGIN || "http://127.0.0.1:3100",
});
for (const width of [1440, 390]) {
  test(
    "dependent address, phone and programmes at " + width,
    async ({ page }) => {
      test.setTimeout(60000);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await page.goto("/onboarding?role=care");
      const combo = (name: RegExp) => page.getByRole("combobox", { name });
      const pick = async (name: RegExp, query: string) => {
        const el = combo(name);
        await el.fill(query);
        await el.press("Enter");
      };
      const field = (name: string) => page.locator('[name="' + name + '"]');
      const shot = async (name: string) => {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        if (process.env.CARE31_SHOTS)
          await page.screenshot({
            path: process.env.CARE31_SHOTS + "/" + name + "-" + width + ".png",
            fullPage: true,
          });
      };
      const country = /^Country/;
      await expect(combo(country)).toHaveValue("");
      await pick(country, "Nigeria");
      await expect(field("currency")).toHaveValue("NGN");
      await expect(field("zone")).toHaveValue("Africa/Lagos");
      await expect(combo(/Calling code/)).toHaveValue(/234/);
      await combo(/^State/).click();
      await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(
        37,
      );
      await expect(
        page.getByRole("option", { name: "FCT (Abuja)" }),
      ).toBeVisible();
      await shot("states");
      await pick(/^State/, "Lagos");
      await field("street").fill("1 Example Road");
      page.once("dialog", (d) => d.dismiss());
      await pick(country, "Canada");
      await expect(field("country")).toHaveValue("NG");
      page.once("dialog", (d) => d.accept());
      await pick(country, "Canada");
      await expect(field("street")).toHaveValue("");
      await expect(field("region")).toHaveValue("");
      await expect(combo(/Calling code/)).toHaveValue(/\+1$/);
      await expect(field("currency")).toHaveValue("CAD");
      await expect(field("zone")).toHaveValue("America/Toronto");
      await combo(/^Province/).click();
      await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(
        13,
      );
      await pick(/^Province/, "Ontario");
      const number = page.locator("input[type=tel]");
      await number.fill("123");
      await number.blur();
      await expect(page.locator(".cs-phone [role=alert]")).toBeVisible();
      await shot("invalid");
      await number.clear();
      await expect(field("phone")).toHaveValue("");
      await pick(/Calling code/, "Nigeria");
      await number.fill("0803 123 4567");
      await expect(field("phone")).toHaveValue("+2348031234567");
      await number.fill("+44 20 7946 0018");
      await expect(field("phone")).toHaveValue("+442079460018");
      await expect(field("country")).toHaveValue("CA");
      for (const [k, v] of Object.entries({
        name: "Example",
        contact: "Sam",
        email: "sample@example.org",
        street: "1 Example Road",
        city: "Toronto",
        postal: "M5V 2T6",
      }))
        await field(k).fill(v);
      await shot("canada");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      const open = page.locator(".cs-bands summary");
      await open.click();
      for (const text of ["6–10 years", "0–5 years"])
        await page.getByRole("checkbox", { name: text }).check();
      await shot("programmes");
      await pick(/Primary growth/, "Book more tours");
      await page.getByText("Review workspace", { exact: true }).click();
      await expect(page.getByText("0–5 years, 6–10 years")).toBeVisible();
      await shot("review");
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(field("program")).toHaveValue("0–5 years | 6–10 years");
      await page.getByRole("button", { name: "Remove 0–5 years" }).click();
      await expect(field("program")).toHaveValue("6–10 years");
    },
  );
}
test("client creation, owner profile changes and reload", async ({ page }) => {
  test.setTimeout(60000);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("/");
  await click("Enter as agency admin");
  await click("Add centre");
  const modal = page.getByRole("dialog");
  for (const [k, v] of Object.entries({
    name: "Sample Centre " + Date.now(),
    owner_name: "Alex",
    capacity: "10",
    enrolled: "1",
    target: "3",
  }))
    await modal.locator('[name="' + k + '"]').fill(v);
  await modal.getByLabel("Include a business profile").check();
  const country = modal.getByRole("combobox", { name: /^Country/ });
  await country.fill("Nigeria");
  await country.press("Enter");
  await modal.locator('[name="city"]').fill("Lagos");
  await modal.locator('[name="street"]').fill("1 Example Road");
  await modal.locator('input[type="tel"]').fill("0803 123 4567");
  await modal.locator(".cs-bands summary").click();
  await modal.getByLabel("0–5 years").check();
  await click("Create & assign");
  await click("Open as owner");
  await click("Settings");
  await expect(page.locator('input[name="program"]')).toHaveValue("0–5 years");
  await expect(page.locator('input[name="phone"]')).toHaveValue(
    "+2348031234567",
  );
  await page.locator(".cs-bands summary").click();
  await page.getByLabel("6–10 years").check();
  await click("Save location");
  await expect(page.getByText("Changes saved")).toBeVisible();
  await click("Overview");
  await click("Settings");
  await expect(page.locator('input[name="program"]')).toHaveValue(
    "0–5 years | 6–10 years",
  );
  await click("Business address");
  await expect(page.locator('input[name="country"]')).toHaveValue("NG");
  await expect(page.locator('input[name="street"]')).toHaveValue(
    "1 Example Road",
  );
});
test("local defaults stay editable, manual region and postal rules", async ({
  page,
}) => {
  await page.goto("/onboarding?role=care");
  for (const [country, zone, currency, code] of [
    ["United Kingdom", "Europe/London", "GBP", "44"],
    ["Australia", "Australia/Sydney", "AUD", "61"],
    ["United Arab Emirates", "Asia/Dubai", "AED", "971"],
  ]) {
    const select = page.getByRole("combobox", { name: /^Country/ });
    if (country !== "United Kingdom") page.once("dialog", (d) => d.accept());
    await select.fill(country);
    await select.press("Enter");
    await expect(page.locator('[name="zone"]')).toHaveValue(zone);
    await expect(page.locator('[name="currency"]')).toHaveValue(currency);
    await expect(
      page.getByRole("combobox", { name: /Calling code/ }),
    ).toHaveValue(new RegExp("\\+" + code + "$"));
  }
  await expect(page.locator('[name="postal"]')).not.toHaveAttribute("required");
  const region = page.getByRole("combobox", { name: /Emirate/ });
  await region.fill("Local district");
  await region.press("Enter");
  await expect(page.locator('[name="region"]')).toHaveValue("Local district");
});
