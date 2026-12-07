import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SpendCounter } from "../client/src/components/assistant/personal-spend";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { twoWriters } from "./helpers";
import { AssistantUsage, type UsageDatabase } from "../server/assistant/usage";
import { configuredAssistant } from "../server/assistant/provider";
import { reportedCost, standardRate } from "../server/assistant/pricing";

const usage = {
  input_tokens: 1000,
  input_tokens_details: { cached_tokens: 250 },
  output_tokens: 40,
  total_tokens: 1040,
};
const terminal = { model: standardRate.model, service_tier: "default", usage };
const nanos = 761250;

test("prices standard terminal usage with cached tokens partitioned and reasoning included in output", () => {
  const withReasoning = { ...terminal, usage: { ...usage, output_tokens_details: { reasoning_tokens: 30 } } };
  expect(reportedCost(withReasoning)).toBe(nanos);
  expect(
    reportedCost({
      ...terminal,
      usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 1 }, output_tokens: 0 },
    }),
  ).toBe(75);
  expect(
    reportedCost({
      ...terminal,
      usage: { input_tokens: 0, input_tokens_details: { cached_tokens: 0 }, output_tokens: 0 },
    }),
  ).toBe(0);
  for (const invalid of [
    undefined,
    null,
    { ...terminal, model: "other" },
    { ...terminal, service_tier: "priority" },
    { ...terminal, usage: {} },
    { ...terminal, usage: { ...usage, input_tokens_details: {} } },
    { ...terminal, usage: { ...usage, input_tokens_details: { cached_tokens: 1001 } } },
    { ...terminal, usage: { ...usage, total_tokens: 1 } },
    { ...terminal, usage: { ...usage, input_tokens: -1 } },
    { ...terminal, usage: { ...usage, output_tokens: 1.5 } },
    { ...terminal, usage: { ...usage, input_tokens: Number.MAX_SAFE_INTEGER, total_tokens: undefined } },
  ]) {
    expect(reportedCost(invalid as typeof terminal)).toBeUndefined();
  }
});

test("a tiny known cost remains visible and unknown costs never appear as free", () => {
  const summary = { month: "2031-02", trackingSince: 0, nanoUsd: 75, priced: 1, unpriced: 0 };
  const render = (spend: typeof summary) => renderToStaticMarkup(createElement(SpendCounter, { spend }));
  expect(render(summary)).toContain("&lt; USD 0.000001");
  const unknown = render({ ...summary, priced: 0, nanoUsd: 0, unpriced: 2 });
  expect(unknown).toContain("2 calls pending or unpriced");
  expect(unknown).not.toMatch(/0\.00/);
  const legacy = render({ ...summary, trackingSince: Date.UTC(2031, 1, 2), priced: 0, nanoUsd: 0 });
  expect(legacy).toContain("Earlier usage excluded");
  expect(legacy).not.toMatch(/0\.00/);
});

test("real personal HTTP tests and chats exceed both daily caps and four starts per minute; only their writer sees the estimate", async () => {
  const dir = mkdtempSync(join(tmpdir(), "qq-spend-http-"));
  const runtime = configuredAssistant({
    QQ_ASSISTANT_BILLING_MODE: "personal",
    QQ_ASSISTANT_USAGE_DB: join(dir, "ledger"),
    QQ_ASSISTANT_DAILY_CALLS: "1",
    QQ_ASSISTANT_ACCOUNT_DAILY_CALLS: "1",
  })!;
  let end: object = { type: "response.completed", response: terminal };
  const transport = jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (url !== "https://api.openai.com/v1/responses") throw Error("Unexpected fixture transport");
    expect(JSON.parse(String(init?.body)).service_tier).toBe("default");
    const events = [{ type: "response.output_text.delta", delta: "OK" }, end];
    return new Response(events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""), {
      headers: { "content-type": "text/event-stream" },
    });
  });
  try {
    const f = await twoWriters(runtime);
    const path = "/api/projects/" + f.project.id + "/assistant",
      owner = String(f.owner.id),
      other = String(f.otherUser.id);
    const status = () => f.agent.get(path).set("X-QQ-Account", owner);
    const initial = (await status().expect(200)).body;
    const connected = await f.agent
      .post(path + "/connection")
      .set("X-QQ-Account", owner)
      .send({
        action: "connect",
        key: "sk-synthetic-spend-fixture",
        acceptApiBilling: true,
        version: initial.connection.version,
      })
      .expect(200);
    expect(connected.body.spend).toMatchObject({ nanoUsd: nanos, priced: 1, unpriced: 0 });
    const ask = (i: number) =>
      f.agent
        .post(path + "/ask")
        .set("X-QQ-Account", owner)
        .set("X-QQ-Connection", connected.body.connection.version)
        .send({
          workspace: "Write",
          question: "Fictional question " + i,
          sources: [],
          manuscript: false,
        })
        .expect(200);
    for (let i = 0; i < 6; i++) expect((await ask(i)).text).toContain('"done"');
    end = { type: "response.incomplete", response: terminal };
    expect((await ask(7)).text).toContain('"error"');
    end = { type: "response.completed" };
    await ask(8);
    end = { type: "response.failed" };
    await ask(9);
    expect(transport).toHaveBeenCalledTimes(10);
    expect((await status()).body.spend).toMatchObject({ nanoUsd: 8 * nanos, priced: 8, unpriced: 2 });
    await f.other.get(path).set("X-QQ-Account", other).expect(404);
    await f.other.get(path).set("X-QQ-Account", owner).expect(409);
    const own = await f.other
      .get("/api/projects/" + f.otherProject.id + "/assistant")
      .set("X-QQ-Account", other)
      .expect(200);
    expect(own.body.spend).toMatchObject({ nanoUsd: 0, priced: 0, unpriced: 0 });
  } finally {
    transport.mockRestore();
    runtime.usage.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("monthly buckets, abandoned leases, retained count-only history and idempotent completion survive reopening", () => {
  const dir = mkdtempSync(join(tmpdir(), "qq-spend-ledger-")),
    file = join(dir, "ledger");
  const old = new AssistantUsage(file, 10, 10),
    today = Date.now();
  old.reserve(7, today)();
  old.close();
  const a = new AssistantUsage(file, "personal"),
    b = new AssistantUsage(file, "personal");
  const start = Date.UTC(2031, 0, 31, 23, 59, 59, 900),
    feb = start + 1000,
    march = Date.UTC(2031, 2, 1);
  try {
    const summary = (account: number, when: number) => b.personal!.summary(account, when);
    expect(summary(7, today)).toMatchObject({ nanoUsd: 0, priced: 0, unpriced: 0 });
    expect(summary(7, today).trackingSince).toBeGreaterThanOrEqual(today);
    const one = a.reserve(7, start);
    expect(() => b.reserve(7, start + 1)).toThrow(/already running/);
    expect(summary(7, start).unpriced).toBe(1);
    b.reserve(8, start)(75);
    one(nanos);
    one(nanos);
    expect(summary(7, start)).toMatchObject({ nanoUsd: nanos, priced: 1, unpriced: 0 });
    const crashed = b.reserve(7, feb);
    expect(summary(7, feb)).toMatchObject({ nanoUsd: 0, priced: 0, unpriced: 1 });
    const later = a.reserve(7, feb + 90001);
    crashed(nanos);
    expect(() => a.reserve(7, feb + 90002)).toThrow(/already running/);
    later(75);
    expect(summary(7, feb)).toMatchObject({ nanoUsd: 75, priced: 1, unpriced: 1 });
    a.reserve(7, march)();
    expect(summary(7, start).priced).toBe(0);
    expect(summary(7, feb).priced).toBe(1);
    const reopened = new AssistantUsage(file, "personal");
    try {
      expect(reopened.personal!.summary(7, feb)).toEqual(summary(7, feb));
    } finally {
      reopened.close();
    }
    const { DatabaseSync } = createRequire(process.cwd() + "/package.json")("node:sqlite");
    const db: UsageDatabase = new DatabaseSync(file);
    try {
      const rates = db.prepare("SELECT rates FROM personal_months LIMIT 1").get() as unknown as {
        rates: string;
      };
      expect(JSON.parse(rates.rates)).toEqual(standardRate);
      expect(db.prepare("SELECT count(*) as n FROM personal_leases").get().n).toBe(0);
    } finally {
      db.close();
    }
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
