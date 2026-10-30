import { FONT_MESSAGES, FONT_LIMITS, UserFontError, type UserFont } from "./types";
export async function fontRequest(url:string,init:RequestInit={},transport:typeof fetch=fetch):Promise<unknown>{
 const response=await transport(url,{credentials:"same-origin",cache:"no-store",...init});
 const body:unknown=await response.json();
 if(!response.ok){const code=body&&typeof body==="object"&&"errorCode"in body&&typeof body.errorCode==="string"&&Object.hasOwn(FONT_MESSAGES,body.errorCode)?body.errorCode as keyof typeof FONT_MESSAGES:"FONT_UNAVAILABLE";throw new UserFontError(code);}
 return body;
}
export function fontMetadata(value:unknown):UserFont|null {
 if(!value||typeof value!=="object")return null;const v=value as Record<string,unknown>;
 if(typeof v.sha256!=="string"||!/^[a-f0-9]{64}$/.test(v.sha256)||typeof v.displayName!=="string"||v.displayName.length>80||v.familyName!=="Imported_"+v.sha256||!["ttf","otf"].includes(String(v.format))||!["unicode","legacy_fm"].includes(String(v.kind))||!["sinhala","english","both"].includes(String(v.script))||typeof v.byteSize!=="number"||v.byteSize>FONT_LIMITS.bytes||!Array.isArray(v.coverage)||!v.coverage.every(n=>Number.isInteger(n)&&n>=0&&n<=0x10ffff)||typeof v.partial!=="boolean"||typeof v.legacyEligible!=="boolean")return null;
 return {id:typeof v.id==="string"?v.id:"",sha256:v.sha256,displayName:v.displayName,familyName:v.familyName as string,format:v.format as UserFont["format"],kind:v.kind as UserFont["kind"],script:v.script as UserFont["script"],byteSize:v.byteSize,coverage:v.coverage,partial:v.partial,legacyEligible:v.legacyEligible};
}
export async function listFonts(transport:typeof fetch=fetch):Promise<{enabled:boolean;fonts:UserFont[]}> {
 const response=await transport("/api/user-fonts",{cache:"no-store",credentials:"same-origin"});
 if(response.status===404)return {enabled:false,fonts:[]};
 if(!response.ok)throw new UserFontError("FONT_UNAVAILABLE");
 const body:unknown=await response.json();
 if(!body||typeof body!=="object"||!("fonts"in body)||!Array.isArray(body.fonts))throw new UserFontError("FONT_UNAVAILABLE");
 const fonts=body.fonts.map(fontMetadata);if(fonts.some(font=>!font))throw new UserFontError("FONT_UNAVAILABLE");
 return {enabled:true,fonts:fonts.filter((font):font is UserFont=>font!==null)};
}
export async function browserFont(file:File,family:string):Promise<FontFace>{
 if(file.size>FONT_LIMITS.bytes)throw new UserFontError("FONT_TOO_LARGE");
 if(!/\.(ttf|otf)$/i.test(file.name))throw new UserFontError("FONT_INVALID");
 const face=new FontFace(family,await file.arrayBuffer());
 try{await face.load();}catch{throw new UserFontError("FONT_INVALID");}
 document.fonts.add(face);return face;
}
