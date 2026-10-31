import {afterEach,beforeEach,it,expect,vi} from "vitest";
import {existsSync,mkdtempSync,writeFileSync,readdirSync,unlinkSync,rmdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve,isAbsolute,join} from "node:path";
import {createRequire} from "node:module";
import {Worker} from "node:worker_threads";
import {Font,Glyph,Path} from "opentype.js";
import {parseInWorker,resolveOpenTypeModule,validateFont} from "./validation";
import {logFontFault} from "./diagnostics";

const marker="SENTINEL-PRIVATE-FONT-NAME-71e2";
let directory:string;
beforeEach(()=>{directory=mkdtempSync(join(tmpdir(),"caption-font-test-"));vi.spyOn(console,"error").mockImplementation(()=>undefined);});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();for(const file of readdirSync(directory))unlinkSync(join(directory,file));rmdirSync(directory);});
function fixture(){
 const path=new Path();path.moveTo(0,0);path.lineTo(100,0);path.lineTo(100,100);path.close();
 return new Uint8Array(new Font({familyName:marker,styleName:"Regular",unitsPerEm:1000,ascender:800,descender:-200,glyphs:[new Glyph({name:".notdef",advanceWidth:500,path}),new Glyph({name:"A",unicode:65,advanceWidth:500,path})]}).toArrayBuffer());
}
function expected(bytes:Uint8Array,stage:string,reason:string){return {stage,reason,byteLengthBucket:"lt_1_mib",tableCount:new DataView(bytes.buffer).getUint16(4)};}
function assertPrivate(){
 const calls=vi.mocked(console.error).mock.calls;
 expect(calls).toHaveLength(1);expect(calls[0]).toHaveLength(1);
 expect(JSON.stringify(calls)).not.toContain(marker);
 expect(Object.keys(calls[0][0]).sort()).toEqual(["byteLengthBucket","reason","stage","tableCount"]);
}
it("resolves an existing absolute package file that Node can require",()=>{
 const fallback=vi.fn(()=>{throw new Error(marker);});const path=resolveOpenTypeModule({fallback});
 expect(isAbsolute(path)).toBe(true);expect(existsSync(path)).toBe(true);
 expect(typeof createRequire(import.meta.url)(path).parse).toBe("function");expect(fallback).not.toHaveBeenCalled();
});
it("accepts only an existing absolute fallback when the cwd package is absent",()=>{
 const actual=resolveOpenTypeModule();
 expect(resolveOpenTypeModule({cwd:()=>directory,fallback:()=>actual})).toBe(actual);
});
it.each([7490,"node_modules/opentype.js/dist/opentype.js","/missing-font-module-71e2.cjs"])("rejects invalid bundler or fallback value %s",value=>{
 expect(()=>resolveOpenTypeModule({cwd:()=>directory,fallback:()=>value})).toThrow(/^FONT_VALIDATION_UNAVAILABLE$/);
});
it("logs an unresolvable package as require/unavailable without its error message",async()=>{
 const bytes=fixture();await expect(parseInWorker(bytes,2,2000,{resolvePackage:()=>{throw new Error(marker);}})).rejects.toMatchObject({code:"FONT_VALIDATION_UNAVAILABLE",message:"FONT_VALIDATION_UNAVAILABLE"});
 expect(console.error).toHaveBeenCalledExactlyOnceWith(expected(bytes,"worker_require","PACKAGE_PATH_UNAVAILABLE"));assertPrivate();
});
it.each([
 {stage:"require",reason:"MODULE_LOAD_FAILED",module:null,code:"FONT_VALIDATION_UNAVAILABLE"},
 {stage:"parse",reason:"PARSE_FAILED",module:`exports.parse=()=>{throw new Error(${JSON.stringify(marker)})}`,code:"FONT_INVALID"},
 {stage:"glyph_count",reason:"GLYPH_COUNT_MISMATCH",module:"exports.parse=()=>({numGlyphs:999})",code:"FONT_INVALID"},
 {stage:"coverage",reason:"COVERAGE_INVALID",module:`exports.parse=()=>({numGlyphs:2,charToGlyphIndex(){throw new Error(${JSON.stringify(marker)})}})`,code:"FONT_INVALID"},
 {stage:"names",reason:"NAMES_INVALID",module:`exports.parse=()=>({numGlyphs:2,charToGlyphIndex(){return 0},get names(){throw new Error(${JSON.stringify(marker)})}})`,code:"FONT_INVALID"},
])("reports worker $stage exactly once with only fixed metadata",async({stage,reason,module,code})=>{
 const bytes=fixture(),path=resolve(directory,"module.cjs");if(module!==null)writeFileSync(path,module);
 await expect(parseInWorker(bytes,2,2000,{resolvePackage:()=>path})).rejects.toMatchObject({code,message:code});
 expect(console.error).toHaveBeenCalledExactlyOnceWith(expected(bytes,"worker_"+stage,reason));assertPrivate();
});
it("accepts a real synthetic named font without logging its name",async()=>{
 const result=await validateFont(fixture(),"otf","unicode");expect(result.displayName).toBe(marker);expect(console.error).not.toHaveBeenCalled();
});
it("keeps real parser failures FONT_INVALID without logging the font name",async()=>{
 const bytes=fixture(),view=new DataView(bytes.buffer);let corrupted=false;
 for(let i=0;i<view.getUint16(4);i++){
  const at=12+i*16;if(String.fromCharCode(...bytes.subarray(at,at+4))!=="cmap")continue;
  const offset=view.getUint32(at+8);bytes.fill(255,offset,offset+view.getUint32(at+12));corrupted=true;break;
 }
 expect(corrupted).toBe(true);await expect(validateFont(bytes,"otf","unicode")).rejects.toMatchObject({code:"FONT_INVALID",message:"FONT_INVALID"});
 expect(console.error).toHaveBeenCalledExactlyOnceWith(expected(bytes,"worker_parse","PARSE_FAILED"));assertPrivate();
});
it("reports constructor failure without changing its unavailable classification",async()=>{
 const bytes=fixture();await expect(parseInWorker(bytes,2,2000,{startWorker:()=>{throw new Error(marker);}})).rejects.toThrow(/^FONT_VALIDATION_UNAVAILABLE$/);
 expect(console.error).toHaveBeenCalledExactlyOnceWith(expected(bytes,"worker_require","WORKER_START_FAILED"));assertPrivate();
});
it("reports worker error events as fixed unavailable faults",async()=>{
 const bytes=fixture();await expect(parseInWorker(bytes,2,2000,{startWorker:()=>new Worker(`throw new Error(${JSON.stringify(marker)})`,{eval:true,execArgv:[],env:{}})})).rejects.toThrow(/^FONT_VALIDATION_UNAVAILABLE$/);
 expect(console.error).toHaveBeenCalledExactlyOnceWith(expected(bytes,"worker_require","WORKER_RUNTIME_FAILED"));assertPrivate();
});
it("keeps the two-second timeout and logs no raw worker data",async()=>{
 vi.useFakeTimers();const bytes=fixture();
 const outcome=parseInWorker(bytes,2,2000,{startWorker:()=>new Worker("while(true){}",{eval:true,execArgv:[],env:{}})}).catch((error:unknown)=>error);
 await vi.advanceTimersByTimeAsync(2000);expect(await outcome).toMatchObject({code:"FONT_PARSE_TIMEOUT",message:"FONT_PARSE_TIMEOUT"});
 expect(console.error).toHaveBeenCalledExactlyOnceWith(expected(bytes,"worker_parse","PARSE_TIMEOUT"));assertPrivate();expect(vi.getTimerCount()).toBe(0);
});
it.each([{size:0,bucket:"lt_1_mib"},{size:1048576,bucket:"lt_4_mib"},{size:4194304,bucket:"gte_4_mib"}])("reports only bucket $bucket at byte size $size",({size,bucket})=>{
 logFontFault("worker_parse","PARSE_FAILED",new Uint8Array(size));
 expect(console.error).toHaveBeenCalledExactlyOnceWith({stage:"worker_parse",reason:"PARSE_FAILED",byteLengthBucket:bucket,tableCount:0});assertPrivate();
});
