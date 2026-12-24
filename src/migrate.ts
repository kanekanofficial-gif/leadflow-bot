import "dotenv/config";
import { migrate, pool } from "./db";

migrate()
  .then(() => console.log("Database schema is ready"))
  .catch((error: unknown) => {
    console.error("Migration failed", error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());