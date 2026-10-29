export const DEFAULT_PROJECT_TITLE = "Untitled Caption Project";
export const TITLE_MAX = 120;
export const PROJECT_MAX = 100;
export const PAGE_DEFAULT = 20;
export const PAGE_MAX = 50;
// Shared with SQL: ECMAScript horizontal whitespace is trimmed. Controls/line separators are rejected first.
export const trimTitle = (value: string) =>
  value.replace(
    /^[ \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]+|[ \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]+$/gu,
    "",
  );
export function parseTitle(value: unknown, omitted = false): string {
  if (omitted && value === undefined) return DEFAULT_PROJECT_TITLE;
  if (
    typeof value !== "string" ||
    /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value)
  )
    throw new ProjectError("VALIDATION");
  const title = trimTitle(value);
  if (!title || [...title].length > TITLE_MAX)
    throw new ProjectError("VALIDATION");
  return title;
}
export const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function parseRevision(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 2147483647
  )
    throw new ProjectError("VALIDATION");
  return value;
}
export type ProjectCode =
  | "VALIDATION"
  | "NOT_FOUND"
  | "REVISION_CONFLICT"
  | "LIMIT_REACHED"
  | "PROJECT_UNSUPPORTED"
  | "PROJECT_REVISION_OVERFLOW"
  | "PROJECT_DELETE_JOB_LIMIT"
  | "PROJECT_DELETE_OWNER_DRIFT"
  | "PROJECT_DELETE_USAGE_DRIFT"
  | "PROJECT_DELETE_COMPLETION_DRIFT"
  | "BACKEND_FAILURE";
export const PROJECT_COPY = {
  PROJECT_REVISION_OVERFLOW: "This project cannot be changed further.",
  PROJECT_DELETE_JOB_LIMIT: "This project requires support to delete.",
  PROJECT_DELETE_OWNER_DRIFT: "Project deletion requires support.",
  PROJECT_DELETE_USAGE_DRIFT: "Project deletion requires support.",
  PROJECT_DELETE_COMPLETION_DRIFT: "Project deletion requires support.",
  VALIDATION: "Check the project details and try again.",
  NOT_FOUND: "Project not found.",
  REVISION_CONFLICT: "This project changed. Refresh and try again.",
  LIMIT_REACHED: "You have reached the project limit. Projects still being deleted count toward the limit until cleanup finishes.",
  PROJECT_UNSUPPORTED: "This project's content can't be duplicated.",
  BACKEND_FAILURE: "Projects are unavailable. Try again later.",
} as const;
export class ProjectError extends Error {
  constructor(readonly code: ProjectCode) {
    super(PROJECT_COPY[code]);
  }
}
export type SourceSummary = {
  fileName?: string;
  duration?: number;
  width?: number;
  height?: number;
  container?: string;
};
export type ProjectSummary = {
  id: string;
  title: string;
  updatedAt: string;
  revision: number;
  status: "draft" | "ready";
  source: SourceSummary;
};
export type Cursor = { updatedAt: string; id: string };
const timestamp = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(
      value,
    );
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const year = Number(match[1]),
    month = Number(match[2]),
    day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <=
      [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  );
};
export function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export function parseCursor(value: string | null): Cursor | null {
  if (value === null) return null;
  try {
    if (!/^[A-Za-z0-9_-]{1,512}$/.test(value)) throw 0;
    const c = JSON.parse(atob(value.replaceAll("-", "+").replaceAll("_", "/")));
    if (
      !c ||
      Object.keys(c).sort().join() !== "id,updatedAt" ||
      !isUuid(c.id) ||
      !timestamp(c.updatedAt)
    )
      throw 0;
    return { id: c.id, updatedAt: c.updatedAt };
  } catch {
    throw new ProjectError("VALIDATION");
  }
}
export function parseLimit(value: string | null): number {
  if (value === null) return PAGE_DEFAULT;
  if (!/^[1-9][0-9]?$/.test(value) || Number(value) > PAGE_MAX)
    throw new ProjectError("VALIDATION");
  return Number(value);
}
export function sourceSummary(value: unknown): SourceSummary {
  const out: SourceSummary = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const v = value as Record<string, unknown>;
  if (
    typeof v.fileName === "string" &&
    [...v.fileName].length <= 255 &&
    !/[\u0000-\u001f\u007f-\u009f\\/:]/u.test(v.fileName)
  )
    out.fileName = v.fileName;
  if (
    typeof v.container === "string" &&
    ["video/mp4", "video/quicktime", "video/webm"].includes(v.container)
  )
    out.container = v.container;
  for (const key of ["duration", "width", "height"] as const)
    if (
      typeof v[key] === "number" &&
      Number.isFinite(v[key]) &&
      v[key] > 0 &&
      v[key] <= (key === "duration" ? 86400 : 100000) &&
      (key === "duration" || Number.isInteger(v[key]))
    )
      out[key] = v[key];
  return out;
}
export function projectSummary(value: unknown): ProjectSummary {
  if (!value || typeof value !== "object")
    throw new ProjectError("BACKEND_FAILURE");
  const r = value as Record<string, unknown>;
  if (
    !isUuid(r.id) ||
    typeof r.title !== "string" ||
    !timestamp(r.updated_at) ||
    (r.status !== "draft" && r.status !== "ready")
  )
    throw new ProjectError("BACKEND_FAILURE");
  try {
    parseTitle(r.title);
    parseRevision(r.version);
  } catch {
    throw new ProjectError("BACKEND_FAILURE");
  }
  return {
    id: r.id,
    title: r.title,
    updatedAt: r.updated_at,
    revision: r.version as number,
    status: r.status,
    source: sourceSummary(r.source_metadata),
  };
}
