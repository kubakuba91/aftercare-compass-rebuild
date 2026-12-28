import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openEngine, appendEvents, ingestSchema } from "./runtime.ts";
import type { Journey } from "./contract.ts";
import type { z } from "zod";
import type { Pool } from "@neondatabase/serverless";
export async function persistEvents(
  pool: Pool,
  secret: string,
  input: z.infer<typeof ingestSchema>,
) {
  const client = await pool.connect();
  let directory: string | undefined;
  let engine: ReturnType<typeof openEngine> | undefined;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    await client.query(
      "INSERT INTO search_moments (journey_id) VALUES ($1) ON CONFLICT DO NOTHING",
      [input.journeyId],
    );
    const { rows } = await client.query(
      "SELECT snapshot,report FROM search_moments WHERE journey_id=$1 FOR UPDATE",
      [input.journeyId],
    );
    directory = mkdtempSync(join(tmpdir(), "aftercare-search-"));
    const path = join(directory, "moment.sqlite");
    if (rows[0].snapshot)
      writeFileSync(path, rows[0].snapshot, { mode: 0o600 });
    engine = openEngine(path, secret);
    const previous = rows[0].report.momentId
      ? (rows[0].report as Journey)
      : undefined;
    const report = appendEvents(engine, secret, input, previous);
    engine.store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    engine.store.close();
    engine = undefined;
    const snapshot = readFileSync(path);
    if (snapshot.byteLength > 8 * 1024 * 1024) throw Error("Moment size limit");
    await client.query(
      "UPDATE search_moments SET snapshot=$1,report=$2,updated_at=$3 WHERE journey_id=$4",
      [snapshot, JSON.stringify(report), report.updatedAt, input.journeyId],
    );
    await client.query(
      "DELETE FROM search_moments WHERE created_at < now() - interval '7 days'",
    );
    await client.query("COMMIT");
    return { recorded: true, momentId: report.momentId };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    engine?.store.close();
    if (directory) rmSync(directory, { recursive: true, force: true });
    client.release();
  }
}
