import {afterEach,describe,it,expect,vi} from "vitest";
import type {User} from "@supabase/supabase-js";
import {createHash} from "node:crypto";
import {createFontsGet,createFontsPost} from "../../app/api/user-fonts/route";
import {createFontGet,createFontDelete} from "../../app/api/user-fonts/[hash]/route";
import {AuthenticationRequiredError} from "../auth/session";
import type {FontOptions} from "./actions";
import type {FontRepository} from "./repository";
import type {UserFont} from "./types";
const bytes=new Uint8Array([1,2,3,4]),hash=createHash("sha256").update(bytes).digest("hex");
const font:UserFont={id:"offline-font",sha256:hash,familyName:"Imported_"+hash,displayName:"Synthetic",format:"ttf",kind:"unicode",script:"english",byteSize:4,coverage:[65],partial:true,legacyEligible:false};
const methods=["list","bytes","upload","delete"] as const;
type Method=typeof methods[number];
function fixture(owner="owner-a"){
 const repository:FontRepository={
  list:vi.fn(async()=>[font]),get:vi.fn(async()=>font),
  add:vi.fn(async()=>font),remove:vi.fn(async()=>undefined),bytes:vi.fn(async()=>bytes),
 };
 const factory=vi.fn(()=>repository);
 const options:FontOptions={verify:async()=>({id:owner}) as User,enabled:()=>true,repository:factory,allowChange:()=>true};
 return {repository,factory,options};
}
function call(method:Method,options:FontOptions,origin="https://local.invalid"){
 const request=new Request("https://local.invalid/api/user-fonts"+(method==="bytes"||method==="delete"?"/"+hash:""),{
  method:method==="upload"?"POST":method==="delete"?"DELETE":"GET",
  headers:{Origin:origin,"Content-Type":"application/octet-stream","x-font-format":"ttf","x-font-kind":"unicode","x-font-license":"true"},
  ...(method==="upload"?{body:bytes}:{}),
 });
 const context={params:Promise.resolve({hash})};
 return method==="list"?createFontsGet(options)(request):method==="bytes"?createFontGet(options)(request,context):method==="upload"?createFontsPost(options)(request):createFontDelete(options)(request,context);
}
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks();});
describe("each imported-font route verifies its boundary",()=>{
 it.each(methods)("%s rejects signed-out callers with the fixed auth code before repository or Storage work",async method=>{
  const f=fixture();const response=await call(method,{...f.options,verify:async()=>{throw new AuthenticationRequiredError();}});
  expect(response.status).toBe(401);expect(await response.json()).toEqual({error:"Authentication required",errorCode:"AUTH_REQUIRED"});
  expect(response.headers.get("cache-control")).toBe("no-store");expect(f.factory).not.toHaveBeenCalled();
  for(const operation of Object.values(f.repository))expect(operation).not.toHaveBeenCalled();
 });
 it.each(["upload","delete"] as const)("%s rejects cross-origin requests before repository or Storage work",async method=>{
  const f=fixture();const response=await call(method,f.options,"https://other.invalid");
  expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"Invalid request"});
  expect(f.factory).not.toHaveBeenCalled();for(const operation of Object.values(f.repository))expect(operation).not.toHaveBeenCalled();
 });
 it.each(["upload","delete"] as const)("%s is rate-limited before repository or Storage work",async method=>{
  const f=fixture(),allowChange=vi.fn(()=>false);const response=await call(method,{...f.options,allowChange});
  expect(response.status).toBe(429);expect(await response.json()).toEqual({error:"Too many font changes. Wait a minute and try again.",errorCode:"FONT_RATE_LIMITED"});
  expect(allowChange).toHaveBeenCalledExactlyOnceWith("owner-a");expect(f.factory).not.toHaveBeenCalled();
  for(const operation of Object.values(f.repository))expect(operation).not.toHaveBeenCalled();
 });
 for(const value of [undefined,"","false","TRUE"," true","1"]){
  it.each(methods)("flag "+String(value)+" disables %s before repository or Storage access",async method=>{
   vi.stubEnv("FONT_IMPORT_ENABLED",value);const f=fixture();const options={...f.options};delete options.enabled;
   const response=await call(method,options);
   expect(response.status).toBe(404);expect(await response.json()).toEqual({error:"Not available"});
   expect(f.factory).not.toHaveBeenCalled();for(const operation of Object.values(f.repository))expect(operation).not.toHaveBeenCalled();
  });
 }
 it("owner A receives exact bytes and owner B cannot read A's hash",async()=>{
  const f=fixture();
  vi.mocked(f.repository.get).mockImplementation(async(owner,requestedHash)=>owner==="owner-a"&&requestedHash===hash?font:null);
  const own=await call("bytes",f.options);
  expect(own.status).toBe(200);expect(own.headers.get("content-type")).toBe("font/ttf");
  expect(own.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
  expect(own.headers.get("x-content-type-options")).toBe("nosniff");expect(own.headers.get("vary")).toBe("Cookie");
  expect(new Uint8Array(await own.arrayBuffer())).toEqual(bytes);
  expect(f.repository.bytes).toHaveBeenCalledExactlyOnceWith("owner-a",font);
  const foreign=await call("bytes",{...f.options,verify:async()=>({id:"owner-b"}) as User});
  expect(foreign.status).toBe(404);expect(await foreign.json()).toEqual({error:"This imported font is unavailable. A bundled font is used for display.",errorCode:"FONT_NOT_FOUND"});
  expect(f.repository.get).toHaveBeenLastCalledWith("owner-b",hash);
  expect(f.repository.bytes).toHaveBeenCalledOnce();
 });
});
