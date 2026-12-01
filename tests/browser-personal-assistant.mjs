// Exercise the production UI and routes with a local, deterministic provider and a fictional manuscript.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const isWebKit = process.env.QQ_BROWSER_ENGINE === "webkit";
const port = Number(process.env.QQ_PERSONAL_TEST_PORT || (isWebKit ? 58632 : 58631));
const base = "http://127.0.0.1:" + port;
const artifacts = "artifacts/assistant/" + (isWebKit ? "webkit" : "chromium");
const key = "sk-synthetic-qq-personal-test";
const server = spawn(process.execPath, ["--import", "tsx", "tests/showcase-server.ts"], {
  env: { ...process.env, NODE_ENV: "test", QQ_SHOWCASE_PORT: String(port), QQ_DEMO_ASSISTANT: "personal" },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "",
  browser;
server.stdout.on("data", (s) => (output += s));
server.stderr.on("data", (s) => (output += s));
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await pause(100);
  }
  throw Error("Expected application state did not arrive.");
}
try {
  await until(async () => {
    if (server.exitCode !== null) throw Error("Showcase server exited.");
    return fetch(base + "/healthz").then(
      (r) => r.ok,
      () => false,
    );
  });
  browser = await (isWebKit ? webkit : chromium).launch({
    headless: true,
    ...(!isWebKit && process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await ctx.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(base + "/")
      ? route.continue()
      : route.abort(),
  );
  await ctx.addInitScript(() =>
    localStorage.setItem("quantum-quill:interface-tour:1", JSON.stringify({ versions: { 1: "dismissed" } })),
  );
  const creds = { username: "demo-writer", password: "synthetic-showcase-only" };
  const login = await ctx.request.post(base + "/api/login", { data: creds });
  assert.equal(login.status(), 200);
  const account = (await login.json()).id;
  const path = "/api/projects/1/assistant";
  const connection = async (project = 1, owner = account) => {
    const res = await ctx.request.get(base + "/api/projects/" + project + "/assistant", {
      headers: { "X-QQ-Account": String(owner) },
    });
    assert.equal(res.status(), 200);
    return (await res.json()).connection;
  };
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  let phase = "initial setup";
  const errors = [],
    messages = [],
    writes = [],
    asks = [];
  let testRequests = 0;
  ctx.on("request", (r) => {
    assert.ok(!r.url().includes(key), "No credential in URL");
    if (r.method() !== "POST" && r.method() !== "PUT" && r.method() !== "PATCH" && r.method() !== "DELETE")
      return;
    if (r.url().endsWith("/assistant/connection")) {
      if (r.postDataJSON().action === "connect") testRequests++;
    } else if (r.url().endsWith("/assistant/ask")) asks.push(r.postDataJSON());
    else if (r.url().includes("/api/")) writes.push(new URL(r.url()).pathname);
  });
  ctx.on("console", (msg) => messages.push(msg.text()));
  page.on("pageerror", (e) => errors.push({ phase, message: e.message }));
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  async function setup(p, route) {
    await p.goto(base + route);
    await p.waitForLoadState("networkidle");
    await button(p, "Workspace assistant").click();
    await button(p, "Setup").click();
    await p.getByRole("heading", { name: "Your OpenAI key" }).waitFor();
  }
  const input = page.getByLabel("Personal API key", { exact: true });
  const consent = page.getByRole("checkbox", { name: "I agree to use my OpenAI API billing." });
  const testButton = button(page, "Test connection");
  const guide = (p) => p.getByRole("link", { name: /Open the API key guide/ });
  // Setup follows the same account through every project workspace.
  for (const path of [
    "/project/1",
    "/project/1/outline",
    "/project/1/storyboard",
    "/project/1/story-bible",
  ]) {
    await setup(page, path);
    await input.waitFor();
    assert.equal(await guide(page).getAttribute("target"), "_blank");
  }
  await page.goto(base + "/project/1/write?chapter=1&scene=2");
  const editor = page.locator(".ProseMirror").first();
  await editor.waitFor();
  await editor.evaluate((el) => {
    window.originalEditor = el.editor;
    el.editor.chain().focus().setTextSelection({ from: 1, to: 10 }).run();
  });
  const originalBox = await editor.boundingBox();
  const scene = async () => await (await ctx.request.get(base + "/api/scenes/2")).json();
  const original = await scene();
  await button(page, "Workspace assistant").click();
  const question = page.getByRole("textbox", { name: "Ask the assistant" });
  await question.fill("What happens after the storm?");
  await button(page, "Setup").click();
  await input.waitFor();
  const href = await guide(page).getAttribute("href");
  assert.equal(href, "/help/openai-api-key-guide.pdf");
  assert.match(await guide(page).getAttribute("rel"), /noopener/);
  const pdf = await ctx.request.get(base + href);
  assert.equal(pdf.status(), 200);
  assert.match(pdf.headers()["content-type"], /application\/pdf/);
  assert.ok((await pdf.body()).equals(await readFile("client/public/help/openai-api-key-guide.pdf")));
  const opened = ctx.waitForEvent("page");
  await guide(page).click();
  await (await opened).close();
  assert.ok(page.url().includes("/project/1/write"));
  assert.ok(
    await editor.evaluate(
      (el) =>
        el.editor === window.originalEditor &&
        el.editor.state.selection.from === 1 &&
        el.editor.state.selection.to === 10,
    ),
  );
  assert.deepEqual(await editor.boundingBox(), originalBox);
  assert.equal(await input.getAttribute("type"), "password");
  assert.equal(await input.getAttribute("autocomplete"), "off");
  await input.fill(key);
  await testButton.click();
  assert.equal(testRequests, 0);
  assert.equal(await consent.isChecked(), false);
  await consent.check();
  await testButton.click();
  assert.equal(await input.inputValue(), "");
  await button(page, "Disconnect").waitFor();
  assert.equal(testRequests, 1);
  const meter = page.getByRole("group", { name: "Personal API cost estimate" });
  await meter.getByText(/USD\s+0\.000005/).waitFor();
  assert.match(await meter.textContent(), /to date \(UTC\)/);
  const first = await connection();
  assert.equal(first.state, "connected");
  await button(page, "Chat").click();
  assert.equal(await question.inputValue(), "What happens after the storm?");
  await button(page, "Send").click();
  await button(page, "Quote reply in a follow-up").waitFor();
  await meter.getByText(/USD\s+0\.00128/).waitFor();
  assert.deepEqual(await editor.boundingBox(), originalBox);
  assert.ok(
    await editor.evaluate(
      (el) =>
        el.editor === window.originalEditor &&
        el.editor.state.selection.from === 1 &&
        el.editor.state.selection.to === 10,
    ),
  );
  assert.deepEqual(asks[0], {
    workspace: "Write",
    question: "What happens after the storm?",
    manuscript: false,
    sources: [],
  });
  assert.deepEqual(await scene(), original);
  assert.deepEqual(writes, []);
  // Disconnect in a different tab while the original tab handles a streaming reply and a deliberate edit.
  phase = "cross-tab disconnect";
  const other = await ctx.newPage();
  await setup(other, "/project/1");
  await button(other, "Disconnect").waitFor();
  await question.fill("Wait for navigation.");
  await button(page, "Send").click();
  await page
    .locator("article")
    .last()
    .getByText(/give the navigator/)
    .waitFor();
  await editor.evaluate((el) => el.editor.chain().focus("end").run());
  await page.waitForFunction(() => document.activeElement === document.querySelector(".ProseMirror"));
  const edit = " A fictional lighthouse.";
  await page.keyboard.type(edit, { delay: 12 });
  await button(other, "Disconnect").click();
  await other.getByLabel("Personal API key", { exact: true }).waitFor();
  await page.getByText("Connect your personal OpenAI key in Setup.").waitFor();
  await meter.getByText(/1 call pending or unpriced/).waitFor();
  await button(page, "Retry question").waitFor();
  assert.ok(await button(page, "Retry question").isDisabled());
  assert.ok(
    await editor.evaluate((el) => el.editor === window.originalEditor && el.editor.state.selection.empty),
  );
  await until(async () => (await scene()).content.includes(edit));
  const stale = await ctx.request.post(base + path + "/ask", {
    headers: { "X-QQ-Account": String(account), "X-QQ-Connection": first.version },
    data: asks[0],
  });
  assert.equal(stale.status(), 409);
  await page.reload();
  await editor.getByText(/A fictional lighthouse/).waitFor();
  await button(page, "Workspace assistant").click();
  await button(page, "Setup").click();
  await input.waitFor();
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: artifacts + "/personal-key-setup.png" });
  // A delayed response from a previous account cannot install its connection in a newly authenticated session.
  // Hold delivery after QQ has verified the key, then replace the session before the old tab receives it.
  phase = "account switch";
  let release, received;
  const gate = new Promise((resolve) => (release = resolve)),
    reached = new Promise((resolve) => (received = resolve));
  await page.route("**/assistant/connection", async (route) => {
    const response = await route.fetch();
    received();
    await gate;
    await route.fulfill({ response }).catch(() => {});
  });
  await input.fill(key);
  await consent.check();
  await testButton.click();
  await reached;
  assert.equal(await input.inputValue(), "");
  const second = await ctx.request.post(base + "/api/register", {
    data: {
      username: "other-key-writer",
      email: "key-writer@example.test",
      password: "synthetic-writer-password",
    },
  });
  assert.equal(second.status(), 201);
  const secondId = (await second.json()).id;
  const project = await ctx.request.post(base + "/api/projects", {
    data: { title: "The second fictional harbor" },
  });
  assert.equal(project.status(), 201);
  const projectID = (await project.json()).id;
  await other.evaluate(() => localStorage.setItem("quantum-quill:session", crypto.randomUUID()));
  await page.locator(".qq-assistant").waitFor({ state: "hidden" });
  release();
  await page.waitForLoadState("networkidle");
  await setup(page, "/project/" + projectID);
  await input.waitFor();
  assert.equal(await input.inputValue(), "");
  assert.ok(!(await consent.isChecked()));
  await meter.getByText(/No priced calls yet/).waitFor();
  assert.doesNotMatch(await meter.textContent(), /0\.00128|1 call pending/);
  assert.equal((await connection(projectID, secondId)).state, "disconnected");
  assert.ok(!JSON.stringify(await ctx.storageState({ indexedDB: true })).includes(key));
  assert.ok(
    await page.evaluate(
      (token) =>
        !JSON.stringify(sessionStorage).includes(token) &&
        !document.documentElement.outerHTML.includes(token),
      key,
    ),
  );
  const back = await ctx.request.post(base + "/api/login", { data: creds });
  assert.equal(back.status(), 200);
  assert.equal((await connection()).state, "disconnected");
  assert.deepEqual(errors, []);
  assert.ok(!messages.join("").includes(key));
  assert.ok(!output.includes(key));
  console.log(
    "Personal setup passed across five workspaces, including guide access, consent, secret hygiene, stale account delivery, cross-tab disconnect and writing recovery.",
  );
} finally {
  await browser?.close();
  server.kill();
}
