export type PersonalConnection = {
  version: string;
  expiresInMs?: number;
  state: "disconnected" | "testing" | "connected";
};
export type AssistantStatus = { provider: string | null; connection?: PersonalConnection };
