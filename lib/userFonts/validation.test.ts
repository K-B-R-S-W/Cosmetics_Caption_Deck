import { describe, it, expect, vi, afterEach } from "vitest";
import { Worker } from "node:worker_threads";
import { Font, Glyph, Path } from "opentype.js";
import { inspectDirectory, validateFont, parseInWorker, LEGACY_REQUIRED_POINTS } from "./validation";
import { FONT_LIMITS, LATIN_POINTS, SINHALA_POINTS } from "./types";
import { CONS, IND, SIGN, PRE, approvedPrejoined, approvedConsonantSigns } from "../legacyFonts/mappingData";
afterEach(()=>{ vi.useRealTimers(); });
function fixture(points:readonly number[] = [65]) {
  const path=new Path(); path.moveTo(0,0);path.lineTo(100,0);path.lineTo(100,100);path.close();
  return new Uint8Array(new Font({familyName:"Synthetic Fixture",styleName:"Regular",unitsPerEm:1000,ascender:800,descender:-200,
    glyphs:[new Glyph({name:".notdef",advanceWidth:500,path}),...points.map((unicode,i)=>new Glyph({name:"g"+i,unicode,advanceWidth:500,path}))]}).toArrayBuffer());
}
function table(bytes:Uint8Array,tag:string) {
  const view=new DataView(bytes.buffer);
  for(let i=0;i<view.getUint16(4);i++){const at=12+i*16;if(String.fromCharCode(...bytes.subarray(at,at+4))===tag)return at;}
  throw new Error("Missing fixture table");
}
describe("bounded exact-byte font validation",()=>{
  it("covers the exact intended Latin letters, digits and punctuation including both straight quotes",()=>{
    const expected = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,!?;:'()-/"].map(c=>c.codePointAt(0)!);
    expected.push(0x22);
    expect([...LATIN_POINTS].sort((a,b)=>a-b)).toEqual([...new Set(expected)].sort((a,b)=>a-b));
    for (const point of [0x22,0x27,0x20,0x2e,0x2c,0x21,0x3f,0x3b,0x3a,0x28,0x29,0x2d,0x2f]) expect(LATIN_POINTS).toContain(point);
  });
  it("parses a valid minimal synthetic OTF without DOM and leaves every byte intact",async()=>{
    const bytes=fixture(), before=bytes.slice();const result=await validateFont(bytes,"otf","unicode");
    expect(result.script).toBe("english");expect(result.coverage).toContain(65);expect(result.partial).toBe(true);
    expect(result.displayName).toBe("Synthetic Fixture");expect(bytes).toEqual(before);
  });
  it.each(["truncated","bad offsets","huge table count","zero cmap","missing required table","overlap","huge glyph count","bad magic"] as const)("rejects %s with only a fixed error",async kind=>{
    const valid=fixture();
    await expect(validateFont(valid,"otf","unicode")).resolves.toMatchObject({script:"english",coverage:[65]});
    const bytes=valid.slice(); const view=new DataView(bytes.buffer);
    let input=bytes;
    if(kind==="truncated")input=bytes.slice(0,20);
    if(kind==="bad offsets")view.setUint32(table(bytes,"cmap")+8,bytes.length+4);
    if(kind==="huge table count")view.setUint16(4,65535);
    if(kind==="zero cmap")view.setUint32(table(bytes,"cmap")+12,0);
    if(kind==="missing required table")bytes.set(new TextEncoder().encode("xxxx"),table(bytes,"name"));
    if(kind==="overlap")view.setUint32(table(bytes,"cmap")+8,view.getUint32(table(bytes,"head")+8));
    if(kind==="huge glyph count")view.setUint16(view.getUint32(table(bytes,"maxp")+8)+4,65535);
    if(kind==="bad magic")view.setUint32(0,0);
    const reasons = {truncated:"DIRECTORY_TRUNCATED","bad offsets":"TABLE_RANGE","huge table count":"TABLE_COUNT","zero cmap":"REQUIRED_TABLE_LENGTH","missing required table":"REQUIRED_TABLE_LENGTH",overlap:"TABLE_OVERLAP","huge glyph count":"GLYPH_COUNT","bad magic":"MAGIC"};
    expect(()=>inspectDirectory(input,"otf")).toThrow(/^FONT_INVALID$/);
    try { inspectDirectory(input,"otf"); throw new Error("Expected directory rejection"); }
    catch(error) { expect(error).toMatchObject({code:"FONT_INVALID",reason:reasons[kind]}); }
    await expect(validateFont(input,"otf","unicode")).rejects.toThrow(/^FONT_INVALID$/);
  });
  it("rejects a valid directory with corrupt cmap data without leaking parser diagnostics",async()=>{
    const bytes=fixture();const view=new DataView(bytes.buffer);const offset=view.getUint32(table(bytes,"cmap")+8);
    bytes.fill(255,offset,offset+view.getUint32(table(bytes,"cmap")+12));
    await expect(validateFont(bytes,"otf","unicode")).rejects.toThrow(/^FONT_INVALID$/);
  });
  it.each(["woff2","exe","ttf"])("rejects extension/magic mismatch %s",async extension=>{
    await expect(validateFont(fixture(),extension,"unicode")).rejects.toThrow(/^FONT_INVALID$/);
  });
  it("rejects oversize before parsing",()=>expect(()=>inspectDirectory(new Uint8Array(FONT_LIMITS.bytes+1),"otf")).toThrow("FONT_TOO_LARGE"));
  it("rejects fonts without either script",async()=>{await expect(validateFont(fixture([0x400]),"otf","unicode")).rejects.toThrow("FONT_NO_SCRIPT");});
  it.each([
    {points:SINHALA_POINTS,script:"sinhala",partial:false},
    {points:LATIN_POINTS,script:"english",partial:false},
    {points:[...LATIN_POINTS,...SINHALA_POINTS],script:"both",partial:false},
    {points:[65,0x0d85],script:"both",partial:true},
  ])("detects $script coverage and partial=$partial",async({points,script,partial})=>{
    const result=await validateFont(fixture(points),"otf","unicode");expect(result.script).toBe(script);expect(result.partial).toBe(partial);
  });
  it("requires existing mapped keys for legacy and never changes the mapping",async()=>{
    await expect(validateFont(fixture([65]),"otf","legacy_fm")).rejects.toThrow("FONT_LEGACY_KEYS");
    const result=await validateFont(fixture(LEGACY_REQUIRED_POINTS),"otf","legacy_fm");expect(result.kind).toBe("legacy_fm");expect(result.script).toBe("sinhala");
  });
  it("terminates worker parsing at the wall-clock budget",async()=>{
    const bytes=fixture(); const count=inspectDirectory(bytes,"otf");
    await expect(parseInWorker(bytes,count,0)).rejects.toThrow("FONT_PARSE_TIMEOUT");
  });
});

describe("worker failure isolation",()=>{
  it.each(["constructor","missing package"] as const)("returns a fixed unavailable code for synchronous %s failure",async kind=>{
    const bytes=fixture(),glyphs=inspectDirectory(bytes,"otf");
    const failure=()=>{throw new Error("SENTINEL-INTERNAL-WORKER-ERROR");};
    const dependencies=kind==="constructor"?{startWorker:failure}:{resolvePackage:failure};
    await expect(parseInWorker(bytes,glyphs,2000,dependencies)).rejects.toMatchObject({code:"FONT_VALIDATION_UNAVAILABLE",message:"FONT_VALIDATION_UNAVAILABLE"});
  });
  it("returns a fixed unavailable code when the worker emits an error",async()=>{
    const bytes=fixture(),glyphs=inspectDirectory(bytes,"otf");
    await expect(parseInWorker(bytes,glyphs,2000,{startWorker:()=>new Worker('throw new Error("SENTINEL-WORKER-ERROR")',{eval:true,execArgv:[]})})).rejects.toMatchObject({code:"FONT_VALIDATION_UNAVAILABLE",message:"FONT_VALIDATION_UNAVAILABLE"});
  });
  it("terminates a deliberately nonterminating worker at the actual two-second budget",async()=>{
    vi.useFakeTimers();
    const bytes=fixture(),glyphs=inspectDirectory(bytes,"otf");
    let settled=false;
    const outcome=parseInWorker(bytes,glyphs,2000,{startWorker:()=>new Worker('while(true) {}',{eval:true,execArgv:[]})}).then(value=>{settled=true;return value;},(error:unknown)=>{settled=true;return error;});
    await vi.advanceTimersByTimeAsync(1999);expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toMatchObject({code:"FONT_PARSE_TIMEOUT",message:"FONT_PARSE_TIMEOUT"});
    expect(vi.getTimerCount()).toBe(0);
  });
});

// Synthetic sfnt TTF: reuse only writer-generated metadata/cmap, with two empty
// TrueType outline glyphs and a matching loca/maxp, never a third-party font.
function ttfFixture() {
  const otf=fixture(), original=new DataView(otf.buffer);
  const tables=new Map<string,Uint8Array>();
  for(let i=0;i<original.getUint16(4);i++){
    const at=12+i*16,tag=String.fromCharCode(...otf.subarray(at,at+4));
    if(tag!=="CFF ")tables.set(tag,otf.slice(original.getUint32(at+8),original.getUint32(at+8)+original.getUint32(at+12)));
  }
  const maxp=new Uint8Array(32);new DataView(maxp.buffer).setUint32(0,0x00010000);new DataView(maxp.buffer).setUint16(4,2);tables.set("maxp",maxp);
  tables.set("glyf",new Uint8Array(20));const loca=new Uint8Array(6);new DataView(loca.buffer).setUint16(2,5);new DataView(loca.buffer).setUint16(4,10);tables.set("loca",loca);
  const head=tables.get("head")!;new DataView(head.buffer).setInt16(50,0);new DataView(head.buffer).setUint32(8,0);
  const entries=[...tables].sort(([a],[b])=>a.localeCompare(b));
  let size=12+entries.length*16;for(const [,bytes]of entries)size+=(bytes.length+3)&~3;
  const out=new Uint8Array(size),view=new DataView(out.buffer);view.setUint32(0,0x00010000);view.setUint16(4,entries.length);
  const pow=2**Math.floor(Math.log2(entries.length));view.setUint16(6,pow*16);view.setUint16(8,Math.log2(pow));view.setUint16(10,entries.length*16-pow*16);
  let offset=12+entries.length*16;
  entries.forEach(([tag,bytes],i)=>{
    const at=12+i*16;out.set(new TextEncoder().encode(tag),at);view.setUint32(at+8,offset);view.setUint32(at+12,bytes.length);out.set(bytes,offset);
    let checksum=0;for(let n=0;n<((bytes.length+3)&~3);n+=4)checksum=(checksum+view.getUint32(offset+n))>>>0;
    view.setUint32(at+4,checksum);offset+=(bytes.length+3)&~3;
  });
  let sum=0;for(let n=0;n<out.length;n+=4)sum=(sum+view.getUint32(n))>>>0;
  const headAt=table(out,"head");view.setUint32(view.getUint32(headAt+8)+8,(0xb1b0afba-sum)>>>0);
  return out;
}
it("accepts a valid synthetic TTF without changing its bytes",async()=>{
  const bytes=ttfFixture(),before=bytes.slice();
  const result=await validateFont(bytes,"ttf","unicode");
  expect(result.script).toBe("english");expect(result.coverage).toEqual([65]);
  expect(result.displayName).toBe("Synthetic Fixture");expect(bytes).toEqual(before);
});
it("derives a unique complete key set from scalar and paired mapping entries",()=>{
  expect(LEGACY_REQUIRED_POINTS.length).toBeGreaterThan(0);
  expect(new Set(LEGACY_REQUIRED_POINTS).size).toBe(LEGACY_REQUIRED_POINTS.length);
  for(const point of LEGACY_REQUIRED_POINTS){expect(Number.isInteger(point)).toBe(true);expect(point).toBeGreaterThanOrEqual(0);expect(point).toBeLessThanOrEqual(0x10ffff);}
  for(const character of ["f","a","d","!","ff"[0]])expect(LEGACY_REQUIRED_POINTS).toContain(character.codePointAt(0));
  for(const mapping of [CONS,IND,SIGN,approvedPrejoined,approvedConsonantSigns]){
    const firstKey=Array.from(Object.values(mapping)[0])[0].codePointAt(0)!;
    expect(LEGACY_REQUIRED_POINTS).toContain(firstKey);
  }
});
it("handles PRE pairs with empty suffixes without adding undefined or losing repeated f",()=>{
  const emptyPairs=Object.values(PRE).filter(pair=>pair[1]==="");
  expect(emptyPairs).toContainEqual(["f",""]);
  expect(emptyPairs).toContainEqual(["ff",""]);
  for(const pair of emptyPairs)for(const char of pair.join(""))expect(LEGACY_REQUIRED_POINTS).toContain(char.codePointAt(0));
  expect(LEGACY_REQUIRED_POINTS).not.toContain(undefined);
  expect(LEGACY_REQUIRED_POINTS).not.toContain(NaN);
});
it("rejects an English-only font marked legacy with FONT_LEGACY_KEYS",async()=>{
  const bytes=fixture(LATIN_POINTS);
  await expect(validateFont(bytes,"otf","unicode")).resolves.toMatchObject({script:"english",partial:false});
  await expect(validateFont(bytes,"otf","legacy_fm")).rejects.toThrow(/^FONT_LEGACY_KEYS$/);
});
it("accepts a synthetic font at the 16384 glyph cap within the existing parse budget",async()=>{
  const bytes=fixture(Array.from({length:FONT_LIMITS.glyphs-1},(_,i)=>i+32));
  expect(bytes.length).toBeLessThanOrEqual(FONT_LIMITS.bytes);
  expect(inspectDirectory(bytes,"otf")).toBe(16384);
  const start=performance.now();
  const result=await validateFont(bytes,"otf","unicode");
  const elapsed=performance.now()-start;
  console.log("FONT_GLYPH_CAP_PARSE",JSON.stringify({glyphs:16384,bytes:bytes.length,elapsedMs:elapsed}));
  expect(result.script).toBe("both");expect(result.coverage).toContain(65);
  expect(elapsed).toBeLessThan(FONT_LIMITS.parseMs);
});
