import { Pool } from "pg";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000
});

export type LeadStatus = "new" | "in_progress" | "qualified" | "won" | "lost";

export interface Lead {
  id: number;
  title: string;
  details: string;
  source_user_id: string;
  source_username: string | null;
  assigned_to: string | null;
  status: LeadStatus;
  created_at: Date;
}

export async function migrate(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS leads (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      source_user_id TEXT NOT NULL,
      source_username TEXT,
      assigned_to TEXT,
      status TEXT NOT NULL DEFAULT 'new'
        CHECK (status IN ('new','in_progress','qualified','won','lost')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS leads_status_created_idx ON leads(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS leads_assigned_idx ON leads(assigned_to);
    CREATE TABLE IF NOT EXISTS lead_events (
      id BIGSERIAL PRIMARY KEY,
      lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export async function createLead(input: {
  title: string; details: string; userId: string; username?: string;
}): Promise<Lead> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<Lead>(
      `INSERT INTO leads(title,details,source_user_id,source_username)
       VALUES($1,$2,$3,$4) RETURNING *`,
      [input.title, input.details, input.userId, input.username ?? null]
    );
    const lead = result.rows[0];
    await client.query(
      "INSERT INTO lead_events(lead_id,actor_id,event_type) VALUES($1,$2,'created')",
      [lead.id, input.userId]
    );
    await client.query("COMMIT");
    return lead;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listLeads(limit = 10): Promise<Lead[]> {
  const result = await pool.query<Lead>(
    "SELECT * FROM leads ORDER BY created_at DESC LIMIT $1",
    [Math.min(Math.max(limit, 1), 50)]
  );
  return result.rows;
}

export async function updateLeadStatus(id: number, status: LeadStatus, actorId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      "UPDATE leads SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING id",
      [status, id]
    );
    if (!updated.rowCount) throw new Error("Lead not found");
    await client.query(
      "INSERT INTO lead_events(lead_id,actor_id,event_type,payload) VALUES($1,$2,'status_changed',$3)",
      [id, actorId, JSON.stringify({ status })]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}