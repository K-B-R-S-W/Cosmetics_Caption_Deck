// @vitest-environment jsdom
import {afterEach,it,expect,vi} from "vitest";
import {renderHook,waitFor} from "@testing-library/react";
import {browserFont,listFonts} from "./client";
import {useImportedFonts} from "./useImportedFonts";
afterEach(()=>{vi.unstubAllGlobals();});
it("does not fetch on editor open without an imported font reference or opened font section",()=>{const transport=vi.fn();vi.stubGlobal("fetch",transport);const {unmount}=renderHook(()=>useImportedFonts(false));expect(transport).not.toHaveBeenCalled();unmount();});
it("flag-off renders preserve the frozen fonts array, callback and result identities",()=>{
 const transport=vi.fn();vi.stubGlobal("fetch",transport);
 const {result,rerender,unmount}=renderHook(()=>useImportedFonts(false,false));
 const initial=result.current;rerender();
 expect(result.current.fonts).toBe(initial.fonts);expect(Object.isFrozen(result.current.fonts)).toBe(true);
 expect(result.current.refresh).toBe(initial.refresh);expect(result.current).toBe(initial);
 expect(transport).not.toHaveBeenCalled();unmount();
});
it("lazily loads only after the section opens and hides imports for flag-off 404",async()=>{const transport=vi.fn(async()=>new Response("{}",{status:404}));vi.stubGlobal("fetch",transport);const {result,rerender,unmount}=renderHook(({active})=>useImportedFonts(active,true),{initialProps:{active:false}});expect(transport).not.toHaveBeenCalled();rerender({active:true});await waitFor(()=>expect(transport).toHaveBeenCalledOnce());expect(result.current.enabled).toBe(false);expect(result.current.fonts).toEqual([]);unmount();});
it("treats flag-off as absent",async()=>{expect(await listFonts(vi.fn(async()=>new Response("{}",{status:404})))).toEqual({enabled:false,fonts:[]});});
it("refuses unsupported extension before browser parsing",async()=>{await expect(browserFont(new File(["fixture"],"fixture.woff2"),"Preview")).rejects.toThrow("FONT_INVALID");});
