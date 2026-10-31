import "server-only";
import type { User } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { readControlText } from "../security/controlBody";
import { sameProjectOrigin } from "../projects/projectHttp";
import { createKeyChangeLimiter } from "../providerKeys/settings";
import { fontImportEnabled } from "./config";
import { fontRepository, type FontRepository } from "./repository";
import { validateFont } from "./validation";
import { logFontFault } from "./diagnostics";
import { FONT_LIMITS, FONT_MESSAGES, UserFontError } from "./types";
const limit=createKeyChangeLimiter();
export type FontOptions={verify?:()=>Promise<User>;enabled?:()=>boolean;repository?:()=>FontRepository;allowChange?:(owner:string)=>boolean;validate?:typeof validateFont};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function readBytes(request:Request) {
 const reader=request.body?.getReader();if(!reader){logFontFault("body_missing","BODY_MISSING",new Uint8Array(0));throw new UserFontError("FONT_INVALID");}
 const parts:Uint8Array[]=[];let size=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>FONT_LIMITS.bytes)throw new UserFontError("FONT_TOO_LARGE");parts.push(value);}}
 finally{void reader.cancel().catch(()=>undefined);reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}return bytes;
}
export function fontAction(method:"GET"|"POST"|"DELETE",options:FontOptions={},hash?:string) {
 return async(request:Request,user:User)=>{
  if(!(options.enabled??fontImportEnabled)())return json({error:"Not available"},404);
  try{
   if(method!=="GET"){
    if(!sameProjectOrigin(request))return json({error:"Invalid request"},400);
    if(!(options.allowChange??limit)(user.id))throw new UserFontError("FONT_RATE_LIMITED");
   }
   const repo=(options.repository??fontRepository)();
   if(hash!==undefined && !/^[a-f0-9]{64}$/.test(hash))throw new UserFontError("FONT_NOT_FOUND");
   if(method==="GET" && !hash)return json({enabled:true,fonts:await repo.list(user.id)});
   if(method==="POST"){
    if(request.headers.get("x-font-license")!=="true")throw new UserFontError("FONT_LICENSE_REQUIRED");
    const extension=request.headers.get("x-font-format")??"",kind=request.headers.get("x-font-kind");
    if(request.headers.get("content-type")!=="application/octet-stream"){logFontFault("header_content_type","HEADER_CONTENT_TYPE");throw new UserFontError("FONT_INVALID");}
    if(!["unicode","legacy_fm"].includes(kind??"")){logFontFault("header_kind","HEADER_KIND");throw new UserFontError("FONT_INVALID");}
    const bytes=await readBytes(request);
    const font=await(options.validate??validateFont)(bytes,extension,kind==="legacy_fm"?"legacy_fm":"unicode");
    if(request.headers.get("x-font-action")==="inspect")return json({font});
    if(kind==="legacy_fm" && request.headers.get("x-font-approved")!==font.sha256)throw new UserFontError("FONT_APPROVAL_REQUIRED");
    return json({font:await repo.add(user.id,font,bytes)},201);
   }
   if(!hash)throw new UserFontError("FONT_NOT_FOUND");
   const font=await repo.get(user.id,hash);if(!font)throw new UserFontError("FONT_NOT_FOUND");
   if(method==="DELETE"){if((await readControlText(request)).trim())throw new UserFontError("FONT_INVALID");await repo.remove(user.id,hash);return json({deleted:true});}
   const bytes=await repo.bytes(user.id,font);
   if(createHash("sha256").update(bytes).digest("hex")!==hash)throw new UserFontError("FONT_UNAVAILABLE");
   return new Response(bytes.slice().buffer,{headers:{"Content-Type":"font/"+font.format,"X-Content-Type-Options":"nosniff","Cache-Control":"private, max-age=31536000, immutable","Vary":"Cookie","ETag":'"'+hash+'"'}});
  }catch(error){
   const code=error instanceof UserFontError?error.code:"FONT_UNAVAILABLE";
   return json({error:FONT_MESSAGES[code],errorCode:code},code==="FONT_NOT_FOUND"?404:code==="FONT_RATE_LIMITED"?429:code==="FONT_UNAVAILABLE"||code==="FONT_VALIDATION_UNAVAILABLE"?503:400);
  }
 };
}
