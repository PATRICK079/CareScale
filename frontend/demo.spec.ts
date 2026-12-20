import { test, expect } from "@playwright/test";
test.use({ channel: "chrome" });
test("create, submit and approve", async ({ page }) => {
  page.setDefaultTimeout(6000);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("http://127.0.0.1:3100");
  await click("Enter as agency admin");
  await click("Add centre");
  const centre = "Elm School " + Date.now();
  for (const [field, value] of Object.entries({
    name: centre,
    owner_name: "Alice",
    enrolled: "10",
    capacity: "40",
    target: "7",
  }))
    await page.locator("input[name=" + field + "]").fill(value);
  await page.locator("select[name=tier]").selectOption("Premium");
  await click("Create & assign");
  await click("Edit centre");
  await page.locator("select[name=tier]").selectOption("VIP");
  await click("Save centre");
  await expect(page.getByText(/Alice · VIP/)).toBeVisible();
  await click("Open as owner");
  await expect(page.getByText("0 / 11")).toBeVisible();
  await page.locator("summary").first().click();
  await page.locator("textarea:visible").fill("Confirmed by Alice");
  await click("Submit evidence");
  await expect(page.locator("summary")).toHaveCount(10);
  await click("Back to agency");
  await page.locator("summary").filter({ hasText: centre }).click();
  await page.locator("textarea:visible").fill("Verified");
  await click("Approve");
  await expect(page.locator("summary").filter({ hasText: centre })).toHaveCount(
    0,
  );
  await click(centre);
  await expect(page.getByText("1 / 11")).toBeVisible();
  await click("Open as owner");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("1 / 11")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("owner signs in independently", async ({ page, request }) => {
  const centres = await request.get("http://127.0.0.1:3100/api/v1/centres", {
    headers: { Authorization: "Bearer admin" },
  });
  const centre = (await centres.json()).centres[0];
  const response = await request.get(
    "http://127.0.0.1:3100/api/v1/auth/demo-owner/" + centre.id,
    { headers: { Authorization: "Bearer admin" } },
  );
  await page.goto("http://127.0.0.1:3100/owner");
  await page.getByLabel("Owner code").fill((await response.json()).code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: centre.name })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: centre.name })).toBeVisible();
  await expect(page.getByText("Back to agency")).toHaveCount(0);
  await page.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByText("Sign out").click();
  await expect(page.getByLabel("Owner code")).toBeVisible();
});
test("live two-way notifications and workspace controls", async ({
  page,
  context,
  request,
}) => {
  const base = "http://127.0.0.1:3100";
  const admin = { Authorization: "Bearer admin" };
  const name = "Brook " + Date.now();
  const response = await request.post(base + "/api/v1/centres", {
    headers: admin,
    data: {
      name,
      owner_name: "Jamie",
      capacity: 50,
      enrolled: 32,
      tier: "Standard",
      target: 4,
    },
  });
  const { id } = await response.json();
  const { code } = await (
    await request.get(base + "/api/v1/auth/demo-owner/" + id, {
      headers: admin,
    })
  ).json();
  await page.goto(base);
  await page.getByText("Enter as agency admin").click();
  await page.getByRole("button", { name, exact: true }).waitFor();
  const owner = await context.newPage();
  await owner.goto(base + "/owner");
  await owner.getByLabel("Owner code").fill(code);
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  await owner.getByRole("button", { name: "Reports" }).click();
  await expect(owner.getByText("Reports are locked")).toBeVisible();
  await owner.getByRole("button", { name: "Overview" }).click();
  await owner.getByRole("button", { name: /Notifications,/ }).click();
  await owner.getByText("Mark all read").click();
  await expect(owner.getByText("Mark all read")).toBeDisabled();
  await owner.keyboard.press("Escape");
  await owner.locator("summary").first().click();
  await owner.locator("textarea:visible").fill("Evidence for review");
  await owner.getByRole("button", { name: "Submit evidence" }).click();
  await page.getByRole("button", { name: /Notifications,/ }).click();
  await page
    .getByText("Submitted · " + name, { exact: true })
    .click({ timeout: 8500 });
  await page.locator("textarea:visible").fill("Approved by agency");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(
    owner.getByRole("button", { name: "Notifications, 1 unread" }),
  ).toBeVisible({ timeout: 8500 });
  await owner.getByRole("button", { name: /Notifications,/ }).click();
  await owner.getByText("Approved · " + name).click();
  await expect(owner.getByText("Completed · Approved by agency")).toBeVisible();
  await owner.keyboard.press("Control+k");
  await owner.getByLabel("Search workspace").fill("Onboarding");
  await owner.keyboard.press("Enter");
  await expect(owner.getByText("Onboarding checklist")).toBeVisible();
  await owner.getByRole("button", { name: "Profile", exact: true }).click();
  await owner.getByText("Appearance", { exact: true }).click();
  await owner.getByLabel("Appearance").selectOption("dark");
  await owner.getByText("Save preferences").click();
  await expect(owner.locator(".shell")).toHaveAttribute("data-theme", "dark");
});

test("growth isolation, delegated operation and owner enrollment", async ({
  page,
  context,
  request,
}) => {
  const base = "http://127.0.0.1:3100";
  const headers = { Authorization: "Bearer admin" };
  const centres = (
    await (await request.get(base + "/api/v1/centres", { headers })).json()
  ).centres;
  const id = centres.find((c: { name: string }) => c.name === "Acorn House").id;
  const { code } = await (
    await request.get(base + "/api/v1/auth/demo-owner/" + id, { headers })
  ).json();
  const parent = "Taylor " + Date.now();
  const click = (s: string) =>
    page.getByRole("button", { name: s, exact: true }).click({ timeout: 5000 });
  await page.goto(base);
  await click("Enter as agency admin");
  await click("Parent Leads");
  const filter = page.getByRole("combobox", { name: "Childcare centre" });
  await expect(filter).toHaveValue("");
  await filter.selectOption({ label: "Bright Beginnings" });
  await expect(page.getByText("View only")).toBeVisible();
  await expect(page.getByText("Add parent lead")).toHaveCount(0);
  await filter.selectOption(id);
  await click("Add parent lead");
  await page.getByLabel("Parent name").fill(parent);
  await page
    .getByLabel("Email", { exact: true })
    .fill("test" + Date.now() + "@example.org");
  await click("Save record");
  await expect(
    page.locator("summary").filter({ hasText: parent }),
  ).toBeVisible();
  await click("Agency Acquisition");
  await expect(page.getByText(/Oak Street Nursery/)).toBeVisible();
  await expect(page.getByText(parent)).toHaveCount(0);
  await click("Enrollments");
  await filter.selectOption(id);
  const owner = await context.newPage();
  owner.setDefaultTimeout(5000);
  await owner.goto(base + "/owner");
  await owner.getByLabel("Owner code").fill(code);
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    owner.getByRole("heading", { name: "Acorn House" }),
  ).toBeVisible();
  await expect(owner.getByText("Agency Acquisition")).toHaveCount(0);
  await owner
    .getByRole("button", { name: "Parent Leads", exact: true })
    .click();
  await expect(
    owner.getByRole("combobox", { name: "Childcare centre" }),
  ).toHaveCount(0);
  const card = owner.locator("details").filter({ hasText: parent });
  await card.locator("summary").click();
  await card.getByText("Enroll", { exact: true }).click();
  await card.getByLabel("Program").fill("Preschool");
  await card.getByLabel("Start date").fill("2030-05-01");
  await card.getByLabel("Monthly revenue").fill("450");
  owner.once("dialog", (d) => d.accept());
  await card.getByRole("button", { name: "Save record" }).last().click();
  await expect(page.getByText(parent, { exact: false })).toBeVisible({
    timeout: 8000,
  });
  await filter.selectOption({ label: "Bright Beginnings" });
  await expect(page.getByText(parent, { exact: false })).toHaveCount(0);
  await click("Tours & Appointments");
  await expect(page.getByText(/Tour date/)).toBeVisible();
  await click("Conversations");
  await expect(page.getByText("Conversation history")).toBeVisible();
  await click("Campaigns");
  await expect(page.getByText("No matching campaigns.")).toBeVisible();
  await expect(page.getByText(/Bright Beginnings open day/)).toHaveCount(0);
  await filter.selectOption(id);
  await expect(
    page
      .locator(".campaign-row > summary")
      .getByText("Acorn House open day", { exact: true }),
  ).toBeVisible();
});

test("membership plan changes apply to a signed-in owner", async ({
  page,
  context,
  request,
}) => {
  page.setDefaultTimeout(6000);
  const base = "http://127.0.0.1:3100";
  const headers = { Authorization: "Bearer admin" };
  const name = "Hazel " + Date.now();
  const plan = "Flexible " + Date.now();
  const created = await request.post(base + "/api/v1/centres", {
    headers,
    data: {
      name,
      owner_name: "Mia",
      tier: "Standard",
      capacity: 60,
      enrolled: 23,
      target: 7,
    },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json();
  const access = await request.get(base + "/api/v1/auth/demo-owner/" + id, {
    headers,
  });
  expect(access.ok()).toBeTruthy();
  const { code } = await access.json();
  const owner = await context.newPage();
  owner.setDefaultTimeout(6000);
  await owner.goto(base + "/owner");
  await owner.getByLabel("Owner code").fill(code);
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  await owner.getByRole("button", { name: /Reports/ }).click();
  await expect(owner.getByText("Reports are locked")).toBeVisible();
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto(base);
  await click("Enter as agency admin");
  await click("Memberships");
  await click("Plans");
  await click("New plan");
  await page.getByLabel("Plan name").first().fill(plan);
  await page.getByLabel("Accountability reports").first().check();
  await click("Create plan");
  await expect(page.locator("summary").filter({ hasText: plan })).toBeVisible();
  await click("Clients");
  await page.getByPlaceholder("Search centres or plans").fill(name);
  await page.locator("summary").filter({ hasText: name }).click();
  const editor = page.locator(".membership details[open]");
  await editor.locator("[name=tier]").selectOption(plan);
  page.on("dialog", (dialog) => dialog.accept());
  await click("Save membership");
  await expect(owner.getByText("Task accountability")).toBeVisible({
    timeout: 8000,
  });
  await editor.locator("[name=status]").selectOption("suspended");
  await click("Save membership");
  await expect(owner.getByText("Membership suspended")).toBeVisible({
    timeout: 8000,
  });
  await editor.locator("[name=status]").selectOption("active");
  await click("Save membership");
  await expect(owner.getByText("Task accountability")).toBeVisible({
    timeout: 8000,
  });
  await click("History");
  await expect(
    page.locator("summary").filter({ hasText: name }).first(),
  ).toBeVisible();
});

test("teammate accepts an invitation and submits recurring task evidence", async ({
  page,
  context,
}) => {
  const base = "http://127.0.0.1:3100";
  const name = "Taylor " + Date.now(),
    email = "team" + Date.now() + "@example.org",
    task = "Facility check " + Date.now();
  const click = (label: string) =>
    page.getByRole("button", { name: label, exact: true }).click();
  page.setDefaultTimeout(6500);
  await page.goto(base);
  await click("Enter as agency admin");
  await click("Team Management");
  await click("Invite member");
  await page.getByPlaceholder("Verified email").fill(email);
  await click("Create invitation code");
  const code = await page.getByTestId("invite-code").innerText();
  await click("Close");
  const staff = await context.newPage();
  staff.setDefaultTimeout(6500);
  await staff.goto(base + "/owner");
  await staff.getByText("Accept a demo invitation").click();
  await staff.getByPlaceholder("Display name").fill(name);
  await staff.getByPlaceholder("Invited email").fill(email);
  await staff.getByPlaceholder("Invitation code").fill(code);
  await staff.getByText("Join team", { exact: true }).click();
  const token = (await staff.getByRole("status").innerText()).split(" · ")[1];
  await staff.getByLabel("Owner code").fill(token);
  await staff.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    staff.getByRole("heading", { name: "Acorn House" }),
  ).toBeVisible();
  await expect(page.getByText(name, { exact: true })).toBeVisible({
    timeout: 8000,
  });
  await click("Growth Action Plans");
  await click("New task");
  const form = page.getByRole("dialog", { name: "New task" });
  await form.getByLabel("Task title").fill(task);
  await form
    .locator("select[name=assignee]")
    .selectOption({ label: name + " · staff" });
  await form.getByLabel("Due date").fill("2030-01-01");
  await form.locator("[name=cadence]").selectOption("Weekly");
  await click("Save task");
  const row = staff.locator("details").filter({ hasText: task });
  await row.locator("summary").click({ timeout: 8000 });
  await row.locator("input[type=file]").setInputFiles({
    name: "review.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF"),
  });
  await row.getByText("Submit file for review").click();
  await expect(row).toHaveCount(0);
  await click("Overview");
  const review = page.locator("details").filter({ hasText: task });
  await review.locator("summary").click({ timeout: 8000 });
  const download = page.waitForEvent("download");
  await review.getByText("review.pdf", { exact: true }).click();
  expect((await download).suggestedFilename()).toBe("review.pdf");
  await review.locator("textarea").fill("Accepted");
  await review.getByText("Approve", { exact: true }).click();
  await expect(row.locator("summary").getByText(/2030-01-08/)).toBeVisible({
    timeout: 8000,
  });
});

test("branding, campaign returns, analytics and report downloads", async ({
  page,
}) => {
  page.setDefaultTimeout(7000);
  const click = (label: string) =>
    page.getByRole("button", { name: label, exact: true }).click();
  await page.goto("http://127.0.0.1:3100");
  await click("Enter as agency admin");
  await click("Settings");
  const brand = "Academy " + Date.now();
  await page.getByLabel("Brand name").fill(brand);
  await page.locator("select[name=accent]").selectOption("Ocean");
  await click("Save branding");
  await expect(page.locator(".brand")).toHaveText(brand);
  await click("Campaigns");
  const card = page
    .locator("details")
    .filter({ hasText: "Acorn House open day" });
  await card.locator("summary").click();
  await card.locator('select[name="status"]').selectOption("Paused");
  await card.getByLabel("Budget").fill("600");
  await card.getByLabel("Total spend").fill("200");
  await card.getByLabel("Attributed contribution before ad spend").fill("350");
  await card.getByText("Save record").click();
  await expect(card.locator("summary")).toContainText("75%");
  await click("Analytics");
  await expect(page.locator(".chart svg").first()).toBeVisible();
  const report = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download CSV · growth-/ }).click();
  expect((await report).suggestedFilename()).toMatch(/^growth-/);
  await page.getByLabel("From", { exact: true }).fill("2099-01-01");
  await expect(page.getByText("Select a valid date range.")).toBeVisible();
  await click("Reports");
  const tasks = page.waitForEvent("download");
  await click("Download CSV · task-accountability");
  expect((await tasks).suggestedFilename()).toBe("task-accountability.csv");
});

test("automation settings and webhook lifecycle", async ({ page }) => {
  page.setDefaultTimeout(8000);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("http://127.0.0.1:3100");
  await click("Enter as agency admin");
  await click("Automations");
  await page
    .locator(".ops select")
    .first()
    .selectOption({ label: "Acorn House" });
  await page.getByText("New parent inquiry · Off").click();
  await page.locator(".ops details[open] input[type=checkbox]").check();
  await page.locator(".ops details[open] button").click();
  await expect(page.getByText("New parent inquiry · Enabled")).toBeVisible();
  await click("Integrations");
  await page
    .locator(".ops select")
    .first()
    .selectOption({ label: "Acorn House" });
  await page.getByText("Lead webhook · Disconnected").click();
  await click("Create webhook");
  await expect(
    page.getByText("Signing key issued", { exact: false }),
  ).toBeVisible();
  await click("Hide key");
  page.on("dialog", (dialog) => dialog.accept());
  await click("Disconnect");
  await expect(page.getByText("Lead webhook · Disconnected")).toBeVisible();
});

test("parent inbox live SMS, manual takeover, tour and failure", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(55000);
  const base = "http://127.0.0.1:3100",
    headers = { Authorization: "Bearer admin" };
  const { centres } = await (
    await request.get(base + "/api/v1/centres", { headers })
  ).json();
  const centre = centres.find(
    (c: { name: string }) => c.name === "Acorn House",
  ).id;
  const { code } = await (
    await request.get(base + "/api/v1/auth/demo-owner/" + centre, { headers })
  ).json();
  const name = "Casey " + Date.now();
  const res = await request.post(base + "/api/v1/leads", {
    headers,
    data: {
      name,
      centre,
      email: "casey" + Date.now() + "@example.org",
      source: "Website",
      phone: "+120255501" + String(Date.now() % 100).padStart(2, "0"),
      program: "Preschool",
    },
  });
  expect(res.ok()).toBeTruthy();
  const owner = await context.newPage();
  await page.goto(base);
  await page.getByText("Enter as agency admin").click();
  await owner.goto(base + "/owner");
  await owner.getByLabel("Owner code").fill(code);
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  for (const p of [page, owner]) {
    p.setDefaultTimeout(8000);
    await p.getByRole("button", { name: "Conversations", exact: true }).click();
    await p.getByLabel("Search parents or messages").fill(name);
    await p.locator(".msglist button").filter({ hasText: name }).click();
  }
  await page.getByLabel("Message action").selectOption("Simulate parent");
  await page.getByLabel("Message body").fill("Could we visit on Tuesday?");
  await page.getByText("Receive demo reply", { exact: true }).click();
  await expect(owner.locator(".timeline")).toContainText("Could we visit", {
    timeout: 8500,
  });
  await owner.getByRole("button", { name: /Notifications,/ }).click();
  await owner
    .locator(".notice button")
    .filter({ hasText: "Demo SMS received" })
    .first()
    .click();
  await expect(owner.locator(".talk > .msgbar h2")).toHaveText(name);
  await expect(owner.getByRole("dialog")).toHaveCount(0);
  await owner.locator(".talk").getByText("Mark read", { exact: true }).click();
  await expect(
    owner.locator(".msglist button").filter({ hasText: name }),
  ).not.toContainText("unread");
  await owner.getByText("Take over", { exact: true }).click();
  await expect(
    owner.getByText("Human takeover", { exact: true }),
  ).toBeVisible();
  await owner.getByRole("checkbox", { name: "SMS", exact: true }).check();
  await owner.getByLabel("Consent evidence").fill("Fictional inquiry form");
  await owner.getByText("Save consent", { exact: true }).click();
  await owner.getByLabel("Message body").fill("Yes, Tuesday is open.");
  await owner.getByText("Send demo SMS", { exact: true }).click();
  await expect(page.locator(".timeline")).toContainText("Tuesday is open", {
    timeout: 8500,
  });
  await owner.getByText(/Facility tours \(/).click();
  await owner
    .getByLabel("Tour date (your local time)")
    .fill("2032-05-11T10:30");
  await owner.getByText("Schedule tour", { exact: true }).click();
  await expect(owner.locator(".parentinfo")).toContainText("Scheduled");
  await owner.setViewportSize({ width: 390, height: 844 });
  await owner.getByLabel("Simulate failure").check();
  await owner.getByLabel("Message body").fill("Failure example");
  await owner.getByText("Send demo SMS", { exact: true }).click();
  await expect(owner.locator(".timeline")).toContainText("Failed");
  expect(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
  await owner.getByRole("button", { name: "Inbox", exact: true }).click();
  await expect(owner.locator(".msglist")).toBeVisible();
});

test("owner communication workflows, consent and automated welcome", async ({
  page,
  request,
}) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(9000);
  const base = "http://127.0.0.1:3100",
    headers = { Authorization: "Bearer admin" };
  const { centres } = await (
    await request.get(base + "/api/v1/centres", { headers })
  ).json();
  const id = centres.find((c: { name: string }) => c.name === "Acorn House").id;
  const { code } = await (
    await request.get(base + "/api/v1/auth/demo-owner/" + id, { headers })
  ).json();
  await page.goto(base + "/owner");
  await page.getByLabel("Owner code").fill(code);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Sign in");
  await click("Automations");
  for (const label of [
    "New parent welcome",
    "Unresponsive parent follow-up",
    "Tour confirmation",
    "Tour reminder",
  ]) {
    const row = page
      .locator(".flows details")
      .filter({ hasText: label })
      .first();
    await row.locator("summary").click();
    await row.getByRole("checkbox", { name: "Enabled" }).check();
    if (label === "New parent welcome")
      await row
        .getByLabel("Message content")
        .fill("Welcome #parent_first_name# to #daycare_name#!");
    await row.getByRole("button", { name: "Save workflow" }).click();
    await expect(row.locator("summary")).toContainText("Owner managed");
  }
  await click("Conversations");
  await page.getByLabel("Include fictional SMS consent").check();
  page.once("dialog", (d) => d.accept());
  await click("Add demo parent");
  await page
    .locator(".msglist button")
    .filter({ hasText: "Demo Casey" })
    .first()
    .click();
  await expect(page.locator(".timeline")).toContainText(
    "Welcome Demo to Acorn House!",
    { timeout: 15000 },
  );
  await page
    .getByLabel("Message template")
    .selectOption({ label: "Parent qualification" });
  await expect(page.getByLabel("Message body")).toHaveValue(/age group/);
  await page.getByLabel("Message action").selectOption("Simulate parent");
  await page.getByLabel("Message body").fill("Can we visit?");
  await click("Receive demo reply");
  await expect(page.locator(".timeline")).toContainText("Can we visit?");
  await page.getByText(/Facility tours \(/).click();
  await page.getByLabel("Tour date (your local time)").fill("2034-08-02T09:30");
  await click("Schedule tour");
  await expect(page.locator(".timeline")).toContainText(
    "Your tour of Acorn House",
    { timeout: 15000 },
  );
  await click("Automations");
  await click("Scheduled & history");
  await expect(
    page
      .locator(".flows .op-row")
      .filter({ hasText: "Unresponsive parent follow-up" }),
  ).toContainText("Parent replied");
  await expect(
    page.locator(".flows .op-row").filter({ hasText: "Tour reminder" }),
  ).toContainText("Scheduled");
});

test("Enrollment Copilot drafts need review and stay centre scoped", async ({
  page,
  request,
}) => {
  test.setTimeout(40000);
  page.setDefaultTimeout(8000);
  const base = "http://127.0.0.1:3100",
    headers = { Authorization: "Bearer admin" };
  const { centres } = await (
    await request.get(base + "/api/v1/centres", { headers })
  ).json();
  const centre = centres.find(
    (c: { name: string }) => c.name === "Little Oaks",
  ).id;
  const { code } = await (
    await request.get(base + "/api/v1/auth/demo-owner/" + centre, { headers })
  ).json();
  const name = "Mika " + Date.now();
  const res = await request.post(base + "/api/v1/leads", {
    headers,
    data: {
      centre,
      name,
      email: "mika" + Date.now() + "@example.org",
      source: "Test",
      email_consent: true,
      evidence: "Fictional form",
    },
  });
  expect(res.ok()).toBeTruthy();
  const { id } = await res.json();
  expect(
    (
      await request.post(base + "/api/v1/inbox/messages", {
        headers,
        data: {
          centre,
          lead: id,
          direction: "Inbound",
          event_id: crypto.randomUUID(),
          channel: "Email",
          body: "What is your tuition?",
        },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto(base + "/owner");
  await page.getByLabel("Owner code").fill(code);
  const click = (s: string) =>
    page.getByRole("button", { name: s, exact: true }).click();
  await click("Sign in");
  await click("AI Assistant");
  await click("Assistant settings");
  await page.getByLabel("Operating mode").selectOption("Copilot");
  await page
    .getByLabel("Pricing and fees")
    .fill("Demo tuition is 450 per month.");
  await page.getByLabel("I checked these details with the centre.").check();
  await click("Save assistant");
  await expect(page.getByText(/Verified by a workspace manager/)).toBeVisible();
  await click("Open Conversations →");
  await page.getByLabel("Search parents or messages").fill(name);
  await page.locator(".msglist button").filter({ hasText: name }).click();
  await click("Draft with Copilot");
  await expect(page.getByLabel("Suggested reply")).toHaveValue(/450 per month/);
  await expect(page.locator(".timeline .Outbound")).toHaveCount(0);
  await page.getByLabel("Suggested reply").fill("Reviewed reply to Mika");
  await click("Approve & send demo Email");
  await expect(page.locator(".timeline .Outbound")).toContainText(
    "Reviewed reply to Mika",
  );
  await expect(page.locator(".timeline .Outbound")).toContainText(
    "Staff approved",
  );
  await page.goto(base);
  await click("Enter as agency admin");
  await click("AI Assistants");
  await page
    .getByRole("combobox", { name: "Childcare centre", exact: true })
    .selectOption(centre);
  await expect(page.locator(".pilot")).toContainText(name);
  await expect(page.locator(".pilot .sectionstats")).toContainText("1 / 100");
  await page
    .getByRole("combobox", { name: "Childcare centre", exact: true })
    .selectOption({ label: "Bright Beginnings" });
  await expect(page.locator(".pilot")).toContainText("active plan");
  await expect(page.locator(".pilot")).not.toContainText(name);
});

test("CareScale location settings, switching and agency withdrawal", async ({
  page,
  request,
}) => {
  const base = "http://127.0.0.1:3100",
    headers = { Authorization: "Bearer admin" };
  const name = "Maple " + Date.now(),
    other = "West " + Date.now();
  const { id } = await (
    await request.post(base + "/api/v1/centres", {
      headers,
      data: {
        name,
        owner_name: "Alex",
        capacity: 12,
        enrolled: 1,
        tier: "Premium",
        target: 3,
      },
    })
  ).json();
  const { code } = await (
    await request.get(base + "/api/v1/auth/demo-owner/" + id, { headers })
  ).json();
  await page.goto(base + "/owner");
  await page.getByLabel("Owner code").fill(code);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 7500 });
  await click("Sign in");
  await click("Settings");
  const form = page.locator("form").filter({ hasText: "Add location" });
  await form.locator('[name="name"]').fill(other);
  await form.locator('[name="capacity"]').fill("20");
  const zone = form.getByRole("combobox", { name: /^Time zone/ });
  await zone.fill("London");
  await zone.press("Enter");
  await click("Add location");
  await expect(page.getByText("Changes saved")).toBeVisible();
  await click("Switch Workspace");
  await click(other);
  await expect(
    page.getByRole("heading", { name: other, exact: true }),
  ).toBeVisible();
  await click("Settings");
  await expect(
    page.getByText("Independent location", { exact: true }),
  ).toBeVisible();
  const pickSetting = async (name: string, query: string) => {
    const el = page.getByRole("combobox", { name });
    await el.fill(query);
    await el.press("Enter");
  };
  await pickSetting("Currency", "GBP");
  await page.locator('input[name="language"]').fill("en-GB");
  await click("Business address");
  await pickSetting("Country", "United Kingdom");
  await page.locator('input[name="city"]').fill("London");
  await click("Operating hours");
  await page.locator('input[name="Mon"]').fill("07:00-17:00");
  await click("Save location");
  await expect(page.getByText("Changes saved")).toBeVisible();
  await click("Switch Workspace");
  await click(name);
  await click("Settings");
  await click("Permissions");
  page.once("dialog", (dialog) => dialog.accept());
  await click("Disconnect agency");
  await expect(
    page.getByText("Independent location", { exact: true }),
  ).toBeVisible();
  const records = await (
    await request.get(base + "/api/v1/centres", { headers })
  ).json();
  expect(records.centres.map((r: { name: string }) => r.name)).not.toContain(
    name,
  );
  expect(records.centres.map((r: { name: string }) => r.name)).not.toContain(
    other,
  );
});

test("Independent owner grants and revokes a representative workspace", async ({
  page,
  context,
  request,
}) => {
  const base = "http://127.0.0.1:3100";
  const agency = await (
    await request.get(base + "/api/v1/centres", {
      headers: { Authorization: "Bearer admin" },
    })
  ).json();
  await page.goto(base + "/owner");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 8000 });
  await click("Explore independent owner demo");
  await click("Settings");
  await click("Permissions");
  await page.getByLabel("Agency name", { exact: true }).fill(agency.agency);
  await page.getByLabel("Agency representative ID").fill(agency.user_id);
  page.once("dialog", (d) => d.accept());
  await click("Connect agency");
  await expect(
    page.getByText("Connected to " + agency.agency, { exact: true }),
  ).toBeVisible();
  const admin = await context.newPage();
  admin.setDefaultTimeout(8000);
  await admin.goto(base);
  const manage = (name: string) =>
    admin.getByRole("button", { name, exact: true }).click();
  await manage("Enter as agency admin");
  await manage("Switch Workspace");
  await manage("Willow Park Nursery · Partner");
  await expect(
    admin.getByRole("heading", { name: "Willow Park Nursery", exact: true }),
  ).toBeVisible();
  await manage("Switch Workspace");
  await manage("Return to agency");
  page.once("dialog", (d) => d.accept());
  await click("Disconnect agency");
  await expect(
    page.getByText("Independent location", { exact: true }),
  ).toBeVisible();
  await admin.reload();
  await manage("Enter as agency admin");
  await manage("Switch Workspace");
  await expect(
    admin.getByRole("button", { name: "Willow Park Nursery · Partner" }),
  ).toHaveCount(0);
});
