import "server-only";
import { Worker, type WorkerOptions } from "node:worker_threads";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { fontCoverageFlags } from "./coverage";
import { logFontFault, WORKER_FAILURE_REASONS, type WorkerStage, type DirectoryReason } from "./diagnostics";
export type { DirectoryReason } from "./diagnostics";
import { FONT_LIMITS, LATIN_POINTS, SINHALA_POINTS, UserFontError, type FontKind, type UserFont } from "./types";
import { uni2fm } from "../legacyFonts/converter";
import { LEGACY_GOLDEN_SENTENCES } from "../legacyFonts/goldenSentences";
import { CONS, IND, SIGN, PRE, approvedPrejoined, approvedConsonantSigns } from "../legacyFonts/mappingData";

const requirePackage = createRequire(import.meta.url);
const tableKeys = Object.values({...CONS,...IND,...SIGN,...PRE,...approvedPrejoined,...approvedConsonantSigns}).flatMap(value => Array.from(typeof value === "string" ? value : value.join("")).map(c => c.codePointAt(0)!));
const legacyKeys = [...new Set([...tableKeys,...LEGACY_GOLDEN_SENTENCES.flatMap(s => uni2fm(s.unicode).runs.filter(r => r.encoding === "fm").flatMap(r => Array.from(r.drawingText).map(c => c.codePointAt(0)!)))])];
export const LEGACY_REQUIRED_POINTS: readonly number[] = legacyKeys;
export class DirectoryValidationError extends UserFontError {
  constructor(readonly reason: DirectoryReason) { super("FONT_INVALID"); }
}
const invalid = (reason: DirectoryReason): never => { throw new DirectoryValidationError(reason); };
// Read-only preflight; no table bytes are changed or copied into an output font.
export function inspectDirectory(bytes: Uint8Array, extension: string) {
  if (bytes.length > FONT_LIMITS.bytes) throw new UserFontError("FONT_TOO_LARGE");
  if (bytes.length < 12 || !["ttf","otf"].includes(extension)) invalid("HEADER");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0);
  if ((extension === "ttf" && magic !== 0x00010000) || (extension === "otf" && magic !== 0x4f54544f)) invalid("MAGIC");
  const count = view.getUint16(4), directoryEnd = 12 + count * 16;
  if (!count || count > FONT_LIMITS.tables) invalid("TABLE_COUNT");
  if (directoryEnd > bytes.length) invalid("DIRECTORY_TRUNCATED");
  const tables = new Map<string, {offset:number; length:number}>();
  const ranges: Array<[number,number]> = [];
  for (let i=0;i<count;i++) {
    const at=12+i*16, tag=String.fromCharCode(...bytes.subarray(at,at+4));
    const offset=view.getUint32(at+8), length=view.getUint32(at+12);
    if (tables.has(tag) || !/^[ -~]{4}$/.test(tag) || offset%4 || offset<directoryEnd || length>bytes.length || offset>bytes.length-length) invalid("TABLE_RANGE");
    tables.set(tag,{offset,length}); if(length) ranges.push([offset,offset+length]);
  }
  ranges.sort((a,b)=>a[0]-b[0]);
  if (ranges.some((range,i)=>i>0 && range[0]<ranges[i-1][1])) invalid("TABLE_OVERLAP");
  for (const [tag,min] of [["cmap",4],["head",54],["hhea",36],["hmtx",4],["maxp",6],["name",6]] as const) if ((tables.get(tag)?.length??0)<min) invalid("REQUIRED_TABLE_LENGTH");
  const outline=extension==="ttf"?"glyf":"CFF ";
  if (!tables.get(outline)?.length || (extension==="ttf" && !tables.get("loca")?.length)) invalid("OUTLINE_TABLE");
  const glyphs=view.getUint16(tables.get("maxp")!.offset+4);
  if (!glyphs || glyphs>FONT_LIMITS.glyphs) invalid("GLYPH_COUNT");
  if (view.getUint32(tables.get("head")!.offset+12)!==0x5f0f3cf5) invalid("HEAD_MAGIC");
  return glyphs;
}
const workerSource = `
const { parentPort, workerData } = require("node:worker_threads");
let stage = "require";
try {
  const ot = require(workerData.module);
  if (typeof ot.parse !== "function") throw new Error();
  stage = "parse";
  const bytes = Uint8Array.from(workerData.bytes);
  const font = ot.parse(bytes.buffer);
  stage = "glyph_count";
  if (font.numGlyphs !== workerData.glyphs) throw new Error();
  stage = "coverage";
  const coverage = [];
  for (const point of workerData.points) {
    const glyph = font.charToGlyphIndex(String.fromCodePoint(point));
    if (!Number.isInteger(glyph) || glyph < 0 || glyph >= workerData.glyphs) throw new Error();
    if (glyph > 0) coverage.push(point);
  }
  stage = "names";
  const names = font.names.unicode?.fontFamily || font.names.windows?.fontFamily || font.names.macintosh?.fontFamily || {};
  const name = names.en || Object.values(names).find(v => typeof v === "string") || "Imported font";
  if (typeof name !== "string") throw new Error();
  parentPort.postMessage({ coverage, name });
} catch { parentPort.postMessage({ stage }); }
`;
export function resolveOpenTypeModule(dependencies:{cwd?:()=>string;exists?:(path:string)=>boolean;fallback?:()=>unknown}={}){
  const exists=dependencies.exists??existsSync;
  const direct=resolve((dependencies.cwd??process.cwd)(),"node_modules/opentype.js/dist/opentype.js");
  if(exists(direct))return direct;
  try{
    const fallback=(dependencies.fallback??(()=>requirePackage.resolve("opentype.js")))();
    if(typeof fallback==="string"&&isAbsolute(fallback)&&exists(fallback))return fallback;
  }catch{/* Missing packages and bundler IDs fail closed. */}
  throw new UserFontError("FONT_VALIDATION_UNAVAILABLE");
}
export async function parseInWorker(bytes: Uint8Array, glyphs: number, budgetMs: number = FONT_LIMITS.parseMs,
  dependencies: { resolvePackage?: () => string; startWorker?: (source:string,options:WorkerOptions)=>Worker } = {},
): Promise<{coverage:number[];name:string}> {
  return new Promise((resolve,reject) => {
    let settled=false;
    let worker: Worker;
    let modulePath:string;
    try { modulePath=(dependencies.resolvePackage??resolveOpenTypeModule)(); }
    catch { logFontFault("worker_require","PACKAGE_PATH_UNAVAILABLE",bytes);reject(new UserFontError("FONT_VALIDATION_UNAVAILABLE"));return; }
    try {
      worker=(dependencies.startWorker ?? ((source,options)=>new Worker(source,options)))(workerSource, {
        eval:true, execArgv:[], env:{}, stdout:true, stderr:true,
        resourceLimits:{maxOldGenerationSizeMb:64,stackSizeMb:4},
        workerData:{module:modulePath,bytes,glyphs,points:[...new Set([...LATIN_POINTS,...SINHALA_POINTS,...legacyKeys])]},
      });
    } catch { logFontFault("worker_require","WORKER_START_FAILED",bytes);reject(new UserFontError("FONT_VALIDATION_UNAVAILABLE"));return; }
    const finish=(data:unknown, unavailable=false, timeout=false) => {
      if(settled)return; settled=true; clearTimeout(timer); void worker.terminate().catch(()=>undefined);
      if (data && typeof data==="object" && !("stage" in data) && "coverage" in data && Array.isArray(data.coverage) && data.coverage.every(n=>Number.isInteger(n)&&n>=0&&n<=0x10ffff) && "name" in data && typeof data.name==="string") resolve({coverage:data.coverage,name:data.name});
      else {
        const stage:WorkerStage=data&&typeof data==="object"&&"stage"in data&&typeof data.stage==="string"&&Object.hasOwn(WORKER_FAILURE_REASONS,data.stage)?data.stage as WorkerStage:unavailable?"require":"parse";
        const reason=timeout?"PARSE_TIMEOUT":unavailable?"WORKER_RUNTIME_FAILED":data&&typeof data==="object"&&"stage"in data?WORKER_FAILURE_REASONS[stage]:"WORKER_PROTOCOL_INVALID";
        logFontFault(`worker_${stage}`,reason,bytes);
        reject(new UserFontError(timeout?"FONT_PARSE_TIMEOUT":unavailable||stage==="require"?"FONT_VALIDATION_UNAVAILABLE":"FONT_INVALID"));
      }
    };
    const timer=setTimeout(()=>finish(null,false,true),budgetMs);
    worker.once("message",data=>finish(data)); worker.once("error",()=>finish(null,true)); worker.once("exit",()=>finish(null,true));
  });
}
export async function validateFont(bytes: Uint8Array, extension:string, kind:FontKind): Promise<Omit<UserFont,"id">> {
  let glyphs:number;
  try{glyphs=inspectDirectory(bytes,extension);}catch(error){if(error instanceof DirectoryValidationError)logFontFault("directory",error.reason,bytes);throw error;}
  const {coverage,name}=await parseInWorker(bytes,glyphs);
  const covered=new Set(coverage);
  const has=(points:readonly number[])=>points.filter(p=>covered.has(p)).length;
  const si=has(SINHALA_POINTS), en=has(LATIN_POINTS);
  if (!si && !en) throw new UserFontError("FONT_NO_SCRIPT");
  if (kind==="legacy_fm" && !legacyKeys.every(p=>covered.has(p))) throw new UserFontError("FONT_LEGACY_KEYS");
  const sha256=createHash("sha256").update(bytes).digest("hex");
  const displayName=name.replace(/[\p{Cc}\p{Cf}<>]/gu,"").trim().slice(0,80)||"Imported font";
  const script=kind==="legacy_fm"?"sinhala":si&&en?"both":si?"sinhala":"english";
  const {sinhalaPartial,latinPartial}=fontCoverageFlags({coverage,script,kind});
  return {sha256,displayName,familyName:`Imported_${sha256}`,format:extension as "ttf"|"otf",kind,
    script,
    byteSize:bytes.length,coverage,legacyEligible:legacyKeys.every(p=>covered.has(p)),partial:sinhalaPartial||latinPartial};
}
