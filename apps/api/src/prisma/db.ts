import { readFileSync } from "node:fs";
import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import { env } from "../config/env.js";
import type { Contract } from "../../../../prisma/contract.d.ts";

const contractUrl = new URL("../../../../prisma/contract.json", import.meta.url);
const rawContract = JSON.parse(readFileSync(contractUrl, "utf8")) as unknown;
const contractJson =
  typeof rawContract === "object" &&
  rawContract !== null &&
  "default" in rawContract
    ? (rawContract as { default: unknown }).default
    : rawContract;

export const contract = contractFromJson<Contract>(contractJson);

export const db = postgres({
  contract,
  url: env.DATABASE_URL,
});