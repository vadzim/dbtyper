import { migration } from "dbtyper"

// RUN-44, RUN-45: an untyped migration module. dbtyper does not parse `PARTITION BY` / `PARTITION OF`, so postgrator
// runs `generateSql()` unchanged and the chain types the parent table by `effect()`, DDL that states what the SQL does.
export const generateSql = () =>
	migration(`
  create table public.events (
    id bigint not null,
    at timestamptz not null
  ) partition by range (at);
  create table public.events_2026 partition of public.events
    for values from ('2026-01-01') to ('2027-01-01');
`)

export const effect = () => migration(`create table public.events (id bigint not null, at timestamptz not null);`)
