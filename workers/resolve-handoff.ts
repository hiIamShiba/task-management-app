import "server-only";
import { idSchema } from "../src/contracts/resources.ts";
import { resolveStoppedWorkerHandoff } from "../src/server/automation/delivery.ts";
import { closePool, getPool } from "../src/server/db/pool.ts";

try {
  const [flag, worker, owner, job, lease, ...rest] = process.argv.slice(2);
  if (flag !== "--worker-stopped" || rest.length)
    throw new Error("Confirm the identified worker has stopped");
  const workerId = idSchema.parse(worker);
  const claim = {
    user_id: idSchema.parse(owner),
    id: idSchema.parse(job),
    lease_token: idSchema.parse(lease),
  };
  if (!(await resolveStoppedWorkerHandoff(await getPool(), workerId, claim)))
    throw new Error("No matching handoff");
  console.log(
    JSON.stringify({
      code: "HANDOFF_RESOLVED_UNKNOWN",
      workerId,
      job: claim.id,
    }),
  );
} catch {
  console.error(JSON.stringify({ code: "HANDOFF_RESOLUTION_FAILED" }));
  process.exitCode = 1;
} finally {
  await closePool();
}
