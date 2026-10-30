// @vitest-environment node
import {afterEach,it,expect,vi} from "vitest";
import {webcrypto} from "node:crypto";
import {Font,Glyph,Path} from "opentype.js";
import {ensureRenderingFontsLoaded,loadCaptionFont,resetFontLoadCacheForTests} from "../lib/fonts/fontLoader";
import {registerImportedFonts,FONT_INVENTORY} from "../lib/fonts/fontInventory";
import type {UserFont} from "../lib/userFonts/types";
const hashBytes=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",bytes))).map(n=>n.toString(16).padStart(2,"0")).join("");
function fixtureBytes(){
 const path=new Path();path.moveTo(0,0);path.lineTo(100,0);path.lineTo(100,100);path.close();
 return new Font({familyName:"Synthetic parity fixture",styleName:"Regular",unitsPerEm:1000,ascender:800,descender:-200,glyphs:[new Glyph({name:".notdef",advanceWidth:500,path}),new Glyph({name:"A",unicode:65,advanceWidth:500,path})]}).toArrayBuffer();
}
function install(){
 const sources:Array<{family:string;source:string|ArrayBuffer}>=[];
 class Face{status="loaded";constructor(public family:string,public source:string|ArrayBuffer){sources.push({family,source});}async load(){return this;}}
 vi.stubGlobal("FontFace",Face);vi.stubGlobal("crypto",webcrypto);
 vi.stubGlobal("document",{fonts:{add:vi.fn(),ready:Promise.resolve()}});
 return sources;
}
const fontFor=(sha256:string,size:number):UserFont=>({id:"fixture",sha256,displayName:"Fixture",familyName:"Imported_"+sha256,format:"otf",kind:"unicode",script:"english",byteSize:size,coverage:[65],partial:true,legacyEligible:false});
function sourceBytes(source:string|ArrayBuffer):ArrayBuffer{
 if(typeof source==="string")throw new Error("Expected exact binary FontFace source");
 return source;
}
async function requireParity(editor:ArrayBuffer,exported:ArrayBuffer,storedHash:string){
 const [editorHash,exportHash]=await Promise.all([hashBytes(editor),hashBytes(exported)]);
 if(editorHash!==storedHash||exportHash!==storedHash||editorHash!==exportHash)throw new Error("FONT_BYTE_PARITY_FAILED");
 return {editorHash,exportHash};
}
afterEach(()=>{registerImportedFonts([]);resetFontLoadCacheForTests();vi.unstubAllGlobals();});
it("editor and export font preparation receive exact bytes with both real hashes equal to the stored hash",async()=>{
 const bytes=fixtureBytes(),sha256=await hashBytes(bytes),font=fontFor(sha256,bytes.byteLength);
 const initial=FONT_INVENTORY.map(font=>font.id),sources=install();
 const transport=vi.fn(async()=>new Response(bytes.slice(0)));vi.stubGlobal("fetch",transport);
 registerImportedFonts([font]);const id="user-font:"+sha256;
 await loadCaptionFont(id);
 const editor=sourceBytes(sources.find(source=>source.family===font.familyName)!.source);
 // Independently exercise the same preparation function used by the exporter,
 // without allowing the preview's promise cache to mask a different response.
 resetFontLoadCacheForTests();
 await ensureRenderingFontsLoaded("unicode",{englishFontFamily:id});
 const imported=sources.filter(source=>source.family===font.familyName);expect(imported).toHaveLength(2);
 const exported=sourceBytes(imported[1].source);
 expect(new Uint8Array(editor)).toEqual(new Uint8Array(bytes));
 expect(new Uint8Array(exported)).toEqual(new Uint8Array(bytes));
 expect(await requireParity(editor,exported,id.slice("user-font:".length))).toEqual({editorHash:sha256,exportHash:sha256});
 expect(transport).toHaveBeenCalledTimes(2);
 for(const call of transport.mock.calls)expect(call).toEqual(["/api/user-fonts/"+sha256,{credentials:"same-origin"}]);
 expect(FONT_INVENTORY.map(font=>font.id)).toEqual(initial);
});
it("negative control rejects a one-byte change with real hashes and blocks the export font load",async()=>{
 const bytes=fixtureBytes(),sha256=await hashBytes(bytes),font=fontFor(sha256,bytes.byteLength);
 const sources=install();registerImportedFonts([font]);
 const changed=bytes.slice(0);new Uint8Array(changed)[changed.byteLength-1]^=1;
 expect(await hashBytes(changed)).not.toBe(sha256);
 await expect(requireParity(bytes,changed,sha256)).rejects.toThrow("FONT_BYTE_PARITY_FAILED");
 const transport=vi.fn(async()=>new Response(changed));vi.stubGlobal("fetch",transport);
 await expect(ensureRenderingFontsLoaded("unicode",{englishFontFamily:"user-font:"+sha256})).rejects.toThrow("Imported font hash mismatch.");
 expect(sources.filter(source=>source.family===font.familyName)).toHaveLength(0);
});
it("a missing imported font uses the same existing fallback for editor and export without throwing",async()=>{
 const sources=install(),transport=vi.fn();vi.stubGlobal("fetch",transport);
 registerImportedFonts([]);const id="user-font:"+"a".repeat(64);
 await expect(loadCaptionFont(id)).resolves.toMatchObject({id:"inter",family:"Inter"});
 resetFontLoadCacheForTests();
 await expect(ensureRenderingFontsLoaded("unicode",{englishFontFamily:id,sinhalaFontFamily:id})).resolves.toEqual(expect.arrayContaining([expect.objectContaining({family:"Inter"}),expect.objectContaining({family:"Noto Sans Sinhala"})]));
 expect(sources.filter(source=>source.family==="Inter")).toHaveLength(2);
 expect(transport).not.toHaveBeenCalled();
});
