import { randomUUID } from "node:crypto";
import type { PersonalSpendSummary } from "@shared/assistant-connection";
import type { UsageDatabase } from "./usage";
import { standardRate } from "./pricing";
import { reject } from "./source";

const rateCard = JSON.stringify(standardRate);
const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);
const leaseMs = 90_000;

export class PersonalSpend {
  private readonly trackingSince: number;
  private readonly statements;

  constructor(private db: UsageDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS personal_meter (id INTEGER PRIMARY KEY CHECK(id=1), since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS personal_months (
        month TEXT NOT NULL, account INTEGER NOT NULL, rates TEXT NOT NULL,
        nanos INTEGER NOT NULL DEFAULT 0, priced INTEGER NOT NULL DEFAULT 0, unpriced INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (month, account, rates)
      );
      CREATE TABLE IF NOT EXISTS personal_leases (
        account INTEGER PRIMARY KEY, request TEXT NOT NULL, started INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS personal_leases_started ON personal_leases(started);
    `);
    db.prepare("INSERT OR IGNORE INTO personal_meter VALUES(1,?)").run(Date.now());
    this.trackingSince = db.prepare("SELECT since FROM personal_meter WHERE id=1").get().since;
    this.statements = {
      pruneMonths: db.prepare(
        "DELETE FROM personal_months WHERE rowid IN (SELECT rowid FROM personal_months WHERE month < ? LIMIT 64)",
      ),
      pruneLeases: db.prepare(
        "DELETE FROM personal_leases WHERE account IN (SELECT account FROM personal_leases WHERE started <= ? LIMIT 64)",
      ),
      pruneLegacy: db.prepare(
        "DELETE FROM attempts WHERE id IN (SELECT id FROM attempts WHERE started < ? LIMIT 64)",
      ),
      claim: db.prepare(`INSERT INTO personal_leases(account,request,started) VALUES(?,?,?)
        ON CONFLICT(account) DO UPDATE SET request=excluded.request, started=excluded.started
        WHERE personal_leases.started <= ? RETURNING account`),
      reserve: db.prepare(`INSERT INTO personal_months(month,account,rates,unpriced) VALUES(?,?,?,1)
        ON CONFLICT(month,account,rates) DO UPDATE SET unpriced=unpriced+1`),
      release: db.prepare("DELETE FROM personal_leases WHERE account=? AND request=? RETURNING account"),
      price: db.prepare(`UPDATE personal_months SET nanos=nanos+?, priced=priced+1, unpriced=unpriced-1
        WHERE month=? AND account=? AND rates=?`),
      summary: db.prepare(`SELECT coalesce(sum(nanos),0) AS nanos, coalesce(sum(priced),0) AS priced,
        coalesce(sum(unpriced),0) AS unpriced FROM personal_months WHERE month=? AND account=?`),
    };
    this.prune(Date.now());
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  private prune(now: number) {
    const date = new Date(now);
    const previous = monthOf(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
    this.statements.pruneMonths.run(previous);
    this.statements.pruneLeases.run(now - leaseMs);
    this.statements.pruneLegacy.run(Math.floor(now / 86400000) * 86400000 - 86400000);
  }

  reserve(account: number, now: number) {
    const month = monthOf(now),
      request = randomUUID();
    this.transaction(() => {
      this.prune(now);
      const lease = this.statements.claim.get(account, request, now, now - leaseMs);
      if (!lease) reject(429, "A response is already running for this account.");
      // A crash, cancellation or missing terminal event leaves exactly one unpriced call.
      this.statements.reserve.run(month, account, rateCard);
    });
    return (nanos?: number) =>
      this.transaction(() => {
        const owned = this.statements.release.get(account, request);
        if (owned && nanos !== undefined) this.statements.price.run(nanos, month, account, rateCard);
      });
  }

  summary(account: number, now = Date.now()): PersonalSpendSummary {
    const month = monthOf(now);
    const row = this.statements.summary.get(month, account);
    return {
      month,
      trackingSince: this.trackingSince,
      nanoUsd: row.nanos,
      priced: row.priced,
      unpriced: row.unpriced,
    };
  }
}
