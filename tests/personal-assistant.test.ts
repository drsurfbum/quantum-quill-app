import request from "supertest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { credentials, twoWriters } from "./helpers";
import { assistantFixture } from "./fixtures/assistant-provider";
import { PersonalKeys } from "../server/assistant/personal-keys";
import { configuredAssistant, openAIStream, type AssistantInput } from "../server/assistant/provider";
import { AssistantUsage } from "../server/assistant/usage";
const key = "sk-synthetic-qq-personal-test",
  ask = { workspace: "Write", question: "Imagine a harbor.", sources: [], manuscript: false };
function connect(version: string) {
  return { action: "connect", version, key, acceptApiBilling: true };
}

test("the authenticated personal connection is session/account-bound and cannot spend the managed key", async () => {
  const runtime = assistantFixture(),
    managed = jest.spyOn(runtime, "stream");
  const inputs: { key: string; testing: boolean; input: AssistantInput }[] = [];
  runtime.personal = new PersonalKeys(
    (value, testing) =>
      async function* (input) {
        inputs.push({ key: value, testing, input });
        yield testing ? "OK" : "A fictional answer.";
      },
  );
  const f = await twoWriters(runtime),
    path = `/api/projects/${f.project.id}/assistant`,
    owner = String(f.owner.id);
  const status = () => f.agent.get(path).set("X-QQ-Account", owner);
  const change = (body: object) =>
    f.agent
      .post(path + "/connection")
      .set("X-QQ-Account", owner)
      .send(body);
  const question = (v: string) =>
    f.agent
      .post(path + "/ask")
      .set("X-QQ-Account", owner)
      .set("X-QQ-Connection", v)
      .send(ask);
  const initial = (await status().expect(200)).body.connection.version;
  await request(f.server)
    .post(path + "/connection")
    .send(connect(initial))
    .expect(401);
  await f.agent
    .post(path + "/connection")
    .send(connect(initial))
    .expect(409);
  await f.other
    .post(path + "/connection")
    .set("X-QQ-Account", owner)
    .send(connect(initial))
    .expect(409);
  await f.other
    .post(path + "/connection")
    .set("X-QQ-Account", String(f.otherUser.id))
    .send(connect(initial))
    .expect(404);
  await f.agent
    .post(path + "/ask")
    .set("X-QQ-Account", owner)
    .send(ask)
    .expect(409);
  await question(initial).expect(409);
  await change({ ...connect(initial), acceptApiBilling: false }).expect(400);
  await change({ ...connect(initial), question: "Custom text" }).expect(400);
  const invalid = await f.agent
    .post(path + "/connection")
    .set("Content-Type", "application/json")
    .send('{"key":"' + key + '" !')
    .expect(400);
  expect(invalid.text).not.toContain(key);
  const tested = await change(connect(initial)).expect(200);
  expect(tested.text).not.toContain(key);
  expect(tested.headers["cache-control"]).toBe("no-store");
  expect(inputs[0]).toEqual({
    key,
    testing: true,
    input: { workspace: "Overview", question: "Reply with OK.", sources: [] },
  });
  const version = tested.body.connection.version;
  expect((await status()).body.connection.state).toBe("connected");
  await question(initial).expect(409);
  await question(version).expect(200);
  expect(inputs.at(-1)?.testing).toBe(false);
  const sameWriter = request.agent(f.server);
  await sameWriter
    .post("/api/login")
    .send({ username: credentials.username, password: credentials.password })
    .expect(200);
  await sameWriter
    .post(path + "/ask")
    .set("X-QQ-Account", owner)
    .set("X-QQ-Connection", version)
    .send(ask)
    .expect(409);
  const disconnected = await change({ action: "disconnect", version }).expect(200);
  expect(disconnected.body.provider).toBeNull();
  await question(version).expect(409);
  await change(connect(initial)).expect(409);
  const renewed = (await change(connect(disconnected.body.connection.version))).body.connection.version;
  await f.agent.post("/api/logout").expect(200);
  await f.agent
    .post("/api/login")
    .send({ username: credentials.username, password: credentials.password })
    .expect(200);
  await question(renewed).expect(409);
  expect((await status()).body.connection.state).toBe("disconnected");
  expect(managed).not.toHaveBeenCalled();
  runtime.usage.close();
});

test("disconnect cancels outstanding tests and expired or superseded credentials cannot resume", async () => {
  const usage = new AssistantUsage(":memory:", 100, 10);
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const keys = new PersonalKeys(
    () =>
      async function* () {
        await gate;
        yield "OK";
      },
  );
  const { version } = keys.status("session", 7);
  const pending = keys.connect("session", 7, version, key, new AbortController().signal, usage);
  await expect(
    keys.connect("session", 7, version, key, new AbortController().signal, usage),
  ).rejects.toThrow();
  expect(() => keys.disconnect("session", 8, version)).toThrow();
  const next = keys.disconnect("session", 7, version);
  finish();
  await expect(pending).rejects.toThrow();
  expect(keys.status("session", 7)).toEqual(next);
  const connected = await keys.connect("session", 7, next.version, key, new AbortController().signal, usage);
  const q = keys.forQuestion("session", 7, connected.version, new AbortController().signal);
  keys.endSession("session");
  expect(q.signal.aborted).toBe(true);
  const short = new PersonalKeys(
    () =>
      async function* () {
        yield "OK";
      },
    20,
  );
  const v = short.status("other", 1).version;
  await short.connect("other", 1, v, key, new AbortController().signal, usage);
  await pause(40);
  expect(short.status("other", 1).state).toBe("disconnected");
  short.endSession("other");
  usage.close();
});

test("a failed credential stays disconnected and changing sign-in cancels an in-flight HTTP test", async () => {
  const runtime = assistantFixture(),
    managed = jest.spyOn(runtime, "stream");
  let begin!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  runtime.personal = new PersonalKeys(
    (value) =>
      async function* (_input, signal) {
        if (value !== key) throw new Error("Provider diagnostic for " + value);
        begin();
        await pause(10000, undefined, { signal });
        yield "OK";
      },
  );
  const f = await twoWriters(runtime),
    path = `/api/projects/${f.project.id}/assistant`,
    account = String(f.owner.id);
  const change = (body: object) =>
    f.agent
      .post(path + "/connection")
      .set("X-QQ-Account", account)
      .send(body);
  const status = () => f.agent.get(path).set("X-QQ-Account", account);
  const initial = (await status()).body.connection.version;
  const invalidKey = "sk-synthetic-rejected-credential";
  const failed = await change({ ...connect(initial), key: invalidKey }).expect(422);
  expect(failed.text).not.toContain(invalidKey);
  expect((await status()).body.connection.state).toBe("disconnected");
  const pending = change(connect(initial)).then((r) => r);
  await started;
  await change(connect(initial)).expect(409);
  expect((await status()).body.connection.state).toBe("testing");
  await f.agent
    .post("/api/login")
    .send({ username: "other-writer", password: credentials.password })
    .expect(200);
  expect((await pending).status).toBe(422);
  await change({ action: "disconnect", version: initial }).expect(409);
  const ownPath = `/api/projects/${f.otherProject.id}/assistant`;
  const second = await f.agent.get(ownPath).set("X-QQ-Account", String(f.otherUser.id)).expect(200);
  expect(second.body.connection.state).toBe("disconnected");
  expect(second.body.connection.version).not.toBe(initial);
  expect(managed).not.toHaveBeenCalled();
  runtime.usage.close();
});

test("personal mode needs only limits, persists no key, and uses a fixed bounded Responses call for testing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "qq-personal-")),
    file = join(dir, "usage.sqlite");
  try {
    const env = {
      QQ_ASSISTANT_BILLING_MODE: "personal",
      QQ_ASSISTANT_USAGE_DB: file,
      QQ_ASSISTANT_DAILY_CALLS: "5",
      QQ_ASSISTANT_ACCOUNT_DAILY_CALLS: "1",
    };
    expect(configuredAssistant({ ...env, QQ_ASSISTANT_DAILY_CALLS: "" })).toBeUndefined();
    const runtime = configuredAssistant(env)!;
    expect(runtime.personal).toBeDefined();
    const data =
      'data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed"}\n\n';
    const transport = jest.fn(
      async () => new Response(data, { headers: { "content-type": "text/event-stream" } }),
    );
    const keys = new PersonalKeys((value, testing) => openAIStream(value, transport, testing));
    const initial = keys.status("session", 1).version;
    const c = await keys.connect("session", 1, initial, key, new AbortController().signal, runtime.usage);
    const [url, init] = (transport.mock.calls as unknown as [string, RequestInit][])[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(String(init.body));
    expect(init.headers).toMatchObject({ Authorization: "Bearer " + key });
    expect(init.redirect).toBe("error");
    expect(body).toMatchObject({ input: "Reply with OK.", max_output_tokens: 16, store: false });
    expect(body.tools).toBeUndefined();
    expect(init.body).not.toContain(key);
    expect(() => runtime.usage.reserve(1)).toThrow(/allowance/);
    keys.disconnect("session", 1, c.version);
    keys.endSession("session");
    runtime.usage.close();
    expect(readFileSync(file).includes(Buffer.from(key))).toBe(false);
    const restarted = configuredAssistant({ ...env, QQ_ASSISTANT_OPENAI_KEY: "fictional-managed-value" })!;
    expect(restarted.personal!.status("session", 1).state).toBe("disconnected");
    expect(() =>
      restarted.personal!.forQuestion("session", 1, c.version, new AbortController().signal),
    ).toThrow();
    restarted.personal!.endSession("session");
    restarted.usage.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
