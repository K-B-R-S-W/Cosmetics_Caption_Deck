/** An in-memory stand-in for the service-role client, covering only what the storage code calls. */
type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null };

export function createFakeAdmin(rpcs: Record<string, (args: Record<string, unknown>) => Result> = {}) {
  const rows = new Map<string, Row>();
  const failNext = { write: false };
  function query() {
    const filters: [string, unknown][] = [];
    const inFilters: [string, unknown[]][] = [];
    let op: "select" | "update" | "delete" = "select";
    let patch: Row = {};
    const match = (r: Row) => filters.every(([c, v]) => r[c] === v) && inFilters.every(([c, vs]) => vs.includes(r[c]));
    const run = (): Result => {
      const hit = [...rows.values()].filter(match);
      if (op === "select") return { data: hit.map((r) => ({ ...r })), error: null };
      if (failNext.write) { failNext.write = false; return { data: null, error: { message: "write failed" } }; }
      for (const r of hit) {
        if (op === "update") Object.assign(r, patch);
        else rows.delete(String(r.project_id));
      }
      return { data: null, error: null };
    };
    const b = {
      select: () => b,
      eq: (c: string, v: unknown) => { filters.push([c, v]); return b; },
      in: (c: string, vs: unknown[]) => { inFilters.push([c, vs]); return b; },
      update: (p: Row) => { op = "update"; patch = p; return b; },
      delete: () => { op = "delete"; return b; },
      maybeSingle: async (): Promise<Result> => {
        const r = run();
        return { data: (r.data as Row[] | null)?.[0] ?? null, error: r.error };
      },
      upsert: async (p: Row): Promise<Result> => {
        if (failNext.write) { failNext.write = false; return { data: null, error: { message: "write failed" } }; }
        const id = String(p.project_id);
        rows.set(id, { media_key: null, media_size: null, media_type: null, media_name: null, media_modified: null, media_uploaded_at: null, thumb_key: null, ...rows.get(id), ...p });
        return { data: null, error: null };
      },
      then: (resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
    };
    return b;
  }
  const client = {
    from: (table: string) => {
      if (table !== "project_storage") throw new Error(`unexpected table ${table}`);
      return query();
    },
    rpc: async (name: string, args: Record<string, unknown>): Promise<Result> => {
      const handler = rpcs[name];
      return handler ? handler(args) : { data: [], error: null };
    },
  };
  return { client: client as never, rows, failNext };
}
