import { afterEach, describe, expect, it, vi } from "vitest";
import type {User} from "@supabase/supabase-js";
import {createHash} from "node:crypto";
import {createFontsGet,createFontsPost} from "../../app/api/user-fonts/route";
import {createFontGet,createFontDelete} from "../../app/api/user-fonts/[hash]/route";
import {AuthenticationRequiredError} from "../auth/session";
import {FONT_LIMITS,UserFontError,type UserFont} from "./types";
import type {FontOptions} from "./actions";
import {fontImportEnabled} from "./config";
import type {FontRepository} from "./repository";
const bytes=new Uint8Array([0,1,2,3]),hash=createHash("sha256").update(bytes).digest("hex");
const font:UserFont={id:"offline",sha256:hash,displayName:"Synthetic",familyName:"Imported_"+hash,format:"ttf",kind:"unicode",script:"english",byteSize:4,coverage:[65],partial:true,legacyEligible:false};
function fixture(){
 const repository:FontRepository={list:vi.fn(async()=>[font]),get:vi.fn(async()=>font),add:vi.fn(async()=>font),remove:vi.fn(async()=>undefined),bytes:vi.fn(async()=>bytes)};
 const validate=vi.fn<NonNullable<FontOptions["validate"]>>(async()=>({...font}));
 return {repository,validate,options:{verify:async()=>({id:"owner-a"}) as User,enabled:()=>true,repository:()=>repository,validate,allowChange:()=>true}};
}
const context={params:Promise.resolve({hash})};
const request=(headers:Record<string,string>={},body:BodyInit=bytes)=>new Request("https://local.invalid/api/user-fonts",{method:"POST",body,headers:{Origin:"https://local.invalid","Content-Type":"application/octet-stream","x-font-format":"ttf","x-font-kind":"unicode","x-font-license":"true",...headers}});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
describe("owner-only exact-byte font routes",()=>{
 it("defaults off and only enables exact true",()=>{for(const value of ["","false","TRUE"]){vi.stubEnv("FONT_IMPORT_ENABLED",value);expect(fontImportEnabled()).toBe(false);}vi.stubEnv("FONT_IMPORT_ENABLED","true");expect(fontImportEnabled()).toBe(true);});
 it.each(["list","upload","bytes","delete"] as const)("feature off keeps %s absent without repository work",async kind=>{
  const f=fixture(),factory=vi.fn(()=>f.repository),options={...f.options,enabled:()=>false,repository:factory};
  const response=kind==="list"?await createFontsGet(options)(new Request("https://local.invalid")):kind==="upload"?await createFontsPost(options)(request()):kind==="bytes"?await createFontGet(options)(new Request("https://local.invalid"),context):await createFontDelete(options)(request(),context);
  expect(response.status).toBe(404);expect(await response.json()).toEqual({error:"Not available"});expect(factory).not.toHaveBeenCalled();
 });
 it.each([undefined,"false","TRUE"," true","1"])("flag %s disables every font route before repository access",async value=>{
  vi.stubEnv("FONT_IMPORT_ENABLED",value);
  const f=fixture(),repository=vi.fn(()=>f.repository);
  const options={verify:f.options.verify,repository};
  const responses=[
   await createFontsGet(options)(new Request("https://local.invalid")),
   await createFontsPost(options)(request()),
   await createFontGet(options)(new Request("https://local.invalid"),context),
   await createFontDelete(options)(request(),context),
  ];
  for(const response of responses){expect(response.status).toBe(404);expect(await response.json()).toEqual({error:"Not available"});}
  expect(repository).not.toHaveBeenCalled();
 });
 it("authenticates before reading body",async()=>{const f=fixture(),req=request();const response=await createFontsPost({...f.options,verify:async()=>{throw new AuthenticationRequiredError();}})(req);expect(response.status).toBe(401);expect(req.bodyUsed).toBe(false);expect(f.repository.add).not.toHaveBeenCalled();});
 it("checks same origin before reading bytes",async()=>{const f=fixture(),req=request({Origin:"https://other.invalid"});const response=await createFontsPost(f.options)(req);expect(response.status).toBe(400);expect(req.bodyUsed).toBe(false);expect(f.validate).not.toHaveBeenCalled();});
 it("requires license attestation",async()=>{const f=fixture(),response=await createFontsPost(f.options)(request({"x-font-license":"false"}));expect(response.status).toBe(400);expect(await response.json()).toMatchObject({errorCode:"FONT_LICENSE_REQUIRED"});expect(f.validate).not.toHaveBeenCalled();});
 it("caps actual streamed bytes independently of Content-Length",async()=>{const f=fixture(),response=await createFontsPost(f.options)(request({"Content-Length":"1"},new Uint8Array(FONT_LIMITS.bytes+1)));expect(response.status).toBe(400);expect(await response.json()).toMatchObject({errorCode:"FONT_TOO_LARGE"});expect(f.validate).not.toHaveBeenCalled();expect(f.repository.add).not.toHaveBeenCalled();});
 it("rate limits before reading bytes",async()=>{const f=fixture(),req=request();const response=await createFontsPost({...f.options,allowChange:()=>false})(req);expect(response.status).toBe(429);expect(req.bodyUsed).toBe(false);expect(f.validate).not.toHaveBeenCalled();});
 it("inspects without storing bytes",async()=>{const f=fixture(),response=await createFontsPost(f.options)(request({"x-font-action":"inspect"}));expect(response.status).toBe(200);expect(await response.json()).toEqual({font});expect(f.repository.add).not.toHaveBeenCalled();});
 it("stores the identical validated bytes for the verified owner",async()=>{const f=fixture();const response=await createFontsPost(f.options)(request());expect(response.status).toBe(201);expect(await response.json()).toEqual({font});const parsed=f.validate.mock.calls[0][0];expect(parsed).toEqual(bytes);expect(f.repository.add).toHaveBeenCalledExactlyOnceWith("owner-a",font,parsed);expect(vi.mocked(f.repository.add).mock.calls[0][2]).toBe(parsed);});
 it.each(["FONT_DUPLICATE","FONT_LIMIT"] as const)("returns fixed %s without provider diagnostics",async code=>{const f=fixture();vi.mocked(f.repository.add).mockRejectedValue(new UserFontError(code));const response=await createFontsPost(f.options)(request());expect(response.status).toBe(400);expect(await response.json()).toMatchObject({errorCode:code});});
 it("requires the exact hash approval for legacy save",async()=>{const f=fixture();f.validate.mockResolvedValue({...font,kind:"legacy_fm",script:"sinhala",legacyEligible:true});const response=await createFontsPost(f.options)(request({"x-font-kind":"legacy_fm"}));expect(response.status).toBe(400);expect(await response.json()).toMatchObject({errorCode:"FONT_APPROVAL_REQUIRED"});expect(f.repository.add).not.toHaveBeenCalled();});
 it("returns immutable private exact bytes with owner lookup, MIME and nosniff",async()=>{const f=fixture();const response=await createFontGet(f.options)(new Request("https://local.invalid/api/user-fonts/"+hash),context);expect(response.status).toBe(200);expect(response.headers.get("Content-Type")).toBe("font/ttf");expect(response.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");expect(response.headers.get("Vary")).toBe("Cookie");expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);expect(f.repository.get).toHaveBeenCalledExactlyOnceWith("owner-a",hash);expect(f.repository.bytes).toHaveBeenCalledExactlyOnceWith("owner-a",font);});
 it("foreign or missing hash does not read Storage bytes",async()=>{const f=fixture();vi.mocked(f.repository.get).mockResolvedValue(null);const response=await createFontGet(f.options)(new Request("https://local.invalid"),context);expect(response.status).toBe(404);expect(f.repository.bytes).not.toHaveBeenCalled();});
 it("rejects Storage hash corruption",async()=>{const f=fixture();vi.mocked(f.repository.bytes).mockResolvedValue(new Uint8Array([99]));const response=await createFontGet(f.options)(new Request("https://local.invalid"),context);expect(response.status).toBe(503);expect(await response.json()).toMatchObject({errorCode:"FONT_UNAVAILABLE"});});
 it("deletes only the verified owner's row/object through the repository",async()=>{const f=fixture();const response=await createFontDelete(f.options)(new Request("https://local.invalid/api/user-fonts/"+hash,{method:"DELETE",headers:{Origin:"https://local.invalid"}}),context);expect(response.status).toBe(200);expect(await response.json()).toEqual({deleted:true});expect(f.repository.remove).toHaveBeenCalledExactlyOnceWith("owner-a",hash);});
 it("does not return or log raw validation messages or file contents",async()=>{const logs=[vi.spyOn(console,"error").mockImplementation(()=>undefined),vi.spyOn(console,"warn").mockImplementation(()=>undefined)];const f=fixture();const marker="SENTINEL-PRIVATE-FONT-ERROR";f.validate.mockRejectedValue(new Error(marker));const response=await createFontsPost(f.options)(request({},marker));expect(response.status).toBe(503);expect(await response.json()).toEqual({error:"Imported fonts are unavailable. Try again later.",errorCode:"FONT_UNAVAILABLE"});for(const log of logs)expect(log).not.toHaveBeenCalled();});
});
