import { expect, it, vi } from "vitest";
import { confirmProjectDeleted, onProjectDeleted } from "./projectLocalCleanup";
it("fences before clearing exactly the owned project key, preserving other records",async()=>{
 const entries=new Map([["v2:A:P",1],["v2:A:Q",2],["v2:B:P",3],["P",4]]);
 const notice=vi.fn();const unsubscribe=onProjectDeleted(notice);
 const store={load:vi.fn(),save:vi.fn(),clear:vi.fn(async(key:string)=>{expect(notice).toHaveBeenCalledWith({accountId:"A",projectId:"P"});entries.delete(key);}),clearAccount:vi.fn()};
 try{await confirmProjectDeleted("A","P",store);expect([...entries.keys()]).toEqual(["v2:A:Q","v2:B:P","P"]);expect(store.clear).toHaveBeenCalledExactlyOnceWith("v2:A:P");expect(store.clearAccount).not.toHaveBeenCalled();}finally{unsubscribe();}
});
it("never permits unscoped cleanup",async()=>{
 const store={load:vi.fn(),save:vi.fn(),clear:vi.fn()};await expect(confirmProjectDeleted("","P",store)).rejects.toThrow();expect(store.clear).not.toHaveBeenCalled();
});
it("cross-tab notices must be confirmed by the owned status endpoint before reaching cleanup listeners",async()=>{
 let receive!:(event:{data:unknown})=>Promise<void>;
 class Channel { set onmessage(callback:typeof receive){receive=callback;} close(){} }
 vi.stubGlobal("BroadcastChannel",Channel);
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json({}, {status:404})).mockResolvedValueOnce(Response.json({state:"deleting",revision:2,purgeAfter:"2026-10-29T12:00:00Z"}));vi.stubGlobal("fetch",fetcher);
 const listener=vi.fn(),stop=onProjectDeleted(listener),notice={accountId:"A",projectId:"11111111-1111-4111-8111-000000000001"};
 try{await receive({data:notice});expect(listener).not.toHaveBeenCalled();await receive({data:notice});expect(listener).toHaveBeenCalledExactlyOnceWith(notice);}finally{stop();vi.unstubAllGlobals();}
});
