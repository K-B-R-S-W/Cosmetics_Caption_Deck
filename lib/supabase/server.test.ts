import { readFileSync } from "node:fs";
import { AuthClient } from "@supabase/auth-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sdkVersion=JSON.parse(readFileSync("node_modules/@supabase/auth-js/package.json","utf8")).version;
const sessionKey="offline-sdk-sign-out-proof";
function sdkFixture(failure: "network" | number) {
  const storage=new Map<string,string>();
  storage.set(sessionKey,JSON.stringify({access_token:"synthetic-access",refresh_token:"synthetic-refresh",expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:"bearer",user:{id:"offline-owner",aud:"authenticated"}}));
  const fetcher=vi.fn(async()=>{
    if(failure==="network")throw new TypeError("Offline injected network failure");
    return failure===204?new Response(null,{status:204}):Response.json({code:failure,error_code:"stub_failure",msg:"Offline injected logout failure"},{status:failure});
  });
  const client=new AuthClient({url:"https://offline-auth.invalid/auth/v1",storageKey:sessionKey,storage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>{storage.set(key,value);},removeItem:key=>{storage.delete(key);}},persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,fetch:fetcher});
  return {client,storage,fetcher};
}
describe("real installed Auth SDK sign-out premise (injected fetch only)",()=>{
  it("records the exact SDK version under test",()=>expect(sdkVersion).toBe("2.117.2"));
  it.each(["network",500,503] as const)("clears its local session even when logout fails with %s",async failure=>{
    const {client,storage,fetcher}=sdkFixture(failure);
    expect((await client.getSession()).data.session).not.toBeNull();
    const result=await client.signOut({scope:"local"});
    expect(result.error).not.toBeNull();expect(storage.has(sessionKey)).toBe(false);
    expect((await client.getSession()).data.session).toBeNull();expect(fetcher).toHaveBeenCalledOnce();
    await client.stopAutoRefresh();
  });
  it.each([204,401,403,404])("treats %s as successful sign-out and clears its local session",async status=>{
    const {client,storage}=sdkFixture(status);const result=await client.signOut({scope:"local"});
    expect(result.error).toBeNull();expect(storage.has(sessionKey)).toBe(false);await client.stopAutoRefresh();
  });
});

const adapter = vi.hoisted(() => ({
  writes: vi.fn(), logout: vi.fn(), configuration: undefined as undefined | { cookies: { getAll: () => unknown; setAll: (changes: {name:string;value:string;options:Record<string,unknown>}[]) => void } },
}));
vi.mock("next/headers", () => ({cookies: async () => ({getAll: () => [{name:"session",value:"retained"}],set:adapter.writes})}));
vi.mock("./config", () => ({getPublicSupabaseConfig: () => ({url:"https://offline-auth.invalid",publishableKey:"synthetic-key"})}));
vi.mock("@supabase/ssr", () => ({createServerClient: (_url: string, _key: string, configuration: NonNullable<typeof adapter.configuration>) => {
  adapter.configuration=configuration; return {auth:{signOut:adapter.logout}};
}}));
import {createClient,createSignOutClient} from "./server";
const deletions=[{name:"session.0",value:"",options:{maxAge:0,path:"/"}},{name:"session.1",value:"",options:{maxAge:0,path:"/"}}];
describe("sign-out-only buffered cookie adapter",()=>{
 beforeEach(()=>{vi.clearAllMocks();adapter.configuration=undefined;});
 function writeThen(result: unknown, throws=false) {
  adapter.logout.mockImplementation(async()=>{adapter.configuration!.cookies.setAll(deletions);expect(adapter.writes).not.toHaveBeenCalled();if(throws)throw result;return result;});
 }
 it("commits the entire accumulated deletion batch only after successful revoke",async()=>{
  const client=await createSignOutClient();adapter.logout.mockImplementation(async()=>{for(const cookie of deletions)adapter.configuration!.cookies.setAll([cookie]);expect(adapter.writes).not.toHaveBeenCalled();return {error:null};});
  expect(await client.auth.signOut({scope:"local"})).toEqual({error:null});
  expect(adapter.writes.mock.calls).toEqual(deletions.map(c=>[c.name,c.value,c.options]));
 });
 it.each([401,403,404])("commits all deletions for already-invalid status %s",async status=>{
  const client=await createSignOutClient();writeThen({error:{status}});expect(await client.auth.signOut({scope:"local"})).toEqual({error:null});expect(adapter.writes).toHaveBeenCalledTimes(2);
 });
 it.each([0,500,503])("discards every buffered deletion for network/HTTP failure %s",async status=>{
  const client=await createSignOutClient();const result={error:{status}};writeThen(result);expect(await client.auth.signOut({scope:"local"})).toBe(result);expect(adapter.writes).not.toHaveBeenCalled();
 });
 it("discards all deletions when the SDK throws after writing its local session",async()=>{
  const client=await createSignOutClient();writeThen(new TypeError("Injected network failure"),true);await expect(client.auth.signOut({scope:"local"})).rejects.toThrow("Injected network failure");expect(adapter.writes).not.toHaveBeenCalled();
 });
 it("validates every cookie before committing so an invalid later cookie cannot cause a partial batch",async()=>{
  const client=await createSignOutClient();adapter.logout.mockImplementation(async()=>{adapter.configuration!.cookies.setAll([...deletions,{name:"invalid;cookie",value:"",options:{}}]);return {error:null};});
  await expect(client.auth.signOut({scope:"local"})).rejects.toThrow();expect(adapter.writes).not.toHaveBeenCalled();
 });
 it("keeps the shared factory immediate and unchanged for all other Auth paths",async()=>{
  await createClient();adapter.configuration!.cookies.setAll(deletions);expect(adapter.writes).toHaveBeenCalledTimes(2);
 });
 it("is called only by the sign-out action, never login or another source module",()=>{
  const source=readFileSync("app/auth/actions.ts","utf8");const signOut=source.slice(source.indexOf("export async function signOut"));
  expect(signOut).toContain("await createSignOutClient()");expect(source.slice(0,source.indexOf("export async function signOut"))).not.toContain("await createSignOutClient()");
 });
});
