import { NextResponse } from "next/server";
import { getPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const pool = await getPool();
    const {
      rows: [row],
    } = await pool.query<{ ready: boolean }>(
      "SELECT to_regclass('app.users') IS NOT NULL AS ready",
    );
    if (!row?.ready) {
      return NextResponse.json(
        { status: "not_ready", database: "schema_missing" },
        {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
    return NextResponse.json(
      { status: "ready", database: "ok" },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return NextResponse.json(
      { status: "not_ready", database: "unavailable" },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
