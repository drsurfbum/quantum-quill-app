import { PersonalKeys } from "../../server/assistant/personal-keys";
import { setTimeout as pause } from "node:timers/promises";
import type { AssistantRuntime } from "../../server/assistant/provider";
import { AssistantUsage } from "../../server/assistant/usage";

export function assistantFixture(personal = false): AssistantRuntime {
  return {
    label: "Test fixture",
    usage: personal ? new AssistantUsage(":memory:", "personal") : new AssistantUsage(":memory:", 100, 100),
    async *stream({ sources, question }, signal) {
      yield sources.length
        ? "Suggestion: give the navigator a choice with a cost. [1]"
        : "Suggestion: give the navigator a choice with a cost.";
      await pause(question === "Wait for navigation." ? 15000 : 300, undefined, { signal });
      yield " What would she risk to learn the truth?";
    },
  };
}

// Available only through the disposable showcase server. No network transport.
export function personalFixture(): AssistantRuntime {
  const runtime = assistantFixture(true);
  return {
    ...runtime,
    label: "Test fixture · personal API account",
    personal: new PersonalKeys(
      (key, testing) =>
        async function* (input, signal, reportUsage) {
          if (key !== "sk-synthetic-qq-personal-test") throw new Error("Rejected test credential");
          if (testing) {
            await pause(350, undefined, { signal });
            yield "OK";
          } else yield* runtime.stream(input, signal);
          reportUsage?.(testing ? 5250 : 1275000);
        },
    ),
  };
}
