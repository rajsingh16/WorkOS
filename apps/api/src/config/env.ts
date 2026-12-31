
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const rootEnvPath = fileURLToPath(
  new URL("../../../../.env", import.meta.url),
);

config({ path: rootEnvPath });
if (process.env.NODE_ENV === "test") {
  config({ path: fileURLToPath(new URL("../../../../.env.test", import.meta.url)), override: true });
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!testDatabaseUrl || !/workos_test(?:$|[?])/i.test(testDatabaseUrl) || /workos_db(?:$|[?])/i.test(testDatabaseUrl)) {
    throw new Error("NODE_ENV=test requires TEST_DATABASE_URL targeting the workos_test database.");
  }
  process.env.DATABASE_URL = testDatabaseUrl;
}

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  PORT: z.coerce.number().int().refine((value) => value > 0 || process.env.NODE_ENV === "test", "PORT must be positive outside tests").default(4000),

  DATABASE_URL: z.string().trim().min(1, "DATABASE_URL is required"),

  CORS_ORIGIN: z.string().url().default("http://localhost:5173"),

  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),

  ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(3600)
    .default(900),

  REFRESH_TOKEN_TTL_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(90)
    .default(30),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error("Invalid environment configuration:");
  console.error(result.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = result.data;
