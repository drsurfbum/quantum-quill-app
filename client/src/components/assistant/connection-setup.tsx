import { useLayoutEffect, useRef, useState } from "react";
import { currentAccount } from "@/lib/queryClient";
import type { AssistantStatus } from "@shared/assistant-connection";
import { request } from "./api";

export function ConnectionSetup({
  base,
  account,
  status,
  onChange,
  refresh,
}: {
  base: string;
  account: number;
  status?: AssistantStatus;
  onChange: () => void;
  refresh: () => void;
}) {
  const input = useRef<HTMLInputElement>(null),
    pending = useRef<AbortController | null>(null);
  const [testing, setTesting] = useState(false),
    [notice, setNotice] = useState("");
  const connection = status?.connection;
  useLayoutEffect(() => {
    function clearEntry() {
      if (input.current) input.current.value = "";
      pending.current?.abort();
    }
    window.addEventListener("pagehide", clearEntry);
    return () => {
      window.removeEventListener("pagehide", clearEntry);
      clearEntry();
      pending.current = null;
    };
  }, []);
  async function change(action: "connect" | "disconnect") {
    if (!connection || pending.current) return;
    const key = input.current?.value.trim();
    if (input.current) input.current.value = "";
    setNotice("");
    if (action === "connect" && !key) {
      setNotice("Enter your personal API key.");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setTesting(true);
    try {
      const body =
        action === "connect"
          ? { action, version: connection.version, key, acceptApiBilling: true }
          : { action, version: connection.version };
      await request(base, account, "/connection", controller.signal, body);
      if (!controller.signal.aborted && currentAccount() === account) {
        onChange();
      }
    } catch (error) {
      if (!controller.signal.aborted && currentAccount() === account) {
        setNotice(error instanceof Error ? error.message : "Connection unavailable.");
        refresh();
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setTesting(false);
      }
    }
  }
  return (
    <section className="qq-connection" aria-label="Personal OpenAI connection">
      <h3>Your OpenAI key</h3>
      <a href="/help/openai-api-key-guide.pdf" target="_blank" rel="noopener noreferrer">
        Open the API key guide <span className="sr-only">(PDF, new tab)</span>
      </a>
      {status?.spend && (
        <p>
          Your estimate includes QQ connection tests and questions across your projects. OpenAI shows your
          final charges.
        </p>
      )}
      {connection ? (
        connection.state === "connected" ? (
          <>
            <p>Connected for this sign-in. OpenAI bills your API account for assistant questions.</p>
            <button type="button" disabled={testing} onClick={() => void change("disconnect")}>
              Disconnect
            </button>
          </>
        ) : connection.state === "testing" ? (
          <>
            <p>A connection test is in progress.</p>
            <button type="button" disabled={testing} onClick={() => void change("disconnect")}>
              Disconnect
            </button>
          </>
        ) : (
          <form
            key={connection.version}
            onSubmit={(e) => {
              e.preventDefault();
              void change("connect");
            }}
            autoComplete="off"
          >
            <label htmlFor="qq-personal-key">Personal API key</label>
            <input
              id="qq-personal-key"
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={512}
              required
              ref={input}
              disabled={testing}
              aria-describedby="qq-api-billing"
            />
            <p id="qq-api-billing">
              OpenAI bills your API account for this test and your questions. ChatGPT subscriptions are billed
              separately.
            </p>
            <p>
              Test connection sends “Reply with OK.” QQ keeps the key in server memory for this sign-in, for
              up to eight hours.
            </p>
            <label>
              <input type="checkbox" required disabled={testing} /> I agree to use my OpenAI API billing.
            </label>
            <button type="submit" disabled={testing}>
              {testing ? "Testing…" : "Test connection"}
            </button>
          </form>
        )
      ) : (
        <p>
          {status
            ? "Personal API connections are unavailable on this installation."
            : "Checking connection options…"}
        </p>
      )}
      <p role="status">{notice}</p>
    </section>
  );
}
