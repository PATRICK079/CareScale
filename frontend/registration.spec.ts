import { test, expect } from "@playwright/test";
const fixture = process.env.CARE_IDENTITY_FIXTURE === "1";
test.use({
  channel: "chrome",
  baseURL: process.env.CARE_TEST_ORIGIN || "http://127.0.0.1:3100",
});
for (const mobile of [false, true])
  for (const owner of [true, false]) {
    const role = owner ? "care" : "agency";
    test(
      "registration " + role + (mobile ? " mobile" : " desktop"),
      async ({ page }) => {
        test.setTimeout(90000);
        await page.setViewportSize(
          mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        );
        const button = (name: string) =>
          page.getByRole("button", { name, exact: true });
        const shot = async (name: string) => {
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(mobile ? 390 : 1440);
          if (process.env.CARE_SHOTS)
            await page.screenshot({
              path:
                process.env.CARE_SHOTS +
                "/" +
                name +
                "-" +
                role +
                (mobile ? "-mobile" : "-desktop") +
                ".png",
              fullPage: true,
            });
        };
        await page.goto("/");
        await page
          .getByRole("link", { name: "Get started", exact: true })
          .first()
          .click();
        await expect(button("Continue")).toBeDisabled();
        const radio = page.getByRole("radio", {
          name: owner
            ? /I own a childcare business/
            : /I run a marketing agency/,
        });
        await radio.check();
        await expect(radio).toBeChecked();
        await shot("choice");
        await button("Continue").click();
        if (fixture) {
          await button("Test verification").click();
          await button("Verify test identity").click();
        }
        await expect(
          page.getByRole("heading", {
            name: owner ? /childcare profile/ : /agency profile/,
          }),
        ).toBeVisible({ timeout: 20000 });
        const select = async (label: string, query: string, choice: RegExp) => {
          const input = page.getByRole("combobox", { name: new RegExp(label) });
          await input.fill(query);
          await page.getByRole("option", { name: choice }).click();
        };
        await select("Country", "United States", /^United States$/);
        await select("Time zone", "Chicago", /Chicago/);
        await select("Currency", "US Dollar", /US Dollar \(USD\)/);
        if (owner) await select("State", "Illinois", /^Illinois$/);
        await page.locator('input[type="tel"]').fill("312 555 0123");
        await shot("profile");
        for (const [name, value] of Object.entries({
          contact: "Morgan",
          email: "demo@example.org",
          name: "Example",
          ...(owner
            ? {
                street: "1 Road",
                city: "Chicago",
                postal: "60601",
              }
            : {}),
        }))
          await page.locator('[name="' + name + '"]').fill(value);
        await button("Continue").click();
        await expect(
          page.getByText("What are your growth goals?"),
        ).toBeVisible();
        if (fixture) {
          await page.reload();
          await expect(
            page.getByText("What are your growth goals?"),
          ).toBeVisible();
        }
        await button("Back").click();
        await expect(page.locator('[name="name"]')).toHaveValue("Example");
        await button("Continue").click();
        await page
          .locator(owner ? '[name="capacity"]' : '[name="clients"]')
          .fill("20");
        if (owner) {
          await page.locator(".cs-bands summary").click();
          for (const name of ["0–5 years", "6–10 years"])
            await page.getByRole("checkbox", { name }).check();
        }
        await select(
          "Primary growth goal",
          owner ? "Book more tours" : "Acquire childcare clients",
          owner ? /Book more tours/ : /Acquire childcare clients/,
        );
        await shot("goals");
        await button("Review workspace").click();
        await expect(page.getByText("Example", { exact: true })).toBeVisible();
        await expect(
          page.getByText("Chicago · America", { exact: true }),
        ).toBeVisible();
        if (fixture) await page.reload();
        if (owner)
          await expect(page.getByText("0–5 years, 6–10 years")).toBeVisible();
        await expect(page.getByText("+1 312 555 0123")).toBeVisible();
        await shot("review");
        if (fixture) {
          await page.getByRole("checkbox").check();
          const created = page.waitForResponse((r) =>
            r.url().endsWith("/api/v1/setup/complete"),
          );
          await button("Create workspace").click();
          expect((await created).ok()).toBeTruthy();
          await expect(page.getByText("Your workspace is ready")).toBeVisible({
            timeout: 15000,
          });
          await shot("welcome");
          const data = await page.evaluate(async () =>
            (
              await fetch("/api/v1/centres", {
                headers: {
                  Authorization: "Bearer " + sessionStorage.getItem("identity"),
                },
              })
            ).json(),
          );
          expect(data.role).toBe(owner ? "owner" : "admin");
          expect(data.centres).toHaveLength(owner ? 1 : 0);
          if (owner) {
            expect(data.centres[0].location.street).toBe("1 Road");
            expect(data.centres[0].location.program).toBe(
              "0–5 years | 6–10 years",
            );
            expect(data.centres[0].location.phone).toBe("+13125550123");
          }
        } else {
          await button("Finish preview").click();
          await expect(page.getByText("Setup preview complete")).toBeVisible();
        }
      },
    );
  }
