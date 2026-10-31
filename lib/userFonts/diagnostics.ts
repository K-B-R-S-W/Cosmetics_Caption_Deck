import "server-only";

export const DIRECTORY_REASONS = ["FILE_SIZE","HEADER","MAGIC","TABLE_COUNT","DIRECTORY_TRUNCATED","TABLE_RANGE","TABLE_OVERLAP","REQUIRED_TABLE_LENGTH","OUTLINE_TABLE","GLYPH_COUNT","HEAD_MAGIC"] as const;
export type DirectoryReason = typeof DIRECTORY_REASONS[number];
export const WORKER_FAILURE_REASONS = {
 require:"MODULE_LOAD_FAILED",parse:"PARSE_FAILED",glyph_count:"GLYPH_COUNT_MISMATCH",coverage:"COVERAGE_INVALID",names:"NAMES_INVALID",
} as const;
export type WorkerStage = keyof typeof WORKER_FAILURE_REASONS;
type Stage = "header_content_type" | "header_kind" | "body_missing" | "directory" | `worker_${WorkerStage}`;
type Reason = DirectoryReason | typeof WORKER_FAILURE_REASONS[WorkerStage] | "HEADER_CONTENT_TYPE" | "HEADER_KIND" | "BODY_MISSING" | "PACKAGE_PATH_UNAVAILABLE" | "WORKER_START_FAILED" | "WORKER_RUNTIME_FAILED" | "WORKER_PROTOCOL_INVALID" | "PARSE_TIMEOUT";

// Only fixed vocabulary and coarse numeric structure reach the console sink.
// Directory magic is the explicitly permitted four-byte exception.
export function logFontFault(stage:Stage,reason:Reason,bytes?:Uint8Array){
 const size=bytes?.byteLength;
 const byteLengthBucket=size===undefined?"unknown":size<1048576?"lt_1_mib":size<4194304?"lt_4_mib":"gte_4_mib";
 const tableCount=bytes&&bytes.byteLength>=6?new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint16(4):0;
 const event={stage,reason,byteLengthBucket,tableCount,...(stage==="directory"?{magic:bytes&&bytes.byteLength>=4?Array.from(bytes.subarray(0,4),value=>value.toString(16).padStart(2,"0")).join(""):"unavailable"}:{})};
 try{console.error(event);}catch{/* Diagnostics must never change the response. */}
}
