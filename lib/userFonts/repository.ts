import "server-only";
import { createAdminClient } from "../supabase/admin";
import { UserFontError, type UserFont } from "./types";
export interface FontRepository {
 list(owner:string):Promise<UserFont[]>;
 get(owner:string,hash:string):Promise<UserFont|null>;
 add(owner:string,font:Omit<UserFont,"id">,bytes:Uint8Array):Promise<UserFont>;
 remove(owner:string,hash:string):Promise<void>;
 bytes(owner:string,font:UserFont):Promise<Uint8Array>;
}
function row(value:unknown):UserFont {
 if(!value || typeof value!=="object")throw new UserFontError("FONT_UNAVAILABLE");
 const v=value as Record<string,unknown>;
 if(typeof v.id!=="string" || typeof v.sha256!=="string" || !/^[a-f0-9]{64}$/.test(v.sha256) || typeof v.display_name!=="string" || typeof v.family_name!=="string" || !["ttf","otf"].includes(String(v.format)) || !["unicode","legacy_fm"].includes(String(v.kind)) || !["sinhala","english","both"].includes(String(v.script)) || typeof v.byte_size!=="number" || !Array.isArray(v.coverage) || !v.coverage.every(n=>Number.isInteger(n)) || typeof v.partial!=="boolean" || typeof v.legacy_eligible!=="boolean") throw new UserFontError("FONT_UNAVAILABLE");
 return {id:v.id,sha256:v.sha256,displayName:v.display_name,familyName:v.family_name,format:v.format as "ttf"|"otf",kind:v.kind as UserFont["kind"],script:v.script as UserFont["script"],byteSize:v.byte_size,coverage:v.coverage,partial:v.partial,legacyEligible:v.legacy_eligible};
}
export function fontRepository():FontRepository {
 const admin=createAdminClient(), bucket=admin.storage.from("user-fonts");
 const path=(owner:string,hash:string)=>owner+"/"+hash;
 const rpcError=(error:unknown):never=>{
   const message=error&&typeof error==="object"&&"message"in error?error.message:undefined;
   throw new UserFontError(message==="FONT_DUPLICATE"?"FONT_DUPLICATE":message==="FONT_LIMIT"?"FONT_LIMIT":"FONT_UNAVAILABLE");
 };
 return {
  async list(owner){const {data,error}=await admin.rpc("list_user_fonts",{p_owner:owner});if(error)rpcError(error);if(!Array.isArray(data))throw new UserFontError("FONT_UNAVAILABLE");return data.map(row);},
  async get(owner,hash){const {data,error}=await admin.rpc("get_user_font",{p_owner:owner,p_hash:hash});if(error)rpcError(error);if(!Array.isArray(data))throw new UserFontError("FONT_UNAVAILABLE");return data.length?row(data[0]):null;},
  async add(owner,font,bytes){
   const {data,error}=await admin.rpc("add_user_font",{p_owner:owner,p_font:font});if(error)rpcError(error);
   if(!Array.isArray(data)||!data.length)throw new UserFontError("FONT_UNAVAILABLE");
   const saved=row(data[0]);
   const upload=await bucket.upload(path(owner,font.sha256),bytes,{contentType:"font/"+font.format,upsert:false});
   if(upload.error){await admin.rpc("remove_user_font",{p_owner:owner,p_hash:font.sha256});throw new UserFontError("FONT_UNAVAILABLE");}
   return saved;
  },
  async remove(owner,hash){
   const {error}=await bucket.remove([path(owner,hash)]);if(error)throw new UserFontError("FONT_UNAVAILABLE");
   const result=await admin.rpc("remove_user_font",{p_owner:owner,p_hash:hash});if(result.error)rpcError(result.error);
  },
  async bytes(owner,font){
   const {data,error}=await bucket.download(path(owner,font.sha256));
   if(error||!data)throw new UserFontError("FONT_UNAVAILABLE");return new Uint8Array(await data.arrayBuffer());
  },
 };
}
