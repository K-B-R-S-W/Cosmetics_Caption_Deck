import {afterEach,it,expect,vi} from "vitest";
import {createProjectDocument} from "../lib/captions/document";
import {createProjectStylePreset,parseProjectStylePreset} from "../lib/captions/presets";
import {decodeDocument,persistedProjection} from "../lib/projects/projectDocument";
import {ProjectSaveCoordinator,type EditableProject,type SaveDependencies} from "../lib/projects/projectSaveCoordinator";
import {registerImportedFonts,getFontInventoryEntry,isEnglishFontId} from "../lib/fonts/fontInventory";
import {isImportedFontId} from "../lib/userFonts/types";
const english="user-font:"+"a".repeat(64),sinhala="user-font:"+"b".repeat(64);
afterEach(()=>{registerImportedFonts([]);vi.useRealTimers();vi.unstubAllEnvs();});
it.each([undefined,"false","TRUE"," true","1","true"])("preserves both hash font references with feature flag %s, missing list and autosave",async flag=>{
 vi.stubEnv("FONT_IMPORT_ENABLED",flag);vi.useFakeTimers();
 const source=createProjectDocument();source.globalStyle={...source.globalStyle,fontFamily:english,sinhalaFontFamily:sinhala};
 const loaded=decodeDocument(JSON.parse(JSON.stringify(source)),17);registerImportedFonts([]);
 expect(isEnglishFontId(english)).toBe(false);expect(getFontInventoryEntry(english).id).toBe("inter");
 const snapshot:EditableProject={id:"11111111-1111-4111-8111-000000000001",title:"Original",revision:1,updatedAt:"2026-10-30T00:00:00Z",status:"draft",sourceMetadata:{},kind:"current",document:loaded};
 const save=vi.fn<SaveDependencies["save"]>(async()=>({kind:"saved",changed:true,revision:2,updatedAt:snapshot.updatedAt}));
 const coordinator=new ProjectSaveCoordinator(snapshot,{save,load:async()=>({kind:"loaded",snapshot})});
 try{
  coordinator.observe({document:loaded,title:"Changed",sourceMetadata:{}});
  await vi.advanceTimersByTimeAsync(2000);
  expect(save).toHaveBeenCalledOnce();
  const persisted=save.mock.calls[0][1].document;
  expect(persisted.globalStyle.fontFamily).toBe(english);expect(persisted.globalStyle.sinhalaFontFamily).toBe(sinhala);
  const reopened=decodeDocument(persistedProjection(persisted),17);
  expect(reopened.globalStyle.fontFamily).toBe(english);expect(reopened.globalStyle.sinhalaFontFamily).toBe(sinhala);
 }finally{coordinator.dispose();}
});
it("accepts only the exact imported hash ID format",()=>{expect(isImportedFontId(english)).toBe(true);for(const value of ["user-font:abc","user-font:"+"A".repeat(64),"https://private.invalid/font","user-font:"+"a".repeat(65)])expect(isImportedFontId(value)).toBe(false);});
it("preset import preserves unavailable hash references without a fallback notice",()=>{
 const doc=createProjectDocument();doc.globalStyle={...doc.globalStyle,fontFamily:english,sinhalaFontFamily:sinhala};
 const created=createProjectStylePreset("Imported fixture",doc);
 expect(created.ok).toBe(true);
 if(!created.ok)throw new Error("Expected preset creation");
 const result=parseProjectStylePreset(JSON.parse(JSON.stringify(created.preset)));
 expect(result.ok).toBe(true);
 if(!result.ok)throw new Error("Expected preset");
 expect(result.preset.style.fontFamily).toBe(english);expect(result.preset.style.sinhalaFontFamily).toBe(sinhala);
 expect(result.notices).toEqual([]);
});
