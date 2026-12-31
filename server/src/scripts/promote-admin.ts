import { z } from "zod";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { promoteExistingUser } from "../services/admin.service.js";
import { ApiError } from "../utils/api-error.js";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email()).safeParse(process.argv[2]);
if (!email.success || process.argv.length !== 3) {
  console.error("Usage: npm run admin:promote -- email@example.com");
  process.exitCode = 1;
} else {
  try {
    await connectDatabase();
    const result = await promoteExistingUser(email.data);
    console.log(result === "promoted" ? "Super admin role assigned." : "The account already has the super admin role.");
  } catch (error) {
    console.error(error instanceof ApiError ? error.message : "Unable to promote account. Check database availability.");
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}
