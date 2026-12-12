/**
 * Create a real OWNER account in the development database so the admin console
 * can be captured from a genuine authenticated session.
 *
 * Not a fixture and not a backdoor: it uses the same table and the same password
 * hashing the login route verifies against, and it is removed afterwards by
 * cleanup-admin-session.mts.
 */
import { db } from "../src/lib/db";
import { hashSync } from "bcryptjs";
import { randomUUID } from "node:crypto";

const email = "grid-capture@example.invalid";
const password = "Grid-Capture-Password-123!";

await db.user.deleteMany({ where: { email } });
const user = await db.user.create({
  data: {
    id: randomUUID(),
    email,
    name: "Grid Capture",
    role: "OWNER",
    status: "active",
    passwordHash: hashSync(password, 12),
  },
  select: { id: true, email: true, role: true },
});

console.log(JSON.stringify({ ...user, password }));
process.exit(0);
