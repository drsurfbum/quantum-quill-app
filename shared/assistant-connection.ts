export type PersonalConnection = {
  version: string;
  expiresInMs?: number;
  state: "disconnected" | "testing" | "connected";
};
export type PersonalSpendSummary = {
  month: string;
  trackingSince: number;
  nanoUsd: number;
  priced: number;
  unpriced: number;
};
export type AssistantStatus = {
  provider: string | null;
  connection?: PersonalConnection;
  spend?: PersonalSpendSummary;
};
