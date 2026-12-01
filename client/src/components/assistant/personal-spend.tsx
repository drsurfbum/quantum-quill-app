import type { PersonalSpendSummary } from "@shared/assistant-connection";

const monthLabel = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const sinceLabel = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  hourCycle: "h23",
});
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  currencyDisplay: "code",
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});

export function SpendCounter({ spend }: { spend: PersonalSpendSummary }) {
  const start = Date.parse(spend.month + "-01T00:00:00Z");
  const partialMonth = spend.trackingSince > start;
  const amount =
    !spend.priced && (spend.unpriced || partialMonth)
      ? "No priced calls yet (USD)"
      : spend.nanoUsd > 0 && spend.nanoUsd < 1000
        ? "< USD 0.000001"
        : dollars.format(spend.nanoUsd / 1e9);
  return (
    <div className="qq-personal-spend" role="group" aria-label="Personal API cost estimate">
      <strong>Estimated personal API cost</strong> · {monthLabel.format(start)} to date (UTC)
      <div>
        {amount}
        {spend.unpriced > 0 && (
          <span>
            {" "}
            · {spend.unpriced} {spend.unpriced === 1 ? "call" : "calls"} pending or unpriced
          </span>
        )}
      </div>
      {partialMonth && (
        <small>Tracking since {sinceLabel.format(spend.trackingSince)} UTC. Earlier usage excluded.</small>
      )}
    </div>
  );
}
