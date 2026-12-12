/**
 * Remove the temporary capture account.
 *
 * The console screenshots were taken from a real authenticated session, which
 * required a real user row. Leaving it behind would be an undocumented account
 * with OWNER rights, so it is removed immediately after capture.
 */
import { db } from "../src/lib/db.ts";

const deleted = await db.user.deleteMany({ where: { email: "grid-capture@example.invalid" } });
console.log(`removed ${deleted.count} capture account(s)`);
process.exit(0);
