import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { pool } from "./db.js";
import { passwordHash } from "./core.js";
try {
  await pool.query(
    await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
  );
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    if (ADMIN_PASSWORD.length < 16)
      throw Error("Admin password must have at least 16 characters");
    await pool.query(
      "INSERT INTO users(id,email,password_hash,role) VALUES($1,$2,$3,'admin') ON CONFLICT(email) DO NOTHING",
      [
        randomUUID(),
        ADMIN_EMAIL.toLowerCase(),
        await passwordHash(ADMIN_PASSWORD),
      ],
    );
  }
  console.log("Schema initialized");
} finally {
  await pool.end();
}
