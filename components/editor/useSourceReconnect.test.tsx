// @vitest-environment jsdom
import {renderHook,act,cleanup} from "@testing-library/react";
import {afterEach,it,expect,vi} from "vitest";
import {createProjectDocument} from "@/lib/captions/document";
import {authorizeSource,useSourceReconnect} from "./useSourceReconnect";
import {confirmProjectDeleted} from "@/lib/projects/projectLocalCleanup";
const mocks=vi.hoisted(()=>({getUser:vi.fn(),recover:vi.fn(),erase:vi.fn(),authEvent:undefined as undefined | ((event:string)=>void)}));
vi.mock("@/lib/projects/projectPersistenceClient",()=>({getProjectSnapshot:vi.fn(async()=>({kind:"loaded",snapshot:{kind:"current"}}))}));
vi.mock("@/lib/supabase/client",()=>({createClient:()=>({auth:{getUser:mocks.getUser,onAuthStateChange:(callback:(event:string)=>void)=>{mocks.authEvent=callback;return {data:{subscription:{unsubscribe(){}}}}}}})}));
vi.mock("@/lib/media/sourceHandleStore",async original=>({...await original<typeof import("@/lib/media/sourceHandleStore")>(),recoverSourceFile:mocks.recover,browserSourceHandleStore:{load:vi.fn(),save:vi.fn(),clear:vi.fn(),clearAccount:mocks.erase}}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const project={id:"P",kind:"current" as const,title:"Owned",sourceMetadata:{},revision:1,updatedAt:"2026-10-28T00:00:00Z",status:"draft" as const,document:createProjectDocument(),sourceFingerprint:null};
const callbacks=()=>({cues:()=>project.document.cues,attach:vi.fn(),release:vi.fn()});
it("confirmed project deletion releases this generation only and never erases account-wide sources",async()=>{
 mocks.getUser.mockResolvedValue({data:{user:{id:"A"}},error:null});mocks.recover.mockResolvedValue({status:"fallback"});const c=callbacks();renderHook(()=>useSourceReconnect(project,"A",c));await act(async()=>{});
 const store={load:vi.fn(),save:vi.fn(),clear:vi.fn(async()=>{})};await act(async()=>confirmProjectDeleted("B","P",store));expect(c.release).not.toHaveBeenCalled();
 await act(async()=>confirmProjectDeleted("A","P",store));expect(c.release).toHaveBeenCalledOnce();expect(mocks.erase).not.toHaveBeenCalled();
});
it("local no-project editor never recovers project handles",async()=>{
 const c=callbacks();renderHook(()=>useSourceReconnect(undefined,"A",c));await act(async()=>{});expect(mocks.getUser).not.toHaveBeenCalled();expect(mocks.recover).not.toHaveBeenCalled();
});
it("rejected reauthorization blocks handle recovery",async()=>{
 mocks.getUser.mockResolvedValue({data:{user:{id:"B"}},error:null});const {result}=renderHook(()=>useSourceReconnect(project,"A",callbacks()));await act(async()=>{});
 expect(mocks.recover).not.toHaveBeenCalled();expect(result.current.state.phase).toBe("session-ended");
});
it("remount/account switch fences an old authorization result",async()=>{
 let resolve!:(v:unknown)=>void;mocks.getUser.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));mocks.getUser.mockResolvedValue({data:{user:{id:"B"}},error:null});mocks.recover.mockResolvedValue({status:"fallback"});
 const {rerender}=renderHook(({account})=>useSourceReconnect(project,account,callbacks()),{initialProps:{account:"A"}});rerender({account:"B"});await act(async()=>{resolve({data:{user:{id:"A"}},error:null});});
 expect(mocks.recover).toHaveBeenCalledExactlyOnceWith("v2:B:P",expect.anything());
});

it("session invalidation fences only; it never releases accepted media or erases handles",async()=>{
 mocks.getUser.mockResolvedValue({data:{user:{id:"A"}},error:null});mocks.recover.mockResolvedValue({status:"fallback"});
 const c=callbacks();const {result}=renderHook(()=>useSourceReconnect(project,"A",c));await act(async()=>{});
 act(()=>mocks.authEvent!("SIGNED_OUT"));expect(result.current.state.phase).toBe("session-ended");expect(c.release).not.toHaveBeenCalled();expect(mocks.erase).not.toHaveBeenCalled();
 await act(async()=>result.current.coordinator.recover());expect(mocks.recover).toHaveBeenCalledOnce();
});
it("a sign-in or project check without an answer is asked again instead of ending the session",async()=>{
 vi.useFakeTimers();
 try{
  mocks.getUser.mockResolvedValueOnce({data:{user:null},error:{name:"AuthRetryableFetchError",status:0}}).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({data:{user:{id:"A"}},error:null});
  const answer=authorizeSource("P","A");await vi.advanceTimersByTimeAsync(2500);
  await expect(answer).resolves.toBe(true);expect(mocks.getUser).toHaveBeenCalledTimes(3);
  mocks.getUser.mockClear();mocks.getUser.mockResolvedValue({data:{user:null},error:{name:"AuthApiError",status:403}});
  await expect(authorizeSource("P","A")).resolves.toBe(false);expect(mocks.getUser).toHaveBeenCalledTimes(1);
 }finally{vi.useRealTimers();}
});
