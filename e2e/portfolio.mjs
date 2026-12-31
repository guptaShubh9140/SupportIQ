import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const base = "http://127.0.0.1:4189";
const child = fork("scripts/demo.mjs", [], {
  cwd: fileURLToPath(new URL("../server/", import.meta.url)), execArgv: ["--import", "tsx"],
  env: { ...process.env, DEMO_PORT: "4189" }, silent: true, windowsHide: true,
});
child.stderr.pipe(process.stderr);
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Error("Demo startup timed out")), 120000);
  child.stdout.on("data", line => {
    process.stdout.write(line);
    if (String(line).includes("demo ready at " + base)) { clearTimeout(timer); resolve(); }
  });
  child.once("exit", () => { clearTimeout(timer); reject(Error("Demo stopped during startup")); });
});
const errors = [];
let browser;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const title = (page, name) => page.getByRole("heading", { name, exact: true }).first().waitFor();
const text = (page, name) => page.getByText(name, { exact: true }).first().waitFor();
const width = async (page, width) => {
  await page.setViewportSize({ width, height: 960 });
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
};
const shot = async (page, name) => {
  if (process.argv.includes("--screenshots")) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: fileURLToPath(new URL("../docs/screenshots/" + name + ".png", import.meta.url)) });
  }
};
async function open(role) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(35000);
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base);
  await title(page, "Where can I download my invoice?");
  if (role === "Workspace owner") {
    await width(page, 1440);
    await shot(page, "landing");
    for (const size of [320, 390, 768, 1024]) await width(page, size);
    await button(page, "Preview reply").click();
    await text(page, "Suggested reply");
    await button(page, "See resolution").click();
    await text(page, "Customer feedback");
    await button(page, "Start over").click();
    await width(page, 1440);
  }
  await link(page, "Try the demo").last().click();
  await button(page, role).click();
  return page;
}
try {
  await ready;
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-gpu", "--disable-background-networking"] });
  const owner = await open("Workspace owner");
  await title(owner, "Overview");
  await title(owner, "Ticket activity");
  await owner.locator("button.ticket-row").first().waitFor();
  await shot(owner, "overview");
  await link(owner, "Automations").click();
  await text(owner, "Route invoice requests");
  await button(owner, "Execution history").click();
  await text(owner, "Scheduled");
  console.log("Landing, responsive widths, owner and routing passed.");
  const subject = "Where can I download my invoice?";
  const agent = await open("Support agent");
  await title(agent, "My tickets");
  assert.equal(await link(agent, "Automations").count(), 0);
  await agent.locator("button.ticket-row").filter({ hasText: subject }).click();
  await text(agent, "Live");
  await agent.getByText(/This note is visible only to staff/).waitFor();
  await button(agent, "Suggest reply").click();
  await button(agent, "Use draft").waitFor();
  await shot(agent, "ticket");
  const customer = await open("Customer");
  await title(customer, "My requests");
  await customer.locator("a.request-link").filter({ hasText: subject }).click();
  await text(customer, "Live");
  assert.equal(await customer.getByText(/This note is visible only to staff/).count(), 0);
  await button(agent, "Use draft").click();
  const reply = await agent.locator('textarea[aria-label="Reply"]').inputValue();
  assert.match(reply, /invoice/i);
  await button(agent, "Send reply").click();
  await text(customer, reply);
  await button(agent, "Change status").click();
  await agent.locator("select[name=status]").selectOption("resolved");
  await button(agent, "Save changes").click();
  await customer.getByRole("radio", { name: /5 out of 5/ }).check();
  await customer.getByLabel("Comments (optional)").fill("Excellent support, I found the invoice.");
  await button(customer, "Submit feedback").click();
  await title(customer, "Thanks for your feedback");
  await link(owner, "Analytics").click();
  await button(owner, "Customer satisfaction").click();
  await text(owner, "Excellent support, I found the invoice.");
  await owner.locator(".cs-table").getByText("Maya Rao").waitFor();
  await shot(owner, "feedback");
  console.log("Agent permissions, private note, draft, live reply, resolution and CSAT passed.");
  const admin = await open("Platform admin");
  await title(admin, "Platform overview");
  await title(admin, "Workspace plans");
  await button(admin, "Sign out").click();
  await title(admin, "Choose a role");
  await button(admin, "Close").click();
  await link(admin, "Sign in").first().click();
  await title(admin, "Welcome back");
  await link(admin, "Create account").click();
  await admin.locator("#name").fill("Taylor Demo");
  await admin.locator("#email").fill("visitor@example.test");
  const password = "demo-" + crypto.randomUUID();
  for (const selector of ["#password", "#confirm"]) await admin.locator(selector).fill(password);
  await button(admin, "Create account").click();
  await title(admin, "Welcome back");
  await admin.locator("#password").fill(password);
  await button(admin, "Sign in").click();
  await title(admin, "Set up your workspace");
  await admin.getByLabel("Workspace name").fill("New Team");
  await button(admin, "Create workspace").click();
  await title(admin, "Overview");
  await admin.reload();
  await title(admin, "Overview");
  await title(admin, "Ticket activity");
  assert.equal(await admin.locator("button.ticket-row").count(), 0);
  console.log("Fresh registration, isolated workspace and session restore passed.");
  assert.deepEqual(errors, []);
  console.log("Platform reporting and sign-out passed.");
} finally {
  await browser?.close();
  if (child.connected) {
    const exit = once(child, "exit");
    child.send("stop");
    await exit;
  }
}
