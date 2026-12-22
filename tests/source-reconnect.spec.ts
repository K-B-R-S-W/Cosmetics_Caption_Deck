import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";
import { installSourceHandleFixture, setSourceReconnectFixture, PROJECT_FIXTURE_ID, type SourceFixtureMode } from "./support/projects-fixtures";
import { persistenceCompletedJob } from "./support/project-persistence-fixtures";
// These drive the Video attached pill and the "Video not connected" bar, which the new UI no longer has
// (the video is restored from storage). The classic run still covers this logic.
test.skip(NEW_UI, "local video reconnect UI is classic-only");
const editor=`/editor?project=${PROJECT_FIXTURE_ID}`;
const sample="tests/fixtures/sample.mp4";
async function setup(page:Page,request:APIRequestContext,mode:SourceFixtureMode="unavailable",options:Parameters<typeof installSourceHandleFixture>[2]={}) {
  const media=await setSourceReconnectFixture(request,mode);await installSourceHandleFixture(page,media,options);
  await page.route("**/api/transcription/projects/*/latest-job",route=>route.fulfill({json:{job:null}}));
  await signInForTest(page,editor);await expect(page.locator('.cd-editor-root[data-font-status="loaded"]')).toBeVisible();return media;
}
async function pick(page:Page){await page.locator(".cd-source-picker").setInputFiles(sample);await expect(page.getByRole("dialog",{name:"Reconnect this video?"})).toBeVisible();}
async function pickFirst(page:Page){await page.locator(".cd-source-picker").setInputFiles(sample);}
async function attached(page:Page){await expect(page.locator("header").getByRole("button",{name:"Video attached",exact:true})).toBeVisible();await page.getByRole("button",{name:"Video attached",exact:true}).click();await expect(page.getByRole("menuitem",{name:"Change video",exact:true})).toBeVisible();await page.getByRole("menuitem",{name:"Change video",exact:true}).press("Escape");await expect(page.getByRole("button",{name:"Replace video",exact:true})).toHaveCount(0);}
for(const name of ["source.mp4","renamed-identical.mp4"])test(`passive exact ${name} attaches without save or title rewrite`,async({page,request})=>{
  await setup(page,request,"exact",{stored:true,name});await attached(page);await expect(page.getByLabel("Project title",{exact:true})).toHaveValue("Reconnect project");
  expect((await(await request.get("http://127.0.0.1:54329/__test/persistence")).json()).writes).toBe(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
for(const mode of ["legacy","probable","mismatch"] as const)test(`${mode} requires confirmation and Cancel retains captions`,async({page,request})=>{
  await setup(page,request,mode);await pick(page);await expect(page.getByRole("dialog")).toContainText(mode==="mismatch"?"differs from the saved source":mode==="probable"?"look similar":"No saved source identity");
  await page.getByRole("button",{name:"Cancel",exact:true}).click();await expect(page.getByLabel("Caption 1 text")).toHaveValue("Retained source captions");
  expect((await(await request.get("http://127.0.0.1:54329/__test/persistence")).json()).writes).toBe(0);
});
test("first pick on a never-sourced project attaches without a comparison dialog",async({page,request})=>{
  await setup(page,request,"unknown");await pickFirst(page);await attached(page);
  await expect(page.getByRole("dialog",{name:"Reconnect this video?"})).toHaveCount(0);await expect(page.locator(".cd-owned-save")).toContainText("Saved");
});
test("passive recovery of a never-sourced project still asks for confirmation",async({page,request})=>{
  await setup(page,request,"unknown",{stored:true});await expect(page.getByRole("dialog",{name:"Reconnect this video?"})).toContainText("No saved source identity");
});
test("Use anyway sends one fingerprint-bearing revisioned save and preserves the title",async({page,request})=>{
  await setup(page,request,"legacy");const bodies:Record<string,unknown>[]=[];page.on("request",req=>{if(req.method()==="PUT"&&req.url().includes("/document"))bodies.push(req.postDataJSON());});
  await pick(page);await page.getByRole("button",{name:"Use this file anyway"}).dblclick();await attached(page);await expect(page.locator(".cd-owned-save")).toContainText("Saved");
  await expect.poll(()=>bodies.length).toBe(1);expect(bodies[0].expectedRevision).toBe(1);expect(bodies[0].sourceFingerprint).toMatchObject({version:"v1"});expect(bodies[0].title).toBe("Reconnect project");
  expect(JSON.stringify(bodies[0].document)).not.toContain("sampleSha256");
});
test("Pick another uses the fallback chooser and never silently accepts a same-name mismatch",async({page,request})=>{
  await setup(page,request,"mismatch");await pick(page);const chooser=page.waitForEvent("filechooser");await page.getByRole("button",{name:"Pick another"}).click();await(await chooser).setFiles(sample);
  await expect(page.getByRole("dialog")).toContainText("differs from the saved source");await expect(page.getByRole("button",{name:"Play",exact:true})).toBeDisabled();
});
test("permission Retry access runs in a user gesture and then attaches",async({page,request})=>{
  await setup(page,request,"permission",{stored:true,permission:"prompt",retry:"granted"});await page.getByRole("button",{name:"Retry access"}).click();await attached(page);
  expect(await page.evaluate(()=>localStorage.getItem("source-permission-activation"))).toBe("true");
});
test("denied permission offers a file-input fallback without File System Access",async({page,request})=>{
  await setup(page,request,"permission",{stored:true,permission:"prompt",retry:"denied"});await page.getByRole("button",{name:"Retry access"}).click();await expect(page.getByText(/Access was not granted/)).toBeVisible();
  await page.locator(".cd-source-picker").setInputFiles(sample);await attached(page);
});
test("unavailable source keeps editing and SRT available while gating media and keyboard playback",async({page,request})=>{
  await setup(page,request,"legacy");await expect(page.getByText(/Your captions are saved. Reconnect/)).toBeVisible();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue("Retained source captions");await expect(page.getByRole("button",{name:"Play",exact:true})).toBeDisabled();await expect(page.getByRole("button",{name:"Export MP4"})).toBeDisabled();
  if(NEW_UI){await page.locator(".cd-srt-inline summary").click();await expect(page.locator(".cd-srt-inline input[type=file]")).toBeEnabled();}else await expect(page.getByRole("button",{name:"Import SRT",exact:true})).toBeEnabled();await page.locator("body").press("Space");expect(await page.locator("video.cd-editor-video-source").evaluate((v:HTMLVideoElement)=>v.paused)).toBe(true);
});
test("shorter video keeps every cue, blocks export, jumps to text and clears after retiming",async({page,request})=>{
  const media=await setup(page,request,"shorter");await pickFirst(page);await expect(page.getByRole("dialog",{name:"Review caption timing"})).toBeVisible();await page.getByRole("button",{name:"Keep all captions and review timing"}).click();await attached(page);
  await expect(page.getByText(/MP4 export is disabled until/)).toBeVisible();await expect(page.getByRole("button",{name:"Export MP4"})).toBeDisabled();
  await page.getByRole("button",{name:"Review caption: Retained source captions"}).click();await expect(page.getByLabel("Caption 1 text")).toBeFocused();
  await page.getByLabel("Caption end time").fill(media.identity.duration.toFixed(3));await page.getByLabel("Caption end time").press("Enter");await expect(page.getByText(/MP4 export is disabled until/)).toHaveCount(0);
  await expect(page.getByLabel("Caption 1 text")).toHaveValue("Retained source captions");
});
test("longer video extends media bounds without timing review or caption replacement",async({page,request})=>{
  await setup(page,request,"longer");await pickFirst(page);await attached(page);await expect(page.getByRole("dialog")).toHaveCount(0);await expect(page.getByLabel("Caption 1 text")).toHaveValue("Retained source captions");
});
test("Duplicate opens unavailable even when the parent has a recovered handle",async({page,request})=>{
  await setup(page,request,"exact",{stored:true});await attached(page);
  const response=await page.request.post(`/api/projects/${PROJECT_FIXTURE_ID}/duplicate`,{headers:{Origin:"http://localhost:3000"},data:{}});expect(response.status()).toBe(201);const {project}=await response.json();
  await page.goto(`/editor?project=${project.id}`);await expect(page.getByText(/Your captions are saved. Reconnect/)).toBeVisible();await expect(page.getByRole("button",{name:"Play",exact:true})).toBeDisabled();
});
for(const status of [409,401])test(`${status} during binding retains the draft and accepted association`,async({page,request})=>{
  await setup(page,request,"legacy");await page.route("**/api/projects/*/document",route=>route.request().method()==="PUT"?route.fulfill({status,json:{errorCode:status===409?"REVISION_CONFLICT":"AUTH_REQUIRED"}}):route.continue());
  await pick(page);await page.getByRole("button",{name:"Use this file anyway"}).click();await attached(page);await expect(page.locator(".cd-owned-save")).toContainText(status===409?"Conflict":/Sign in|Signed out/i);await expect(page.getByLabel("Caption 1 text")).toHaveValue("Retained source captions");
});
test("offline binding retains the association and unsaved draft",async({page,request,context})=>{
  await setup(page,request,"legacy");await pick(page);await context.setOffline(true);await page.getByRole("button",{name:"Use this file anyway"}).click();await attached(page);await expect(page.locator(".cd-owned-save")).toContainText("Offline");await context.setOffline(false);
});
test("Stay and failed sign-out keep handles; successful sign-out erases only this account",async({page,request})=>{
  await setup(page,request,"exact",{stored:true});await attached(page);
  await page.getByLabel("Caption 1 text").fill("Unsaved local draft");
  let attempt=0;
  const open=async()=>{await page.getByLabel("Caption 1 text").fill(`Unsaved local draft ${++attempt}`);const menu=page.getByRole("button",{name:"Account menu"});if(await menu.getAttribute("aria-expanded")==="false")await menu.click();await page.getByRole("menuitem",{name:"Sign out"}).click();};
  await open();await page.getByRole("button",{name:"Stay",exact:true}).click();
  const own=`v2:00000000-0000-4000-8000-000000000001:${PROJECT_FIXTURE_ID}`;
  expect(await page.evaluate(k=>Boolean(JSON.parse(sessionStorage.getItem("captiondeck-test-source-records")??"{}")[k]),own)).toBe(true);
  await request.post("http://127.0.0.1:54329/__test/source-sign-out",{data:{fail:true}});await open();await page.getByRole("button",{name:"Sign out anyway"}).click();await expect(page.getByText(/Sign-out could not be completed/)).toBeVisible();await attached(page);
  expect(await page.evaluate(k=>Boolean(JSON.parse(sessionStorage.getItem("captiondeck-test-source-records")??"{}")[k]),own)).toBe(true);
  await request.post("http://127.0.0.1:54329/__test/source-sign-out",{data:{fail:false}});await open();await page.getByRole("button",{name:"Sign out anyway"}).click();await expect(page).toHaveURL(/\/login$/);
  const records=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("captiondeck-test-source-records")??"{}"));expect(records[own]).toBeUndefined();expect(records["v2:other-account:other-project"]).toBeTruthy();
});
test("a cross-tab session end fences pending comparison without confirmed-success cleanup",async({page,request})=>{
  await setup(page,request,"legacy");await pick(page);await page.evaluate(()=>{const channel=new BroadcastChannel("captiondeck-source-session-v2");channel.postMessage({type:"signed-out",accountId:"00000000-0000-4000-8000-000000000001"});channel.close();});
  await expect(page.getByRole("dialog")).toHaveCount(0);await expect(page.getByText("Sign in again before reconnecting a local video.")).toBeVisible();await expect(page.getByRole("button",{name:"Reconnect video"})).toBeDisabled();
});
test("late old job results cannot replace captions after a source binding",async({page,request})=>{
  const media=await setSourceReconnectFixture(request,"legacy");await installSourceHandleFixture(page,media);let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/transcription/projects/*/latest-job",async route=>{await gate;await route.fulfill({json:{job:persistenceCompletedJob}});});await signInForTest(page,editor);await pick(page);await page.getByRole("button",{name:"Use this file anyway"}).click();await attached(page);release();
  await expect(page.getByText("A transcription is available.")).toHaveCount(process.env.NEW_UI_ENABLED === "true" ? 0 : 1);await expect(page.getByLabel("Caption 1 text")).toHaveValue("Retained source captions");
});
test("keyboard/mobile comparison supports Escape and returns focus to its trigger",async({page,request})=>{
  await page.setViewportSize({width:390,height:844});await setup(page,request,"mismatch");const trigger=page.getByRole("button",{name:"Reconnect video"});await trigger.focus();await pick(page);await page.keyboard.press("Tab");
  expect(await page.getByRole("dialog").evaluate(dialog=>dialog.contains(document.activeElement))).toBe(true);await page.keyboard.press("Escape");await expect(trigger).toBeFocused();await expect(page.getByLabel("Caption 1 text")).toHaveValue("Retained source captions");
});

test("a switched browser account rejects recovery before touching account-scoped handles",async({page,request})=>{
 const media=await setSourceReconnectFixture(request,"exact");await installSourceHandleFixture(page,media,{stored:true});
 await page.route("http://127.0.0.1:54329/auth/v1/user",async route=>{
  if(route.request().method()!=="GET")return route.continue();const response=await route.fetch();const body=await response.json();await route.fulfill({response,json:{...body,id:"00000000-0000-4000-8000-000000000099"}});
 });
 await page.route("**/api/transcription/projects/*/latest-job",route=>route.fulfill({json:{job:null}}));await signInForTest(page,editor);
 await expect(page.getByText("Sign in again before reconnecting a local video.",{exact:true}).first()).toBeVisible();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("source-handle-lookups")??"[]"))).toEqual([]);
});
test("leaving the owned account/project context fences an in-flight authorization",async({page,request})=>{
 const media=await setSourceReconnectFixture(request,"exact");await installSourceHandleFixture(page,media,{stored:true});
 let release!:()=>void,arrive!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),arrived=new Promise<void>(resolve=>{arrive=resolve;});
 await page.route("http://127.0.0.1:54329/auth/v1/user",async route=>{
  if(route.request().method()!=="GET")return route.continue();arrive();await gate;try{const response=await route.fetch();await route.fulfill({response});}catch{/* Navigation may cancel the obsolete request. */}
 });
 await page.route("**/api/transcription/projects/*/latest-job",route=>route.fulfill({json:{job:null}}));await signInForTest(page,editor);await arrived;
 try{await page.getByRole("link",{name:"Go to projects"}).click();await expect(page).toHaveURL(/\/projects$/);}finally{release();}
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("source-handle-lookups")??"[]"))).toEqual([]);
});

test("old saved access is hidden when this eligible project has none",async({page,request})=>{
 await setup(page,request,"legacy",{legacy:false});await expect(page.getByText("Video not connected",{exact:true})).toBeVisible();await expect(page.getByRole("button",{name:"Remove old saved access"})).toHaveCount(0);
});
test("removing old access confirms once, hides the action, and preserves account-scoped media",async({page,request})=>{
 await setup(page,request,"exact",{stored:true,legacy:true});await attached(page);await page.getByRole("button",{name:"Video attached",exact:true}).click();await page.getByRole("menuitem",{name:"Remove old saved access"}).click();
 await expect(page.getByText("Old saved access removed")).toHaveAttribute("role","status");await page.getByRole("button",{name:"Video attached",exact:true}).click();await expect(page.getByRole("menuitem",{name:"Remove old saved access"})).toHaveCount(0);await page.getByRole("menuitem",{name:"Change video"}).press("Escape");await attached(page);
 const records=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("captiondeck-test-source-records")??"{}"));expect(records[PROJECT_FIXTURE_ID]).toBeUndefined();expect(records[`v2:00000000-0000-4000-8000-000000000001:${PROJECT_FIXTURE_ID}`]).toBeTruthy();expect(records["v2:other-account:other-project"]).toBeTruthy();
});
test("old-access removal failure shows an error, keeps the action and preserves the record",async({page,request})=>{
 await setup(page,request,"legacy",{legacy:true,failLegacyClear:true});await page.getByRole("button",{name:"Remove old saved access"}).click();await expect(page.getByRole("alert").filter({hasText:"Old saved access could not be removed"})).toBeVisible();await expect(page.getByRole("button",{name:"Remove old saved access"})).toBeVisible();
 expect(await page.evaluate(id=>JSON.parse(sessionStorage.getItem("captiondeck-test-source-records")??"{}")[id],PROJECT_FIXTURE_ID)).toBeTruthy();
});
