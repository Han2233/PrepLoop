/**
 * Drizzle schema entry point. drizzle-kit reads this file (see drizzle.config.ts).
 *
 * Tables are added by roadmap task M0-02 onward, following docs/data-model.md:
 * - one file per aggregate (e.g. projects.ts, interviews.ts), re-exported here;
 * - every user-owned table has a non-null `ownerId`;
 * - columns are camelCase in TS and snake_case in SQL (`casing: 'snake_case'`).
 */
export {};
