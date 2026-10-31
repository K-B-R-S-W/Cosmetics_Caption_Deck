import {afterEach,beforeEach,it,expect,vi} from "vitest";
import type {User} from "@supabase/supabase-js";
import {resolve} from "node:path";
import {Font,Glyph,Path} from "opentype.js";
import {createFontsPost} from "../../app/api/user-fonts/route";
import {parseInWorker} from "./validation";
import {FONT_MESSAGES} from "./types";
import type {FontOptions} from "./actions";
import type {FontRepository} from "./repository";
const marker="SENTINEL-PRIVATE-FONT-HEADERS-NAME-71e2";
beforeEach(()=>{vi.spyOn(console,"error").mockImplementation(()=>undefined);});
afterEach(()=>vi.restoreAllMocks());
function fixture(){
 const path=new Path();path.moveTo(0,0);path.lineTo(100,0);path.lineTo(100,100);path.close();
 return new Uint8Array(new Font({familyName:marker,styleName:"Regular",unitsPerEm:1000,ascender:800,descender:-200,glyphs:[new Glyph({name:".notdef",advanceWidth:500,path}),new Glyph({name:"A",unicode:65,advanceWidth:500,path})]}).toArrayBuffer());
}
function options():FontOptions {
 const repository:FontRepository={list:vi.fn(async()=>[]),get:vi.fn(async()=>null),add:vi.fn(async()=>{throw new Error(marker);}),remove:vi.fn(async()=>undefined),bytes:vi.fn(async()=>new Uint8Array())};
 return {enabled:()=>true,verify:async()=>({id:marker}) as User,allowChange:()=>true,repository:()=>repository};
}
function request(bytes:Uint8Array|null,overrides:Record<string,string|null>={}){
 const headers=new Headers({Origin:"https://local.invalid","Content-Type":"application/octet-stream","x-font-kind":"unicode","x-font-format":"otf","x-font-license":"true","x-font-action":"inspect",Authorization:marker,Cookie:marker});
 for(const [key,value]of Object.entries(overrides)){if(value===null)headers.delete(key);else headers.set(key,value);}
 const body=bytes===null?null:new Uint8Array(bytes.length);if(body&&bytes)body.set(bytes);
 return new Request("https://local.invalid/api/user-fonts",{method:"POST",headers,...(body===null?{}:{body})});
}
async function assertInvalid(response:Response){
 expect(response.status).toBe(400);expect(response.headers.get("Cache-Control")).toBe("no-store");
 expect(await response.json()).toEqual({error:FONT_MESSAGES.FONT_INVALID,errorCode:"FONT_INVALID"});
 expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(marker);
}
it.each([null,marker])("logs missing or wrong content type %s before reading any body",async value=>{
 const input=request(fixture(),{"content-type":value});await assertInvalid(await createFontsPost(options())(input));expect(input.bodyUsed).toBe(false);
 expect(console.error).toHaveBeenCalledExactlyOnceWith({stage:"header_content_type",reason:"HEADER_CONTENT_TYPE",byteLengthBucket:"unknown",tableCount:0});
});
it.each([null,marker])("logs missing or wrong font kind %s before reading any body",async value=>{
 const input=request(fixture(),{"x-font-kind":value});await assertInvalid(await createFontsPost(options())(input));expect(input.bodyUsed).toBe(false);
 expect(console.error).toHaveBeenCalledExactlyOnceWith({stage:"header_kind",reason:"HEADER_KIND",byteLengthBucket:"unknown",tableCount:0});
});
it("logs an absent request body without any header or account values",async()=>{
 await assertInvalid(await createFontsPost(options())(request(null)));
 expect(console.error).toHaveBeenCalledExactlyOnceWith({stage:"body_missing",reason:"BODY_MISSING",byteLengthBucket:"lt_1_mib",tableCount:0});
});
it("logs directory reason and only the four-byte magic for a corrupt named font",async()=>{
 const bytes=fixture();new DataView(bytes.buffer).setUint32(0,0);
 await assertInvalid(await createFontsPost(options())(request(bytes)));
 expect(console.error).toHaveBeenCalledExactlyOnceWith({stage:"directory",reason:"MAGIC",byteLengthBucket:"lt_1_mib",tableCount:new DataView(bytes.buffer).getUint16(4),magic:"00000000"});
});
it("classifies a real worker module-load failure as HTTP 503 unavailable",async()=>{
 const config=options();config.validate=async bytes=>{await parseInWorker(bytes,2,2000,{resolvePackage:()=>resolve("scratch/nonexistent-font-module-71e2.cjs")});throw new Error("Unexpected worker success");};
 const response=await createFontsPost(config)(request(fixture()));expect(response.status).toBe(503);
 expect(await response.json()).toEqual({error:FONT_MESSAGES.FONT_VALIDATION_UNAVAILABLE,errorCode:"FONT_VALIDATION_UNAVAILABLE"});
 expect(console.error).toHaveBeenCalledOnce();expect(vi.mocked(console.error).mock.calls[0]).toHaveLength(1);
 expect(vi.mocked(console.error).mock.calls[0][0]).toMatchObject({stage:"worker_require",reason:"MODULE_LOAD_FAILED"});
 expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(marker);
});
it("a successful named font never logs its name or request context",async()=>{
 const response=await createFontsPost(options())(request(fixture()));expect(response.status).toBe(200);
 const body=await response.json();expect(body.font.displayName).toBe(marker);expect(console.error).not.toHaveBeenCalled();
});
it("a throwing diagnostic sink cannot change the fixed response",async()=>{
 vi.mocked(console.error).mockImplementation(()=>{throw new Error(marker);});
 await assertInvalid(await createFontsPost(options())(request(fixture(),{"x-font-kind":marker})));
 expect(console.error).toHaveBeenCalledOnce();
});
