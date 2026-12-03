import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as schema from "./schema";

/** A Drizzle database with the SkillMirror schema. Services take this as a parameter
 *  so they work with the real database and with in-memory test databases alike. */
export type Db = BetterSQLite3Database<typeof schema>;
