import {afterEach,it,expect} from "vitest";
import {registerImportedFonts,getFontInventoryEntry} from "../fonts/fontInventory";
import type {UserFont} from "./types";

afterEach(()=>registerImportedFonts([]));
it.each(["sinhala","english","both"] as const)("uses the exact ASCII imported label for %s",script=>{
 const sha256="a".repeat(64);
 const font:UserFont={id:"fixture",sha256,displayName:"Sample Font",familyName:"Imported_"+sha256,format:"ttf",kind:"unicode",script,byteSize:4,coverage:[65],partial:true,legacyEligible:false};
 registerImportedFonts([font]);
 const label=getFontInventoryEntry("user-font:"+sha256).name;
 expect(label).toBe("Sample Font - Imported ("+script+")");
 expect(label).not.toContain("?");
 expect(Array.from(label).every(character=>character.codePointAt(0)!<=0x7f)).toBe(true);
});
