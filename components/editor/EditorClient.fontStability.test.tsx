// @vitest-environment jsdom
import {Profiler} from "react";
import {afterEach,it,expect,vi} from "vitest";
import {render,act,cleanup} from "@testing-library/react";
import {EditorClient} from "./EditorClient";
import {ensureRenderingFontsLoaded} from "@/lib/fonts/fontLoader";
import {registerImportedFonts} from "@/lib/fonts/fontInventory";
const control=vi.hoisted(()=>({freshDisabled:false}));
vi.mock("@/lib/userFonts/useImportedFonts",async original=>{
 const real=await original<typeof import("@/lib/userFonts/useImportedFonts")>();
 return {...real,useImportedFonts:(...args:Parameters<typeof real.useImportedFonts>)=>{
  const result=real.useImportedFonts(...args);
  return control.freshDisabled?{...result,fonts:[]}:result;
 }};
});

vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn()})}));
vi.mock("@/components/auth/AccountMenu",()=>({AccountMenu:()=>null}));
vi.mock("@/lib/supabase/client",()=>({createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"offline-owner"}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})}));
vi.mock("@/components/editor/VideoStage",()=>({VideoStage:()=>null}));
vi.mock("@/components/editor/Timeline",()=>({Timeline:()=>null}));
vi.mock("@/lib/fonts/fontLoader",async original=>({
 ...await original<typeof import("@/lib/fonts/fontLoader")>(),
 ensureFontsLoaded:vi.fn(async()=>[]),ensureRenderingFontsLoaded:vi.fn(async()=>[]),
}));
afterEach(()=>{cleanup();control.freshDisabled=false;registerImportedFonts([]);vi.restoreAllMocks();vi.clearAllMocks();});
const settle=()=>act(async()=>{await new Promise<void>(resolve=>setTimeout(resolve,25));});

async function probe(){
 vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue(null);
 let renders=0;
 render(<Profiler id="flag-off-editor" onRender={()=>{renders++;}}><EditorClient fontImportEnabled={false} accountId="offline-owner"/></Profiler>);
 await settle();
 const first={renders,effectRuns:vi.mocked(ensureRenderingFontsLoaded).mock.calls.length};
 await settle();
 const second={renders,effectRuns:vi.mocked(ensureRenderingFontsLoaded).mock.calls.length};
 console.info("FONT_FLAG_OFF_STABILITY",JSON.stringify({first,second}));
 return {first,second};
}
function assertStable({first,second}:Awaited<ReturnType<typeof probe>>){
 expect(first.effectRuns).toBeGreaterThan(0);
 expect(second.effectRuns).toBeLessThanOrEqual(2);
 expect(second).toEqual(first);
}
it("flag-off editor font preparation stays bounded and committed renders stop after settling",async()=>{
 assertStable(await probe());
});
it("negative control detects the original fresh-array behavior in the real editor effect",async()=>{
 control.freshDisabled=true;
 const counts=await probe();
 expect(()=>assertStable(counts)).toThrow();
 expect(counts.second.effectRuns).toBeGreaterThan(2);
});
