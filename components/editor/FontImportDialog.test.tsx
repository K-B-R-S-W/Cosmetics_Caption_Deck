// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {afterEach,beforeEach,it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor,cleanup,act,within} from "@testing-library/react";
import {FontImportDialog} from "./FontImportDialog";
import {EditorClient} from "./EditorClient";
import type {EditableProject} from "@/lib/projects/projectSaveCoordinator";
import {fontImportEnabled} from "@/lib/userFonts/config";
import {registerImportedFonts} from "@/lib/fonts/fontInventory";
import {createProjectDocument} from "@/lib/captions/document";
import {createFontsGet} from "@/app/api/user-fonts/route";
import type {User} from "@supabase/supabase-js";
import type {UserFont} from "@/lib/userFonts/types";
import {LEGACY_GOLDEN_SENTENCES} from "@/lib/legacyFonts/goldenSentences";
import {uni2fm} from "@/lib/legacyFonts/converter";
const hash="a".repeat(64);
const metadata:UserFont={id:"fixture",sha256:hash,displayName:"Synthetic",familyName:"Imported_"+hash,format:"ttf",kind:"unicode",script:"english",byteSize:4,coverage:[65],partial:true,legacyEligible:false};
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn()})}));
vi.mock("@/components/auth/AccountMenu",()=>({AccountMenu:()=>null}));
vi.mock("@/lib/supabase/client",()=>({createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"offline-owner"}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})}));
vi.mock("@/components/editor/VideoStage",()=>({VideoStage:()=>null}));
vi.mock("@/components/editor/Timeline",()=>({Timeline:()=>null}));
vi.mock("@/lib/fonts/fontLoader",async original=>({
 ...await original<typeof import("@/lib/fonts/fontLoader")>(),
 ensureFontsLoaded:vi.fn(async()=>[]),ensureRenderingFontsLoaded:vi.fn(async()=>[]),
}));
let rejectFace=false;
let faceLoadGate:Promise<void>|null=null;
const originalFonts=Object.getOwnPropertyDescriptor(document,"fonts");
const methods=new Map(["showModal","close"].map(name=>[name,Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,name)]));
beforeEach(()=>{
 rejectFace=false;
 faceLoadGate=null;
 vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue(null);
 class Face{constructor(public family:string){}async load(){await faceLoadGate;if(rejectFace)throw new Error("browser rejected fixture");return this;}}
 vi.stubGlobal("FontFace",Face);
 Object.defineProperty(document,"fonts",{configurable:true,value:{add:vi.fn(),delete:vi.fn()}});
 Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute("open","");}});
 Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute("open");}});
});
afterEach(()=>{cleanup();registerImportedFonts([]);vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();for(const[name,descriptor]of methods){if(descriptor)Object.defineProperty(HTMLDialogElement.prototype,name,descriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,name);}if(originalFonts)Object.defineProperty(document,"fonts",originalFonts);else Reflect.deleteProperty(document,"fonts");});
async function pick(){
 const file=new File(["font"],"fixture.ttf");
 Object.defineProperty(file,"arrayBuffer",{value:async()=>new Uint8Array([1,2,3,4]).buffer});
 fireEvent.change(screen.getByLabelText("Font file"),{target:{files:[file]}});
 fireEvent.click(screen.getByLabelText("I have permission to upload and use this font."));
}
it("browser rejection prevents every upload and Save remains disabled",async()=>{
 rejectFace=true;const transport=vi.fn();
 render(<FontImportDialog fonts={[]} refresh={vi.fn()} transport={transport}/>);
 fireEvent.click(screen.getByRole("button",{name:"Import font"}));await pick();
 await screen.findByRole("alert");expect(screen.getByRole("button",{name:"Check font"})).toBeDisabled();expect(screen.getByRole("button",{name:"Save font"})).toBeDisabled();expect(transport).not.toHaveBeenCalled();
 expect(screen.queryByLabelText("Legacy font preview")).toBeNull();expect(screen.queryByLabelText("I reviewed and approve the Sinhala legacy preview.")).toBeNull();
});
it("detects English-only coverage with warning and no Legacy choice before exact-byte save",async()=>{
 const transport=vi.fn(async()=>Response.json({font:metadata})),refresh=vi.fn();
 render(<FontImportDialog fonts={[]} refresh={refresh} transport={transport}/>);
 fireEvent.click(screen.getByRole("button",{name:"Import font"}));await pick();
 await waitFor(()=>expect(screen.getByRole("button",{name:"Check font"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Check font"}));await screen.findByText(/Detected script: english/);
 expect(screen.getByText(/Partial coverage/)).toBeVisible();expect(screen.queryByRole("option",{name:"Legacy FM/4u (Sinhala)"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Save font"}));await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());expect(transport).toHaveBeenCalledTimes(2);
});
it("legacy uses existing golden sentences and requires explicit approval before Save",async()=>{
 const transport=vi.fn<typeof fetch>(async()=>Response.json({font:{...metadata,legacyEligible:true}}));
 render(<FontImportDialog fonts={[]} refresh={vi.fn()} transport={transport}/>);
 fireEvent.click(screen.getByRole("button",{name:"Import font"}));await pick();
 await waitFor(()=>expect(screen.getByRole("button",{name:"Check font"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"Check font"}));
 await screen.findByText(/Detected script/);fireEvent.change(screen.getByLabelText("Font type"),{target:{value:"legacy_fm"}});
 expect(screen.getByLabelText("Legacy font preview").querySelectorAll("p")).toHaveLength(10);
 const paragraphs=screen.getByLabelText("Legacy font preview").querySelectorAll("p");
 LEGACY_GOLDEN_SENTENCES.forEach((sentence,index)=>{
  const runs=uni2fm(sentence.unicode).runs;
  expect(Array.from(paragraphs[index].querySelectorAll("span"),span=>span.textContent)).toEqual(runs.map(run=>run.drawingText));
 });
 expect(screen.getByRole("button",{name:"Save font"})).toBeDisabled();
 fireEvent.click(screen.getByLabelText("I reviewed and approve the Sinhala legacy preview."));
 expect(screen.getByRole("button",{name:"Save font"})).toBeEnabled();
 fireEvent.click(screen.getByRole("button",{name:"Save font"}));await waitFor(()=>expect(transport).toHaveBeenCalledTimes(2));
 const headers=transport.mock.calls[1][1]?.headers;
 expect(headers).toMatchObject({"x-font-approved":hash,"x-font-kind":"legacy_fm"});
});

async function openLegacyPreview(){
 const transport=vi.fn<typeof fetch>(async()=>Response.json({font:{...metadata,legacyEligible:true}}));
 render(<FontImportDialog fonts={[]} refresh={vi.fn()} transport={transport}/>);
 fireEvent.click(screen.getByRole("button",{name:"Import font"}));await pick();
 await waitFor(()=>expect(screen.getByRole("button",{name:"Check font"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Check font"}));await screen.findByText(/Detected script/);
 fireEvent.change(screen.getByLabelText("Font type"),{target:{value:"legacy_fm"}});
 return screen.getByLabelText("Legacy font preview");
}
function assertImportedPreview(preview:HTMLElement){
 const spans=Array.from(preview.querySelectorAll("span"));
 const runs=LEGACY_GOLDEN_SENTENCES.flatMap(sentence=>uni2fm(sentence.unicode).runs);
 expect(spans).toHaveLength(runs.length);expect(runs.some(run=>run.encoding==="fm")).toBe(true);
 runs.forEach((run,index)=>expect(spans[index].style.fontFamily).toContain(run.encoding==="fm"?metadata.familyName:"Inter"));
}
it("loaded legacy preview applies the Imported hash family to every converted FM run",async()=>{
 const preview=await openLegacyPreview();assertImportedPreview(preview);
 const added=vi.mocked(document.fonts.add).mock.calls[0][0];
 expect(added.family).toBe(metadata.familyName);
 expect(screen.getByLabelText("I reviewed and approve the Sinhala legacy preview.")).not.toBeChecked();
 expect(screen.getByRole("button",{name:"Save font"})).toBeDisabled();
});
it("preview-family assertion fails when the CSSOM applier is a no-op",async()=>{
 vi.spyOn(CSSStyleDeclaration.prototype,"fontFamily","set").mockImplementation(()=>undefined);
 const preview=await openLegacyPreview();
 expect(()=>assertImportedPreview(preview)).toThrow();
 expect(Array.from(preview.querySelectorAll("span"),span=>span.style.fontFamily)).not.toContain(metadata.familyName);
});
it("pending FontFace cannot show or approve a legacy preview or upload",async()=>{
 let release:()=>void=()=>{throw new Error("missing gate");};faceLoadGate=new Promise<void>(resolve=>{release=resolve;});
 const transport=vi.fn<typeof fetch>(async()=>Response.json({font:{...metadata,legacyEligible:true}}));
 render(<FontImportDialog fonts={[]} refresh={vi.fn()} transport={transport}/>);
 fireEvent.click(screen.getByRole("button",{name:"Import font"}));await pick();
 expect(screen.queryByLabelText("Legacy font preview")).toBeNull();
 expect(screen.queryByLabelText("I reviewed and approve the Sinhala legacy preview.")).toBeNull();
 expect(screen.getByRole("button",{name:"Check font"})).toBeDisabled();expect(screen.getByRole("button",{name:"Save font"})).toBeDisabled();
 expect(transport).not.toHaveBeenCalled();
 await act(async()=>{release();await faceLoadGate;});
 await waitFor(()=>expect(screen.getByRole("button",{name:"Check font"})).toBeEnabled());
 expect(screen.queryByLabelText("Legacy font preview")).toBeNull();expect(transport).not.toHaveBeenCalled();
});
it("lists script labels and deletes the selected imported font",async()=>{
 const transport=vi.fn(async()=>Response.json({deleted:true})),refresh=vi.fn();
 render(<FontImportDialog fonts={[metadata]} refresh={refresh} transport={transport}/>);
 const card=screen.getByRole("listitem");
 expect(within(card).getByText("Synthetic")).toBeVisible();
 expect(within(card).getByText("English")).toBeVisible();
 expect(within(card).getByText("Unicode")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Delete Synthetic"}));await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());
 expect(transport).toHaveBeenCalledWith("/api/user-fonts/"+hash,expect.objectContaining({method:"DELETE"}));
});

const matrixFont:UserFont={...metadata,displayName:"Account Matrix Font",script:"both"};
const selectFonts=()=>fireEvent.click(screen.getByRole("radio",{name:"Fonts"}));
function referenceProject():EditableProject {
 const document=createProjectDocument();document.globalStyle.fontFamily="user-font:"+hash;
 return {id:"11111111-1111-4111-8111-000000000001",title:"Synthetic",revision:1,updatedAt:"2026-10-30T00:00:00Z",status:"draft",sourceMetadata:{},kind:"current",document};
}
async function openFontSection(allowed:boolean,transport:ReturnType<typeof vi.fn<typeof fetch>>,select:()=>void=selectFonts){
 render(<EditorClient fontImportEnabled={allowed} accountId="offline-owner"/>);
 expect(transport).not.toHaveBeenCalled();
 expect(screen.queryByRole("button",{name:"Import font"})).toBeNull();
 fireEvent.click(screen.getByRole("tab",{name:"Styles"}));
 expect(transport).not.toHaveBeenCalled();
 select();
 expect(screen.getByRole("radio",{name:"Fonts"})).toBeChecked();
 expect(screen.getByRole("radiogroup",{name:"English font"})).toBeVisible();
 expect(screen.getByRole("radiogroup",{name:"Sinhala font"})).toBeVisible();
 if(allowed)await screen.findByRole("button",{name:"Import font"});
 return {english:screen.getByRole("radiogroup",{name:"English font"}),sinhala:screen.getByRole("radiogroup",{name:"Sinhala font"})};
}
it.each([undefined,"false","TRUE"," true","1"])("server flag %s disables Import, both picker entries, list fetching and route",async value=>{
 vi.stubEnv("FONT_IMPORT_ENABLED",value);
 const allowed=fontImportEnabled();expect(allowed).toBe(false);
 // The endpoint would return fonts if requested, so absence is due to gating.
 const transport=vi.fn<typeof fetch>(async()=>Response.json({enabled:true,fonts:[matrixFont]}));vi.stubGlobal("fetch",transport);
 registerImportedFonts([matrixFont]);
 await openFontSection(allowed,transport);
 expect(screen.queryByRole("button",{name:"Import font"})).toBeNull();
 for(const label of ["English font","Sinhala font"]){
  const picker=screen.getByRole("radiogroup",{name:label});
  expect(picker).not.toHaveTextContent("Account Matrix Font");
  expect(picker.querySelector('input[value^="user-font:"]')).toBeNull();
 }
 expect(transport).not.toHaveBeenCalled();
 const response=await createFontsGet({verify:async()=>({id:"offline-owner"}) as User})(new Request("https://local.invalid/api/user-fonts"));
 expect(response.status).toBe(404);expect(await response.json()).toEqual({error:"Not available"});
});
it("exact true lazily fetches after Fonts opens, then shows Import and both script picker entries",async()=>{
 vi.stubEnv("FONT_IMPORT_ENABLED","true");const allowed=fontImportEnabled();expect(allowed).toBe(true);
 const transport=vi.fn<typeof fetch>(async()=>Response.json({enabled:true,fonts:[matrixFont]}));vi.stubGlobal("fetch",transport);
 await openFontSection(allowed,transport);
 expect(transport).toHaveBeenCalledExactlyOnceWith("/api/user-fonts",{cache:"no-store",credentials:"same-origin"});
 for(const label of ["English font","Sinhala font"])expect(screen.getByRole("radiogroup",{name:label})).toHaveTextContent("Account Matrix Font");
});
it("exact true fetches on a project font reference without opening the section",async()=>{
 vi.stubEnv("FONT_IMPORT_ENABLED","true");
 const transport=vi.fn<typeof fetch>(async()=>Response.json({enabled:true,fonts:[matrixFont]}));vi.stubGlobal("fetch",transport);
 render(<EditorClient fontImportEnabled={fontImportEnabled()} loadedProject={referenceProject()} accountId="offline-owner"/>);
 await waitFor(()=>expect(transport).toHaveBeenCalledOnce());
 expect(screen.queryByRole("button",{name:"Import font"})).toBeNull();
});

it("shared section-opening helper fails when its selector does not open Fonts",async()=>{
 const transport=vi.fn<typeof fetch>(async()=>Response.json({enabled:true,fonts:[matrixFont]}));vi.stubGlobal("fetch",transport);
 await expect(openFontSection(false,transport,()=>undefined)).rejects.toThrow();
 expect(screen.getByRole("radio",{name:"Fonts"})).not.toBeChecked();
 expect(screen.queryByRole("radiogroup",{name:"English font"})).toBeNull();
 expect(transport).not.toHaveBeenCalled();
});
