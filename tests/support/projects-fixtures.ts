import { readFile } from "node:fs/promises";
import { Input,BlobSource,ALL_FORMATS } from "mediabunny";
import { createSourceFingerprint } from "../../lib/media/sourceFingerprint";
import { createProjectDocument,fromTranscriptionResult } from "../../lib/captions/document";
import type { APIRequestContext, Page } from "@playwright/test";
export const PROJECT_FIXTURE_ID = "11111111-1111-4111-8111-000000000001";
export const PROJECT_FIXTURE_TITLE =
  "A long English project title for the weekly media production campaign and review";
export async function setProjectsFixture(
  request: APIRequestContext,
  mode = "populated",
) {
  const response = await request.post(
    mode.startsWith("duplicate-")
      ? "http://127.0.0.1:54329/__test/duplicate"
      : "http://127.0.0.1:54329/__test/projects",
    { data: { mode } },
  );
  if (!response.ok()) throw new Error("Local project fixture setup failed");
}

// Source-reconnect fixtures are test-only and never imported by application code.
export async function sourceMediaFixture() {
  const bytes=await readFile("tests/fixtures/sample.mp4");const file=new File([new Uint8Array(bytes)],"source.mp4",{type:"video/mp4",lastModified:0});
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
  try {
    const video=(await input.getPrimaryVideoTrack())!,audio=(await input.getPrimaryAudioTrack())!;
    const metadata={container:(await input.getFormat()).mimeType,videoCodec:await video.getCodec(),audioCodec:await audio.getCodec(),duration:await input.computeDuration(),width:await video.getDisplayWidth(),height:await video.getDisplayHeight(),rotation:await video.getRotation(),videoDecodable:true,audioDecodable:true};
    return {identity:await createSourceFingerprint(file,metadata),summary:{fileName:file.name,duration:Math.round(metadata.duration*1000)/1000,width:metadata.width,height:metadata.height,container:metadata.container},base64:bytes.toString("base64")};
  } finally {input.dispose();}
}
export type SourceFixtureMode="unavailable"|"exact"|"unknown"|"legacy"|"probable"|"mismatch"|"shorter"|"longer"|"permission";
export async function setSourceReconnectFixture(request:APIRequestContext,mode:SourceFixtureMode="unavailable") {
  const media=await sourceMediaFixture();
  const end=mode==="shorter"?media.identity.duration+2:mode==="longer"?1:2;
  const document=createProjectDocument({cues:fromTranscriptionResult([{s:0,e:end,t:"Retained source captions"}],(()=>{let id=0;return()=>`source-${++id}`;})())});
  const identity=mode==="exact"||mode==="permission"?media.identity:mode==="mismatch"?{...media.identity,sampleSha256:"b".repeat(64)}:null;
  const summary=mode==="legacy"?{fileName:"legacy.mp4"}:mode==="unknown"||mode==="unavailable"||mode==="shorter"||mode==="longer"?{}:media.summary;
  const response=await request.post("http://127.0.0.1:54329/__test/source-reconnect",{data:{identity,summary,document}});
  if(!response.ok())throw new Error("Local reconnect fixture setup failed");return media;
}
export async function installSourceHandleFixture(page:Page,media:Awaited<ReturnType<typeof sourceMediaFixture>>,options:{stored?:boolean;permission?:"granted"|"prompt"|"denied";retry?:"granted"|"denied";picker?:boolean;name?:string;legacy?:boolean;failLegacyClear?:boolean;holdFile?:boolean}={}) {
  await page.addInitScript(({media,options,projectId})=>{
    const key="captiondeck-test-source-records";
    const account="00000000-0000-4000-8000-000000000001";
    if(!sessionStorage.getItem(key))sessionStorage.setItem(key,JSON.stringify({...(options.legacy===false?{}:{[projectId]:{name:"legacy.mp4"}}),...(options.stored?{[`v2:${account}:${projectId}`]:{name:options.name??"source.mp4"}}:{}),"v2:other-account:other-project":{name:"other.mp4"}}));
    const records=()=>JSON.parse(sessionStorage.getItem(key)??"{}");
    const write=(value:unknown)=>sessionStorage.setItem(key,JSON.stringify(value));
    let permission=options.permission??"granted";
    const handle=(name:string)=>({kind:"file",name,
      queryPermission:async()=>permission,
      requestPermission:()=>{localStorage.setItem("source-permission-activation",String(navigator.userActivation.isActive));permission=options.retry??"granted";return Promise.resolve(permission);},
      getFile:async()=>options.holdFile?new Promise<File>(()=>{}):new File([Uint8Array.from(atob(media.base64),c=>c.charCodeAt(0))],name,{type:"video/mp4",lastModified:0}),
    });
    if(options.picker)Object.defineProperty(window,"showOpenFilePicker",{configurable:true,value:async()=>[handle(options.name??"source.mp4")]});
    else Object.defineProperty(window,"showOpenFilePicker",{configurable:true,value:undefined});
    const original=indexedDB;
    const request=(value:unknown)=>{const result={result:undefined as unknown,onsuccess:null as null|(()=>void),onerror:null};queueMicrotask(()=>{result.result=value;result.onsuccess?.();});return result;};
    const database={objectStoreNames:{contains:()=>true},close(){},transaction(){
      const tx={oncomplete:null as null|(()=>void),onabort:null,onerror:null,objectStore:()=>({
        get:(k:string)=>{localStorage.setItem("source-handle-lookups",JSON.stringify([...JSON.parse(localStorage.getItem("source-handle-lookups")??"[]"),k]));const row=records()[k];return request(row?handle(row.name):undefined);},
        put:(h:{name:string},k:string)=>{const rows=records();rows[k]={name:h.name};write(rows);return request(k);},
        delete:(k:string)=>{if(k===projectId&&options.failLegacyClear){const failed={error:new Error("Injected old access removal failure"),onerror:null as null|(()=>void),onsuccess:null};queueMicrotask(()=>failed.onerror?.());return failed;}const rows=records();delete rows[k];write(rows);return request(undefined);},
        openCursor:()=>{const keys=Object.keys(records());let index=0;const cursor={result:null as unknown,onsuccess:null as null|(()=>void)};
          const next=()=>queueMicrotask(()=>{const k=keys[index++];cursor.result=k===undefined?null:{key:k,delete:()=>{const rows=records();delete rows[k];write(rows);},continue:next};cursor.onsuccess?.();if(k===undefined)queueMicrotask(()=>tx.oncomplete?.());});next();return cursor;
        },
      })};return tx;
    }};
    Object.defineProperty(window,"indexedDB",{configurable:true,value:new Proxy(original,{get(target,property){if(property==="open")return(name:string,...args:unknown[])=>name==="captiondeck-local-source"?request(database):Reflect.apply(target.open,target,[name,...args]);const value=Reflect.get(target,property,target);return typeof value==="function"?value.bind(target):value;}})});
  },{media,options,projectId:PROJECT_FIXTURE_ID});
}

/** Production CSP deliberately disallows the HTTP test Auth origin. Bridge only
 * this visual fixture's SDK user lookup to the same local stub through Node.
 * Application CSP and the SDK's response validation remain unchanged. */
export async function installSourceVisualAuthBridge(page: Page) {
  await page.exposeFunction("captiondeckTestSourceAuthUser", async (headers: Record<string,string>) => {
    const response=await page.request.get("http://127.0.0.1:54329/auth/v1/user",{headers});
    return {status:response.status(),body:await response.text()};
  });
  await page.addInitScript(()=>{
    const original=window.fetch.bind(window);
    window.fetch=async(input,init)=>{
      const url=typeof input==="string"?input:input instanceof URL?input.href:input.url;
      const method=init?.method??(input instanceof Request?input.method:"GET");
      if(url==="http://127.0.0.1:54329/auth/v1/user" && method.toUpperCase()==="GET") {
        const headers=Object.fromEntries(new Headers(init?.headers??(input instanceof Request?input.headers:undefined)));
        const bridge=(window as unknown as {captiondeckTestSourceAuthUser:(headers:Record<string,string>)=>Promise<{status:number;body:string}>}).captiondeckTestSourceAuthUser;
        const response=await bridge(headers);return new Response(response.body,{status:response.status,headers:{"content-type":"application/json"}});
      }
      return original(input,init);
    };
  });
}
