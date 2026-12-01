// Published standard text pricing, verified 2026-12-01. Integer nanodollars per token.
// Persist the full card with each month so future rate updates cannot reprice earlier calls.
export const standardRate = Object.freeze({
  model: "gpt-5.4-mini-2026-03-17",
  asOf: "2026-12-01",
  tier: "default",
  unit: "nanoUSD/token",
  input: 750,
  cachedInput: 75,
  output: 4500,
});

const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
type TerminalResponse = {
  model?: unknown;
  service_tier?: unknown;
  usage?: {
    input_tokens?: unknown;
    input_tokens_details?: { cached_tokens?: unknown };
    output_tokens?: unknown;
    total_tokens?: unknown;
  };
};

export function reportedCost(response?: TerminalResponse | null): number | undefined {
  if (
    response?.model !== standardRate.model ||
    (response.service_tier != null && response.service_tier !== standardRate.tier)
  )
    return;
  const usage = response.usage;
  const input = usage?.input_tokens,
    cached = usage?.input_tokens_details?.cached_tokens,
    output = usage?.output_tokens;
  if (!count(input) || !count(cached) || !count(output) || cached > input) return;
  if (usage?.total_tokens !== undefined && usage.total_tokens !== input + output) return;
  const nanos =
    (input - cached) * standardRate.input + cached * standardRate.cachedInput + output * standardRate.output;
  if (Number.isSafeInteger(nanos)) return nanos;
}
