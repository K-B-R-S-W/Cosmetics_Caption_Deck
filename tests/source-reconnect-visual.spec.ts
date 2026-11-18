import { test, expect } from "@playwright/test";
import { persistenceCompletedJob } from "./support/project-persistence-fixtures";
import { signInForTest } from "./helpers/auth";
import { setSourceReconnectFixture, installSourceHandleFixture, installSourceVisualAuthBridge, PROJECT_FIXTURE_ID, type SourceFixtureMode } from "./support/projects-fixtures";
const states=["unavailable","permission-needed","compare-mismatch","compare-probable","timing-review","unresolved-timing","attached","checking","session-ended","legacy-access","legacy-removed","audio-notice"] as const;
for(const viewport of [{name:"desktop",width:1440,height:900},{name:"mobile",width:390,height:844}]) {
  test.describe(viewport.name,()=>{
    test.use({viewport:{width:viewport.width,height:viewport.height}});
    for(const theme of ["light","dark"] as const)for(const state of states)test(`source ${state} ${theme}`,async({page,request})=>{
      const mode:SourceFixtureMode=state==="attached"||state==="checking"||state==="audio-notice"?"exact":state==="permission-needed"?"permission":state==="compare-mismatch"?"mismatch":state==="compare-probable"?"probable":state==="timing-review"||state==="unresolved-timing"?"shorter":state==="legacy-access"||state==="legacy-removed"?"legacy":"unavailable";
      const media=await setSourceReconnectFixture(request,mode);
      await installSourceVisualAuthBridge(page);
      await installSourceHandleFixture(page,media,{stored:["attached","checking","audio-notice","permission-needed","compare-mismatch","compare-probable","timing-review","unresolved-timing"].includes(state),permission:state==="permission-needed"?"prompt":"granted",legacy:state==="legacy-access"||state==="legacy-removed",holdFile:state==="checking"});
      await page.clock.install({time:new Date("2026-10-28T12:00:00Z")});
      await page.addInitScript(value=>localStorage.setItem("captiondeck-theme",value),theme);
      await page.route("**/api/transcription/projects/*/latest-job",route=>route.fulfill({json:{job:state==="audio-notice"?persistenceCompletedJob:null}}));
      await signInForTest(page,`/editor?project=${PROJECT_FIXTURE_ID}`);
      await expect(page.locator('.cd-editor-root[data-font-status="loaded"]')).toBeVisible();
      if(state==="attached"||state==="audio-notice")await expect(page.getByText("Video attached",{exact:true})).toBeVisible();
      else if(state==="checking")await expect(page.getByText("Checking video?",{exact:true})).toBeVisible();
      else if(state==="session-ended") {
        await expect(page.getByText("Video not connected",{exact:true})).toBeVisible();await page.evaluate(()=>{const channel=new BroadcastChannel("captiondeck-source-session-v2");channel.postMessage({type:"signed-out",accountId:"00000000-0000-4000-8000-000000000001"});channel.close();});await expect(page.getByText("Sign in again before reconnecting a local video.")).toBeVisible();
      }
      else if(state==="legacy-access"||state==="legacy-removed") {
        await expect(page.getByRole("button",{name:"Remove old saved access"})).toBeVisible();
        if(state==="legacy-removed"){await page.getByRole("button",{name:"Remove old saved access"}).click();await expect(page.getByText("Old saved access removed")).toBeVisible();}
      }
      else if(state==="permission-needed")await expect(page.getByRole("button",{name:"Retry access"})).toBeVisible();
      else if(state==="unavailable"){await expect(page.locator(".cd-source-status-bar")).toHaveCount(0);await expect(page.getByText(/explicit 2-second/)).toHaveCount(0);}
      else await expect(page.getByRole("dialog",{name:"Reconnect this video?"})).toBeVisible();
      if(state==="timing-review"||state==="unresolved-timing") {
        await page.getByRole("button",{name:"Use this file anyway"}).click();
        await expect(page.getByRole("dialog",{name:"Review caption timing"})).toBeVisible();
        if(state==="unresolved-timing") {await page.getByRole("button",{name:"Keep all captions and review timing"}).click();await expect(page.getByText(/MP4 export is disabled until/)).toBeVisible();await expect(page.locator(".cd-owned-save")).toContainText("Saved");}
      }
      if(state==="audio-notice")await expect(page.locator(".cd-source-audio-notice")).toBeVisible();
      // Accepted media extracts its waveform asynchronously. Never snapshot a
      // transient progress percentage; the app exposes a stable ready signal.
      if(state==="attached"||state==="audio-notice"||state==="unresolved-timing") {
        await expect(page.locator(".cd-timeline-viewport")).toHaveAttribute("data-waveform-status","ready");
      }
      await expect(page.locator("html")).toHaveAttribute("data-theme",theme);await page.evaluate(()=>document.fonts.ready);
      await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+100)));
      if(viewport.name==="desktop") {
        if(state==="attached"||state==="audio-notice") {
          const pill=page.locator("header").getByRole("button",{name:"Video attached",exact:true});await expect(pill).toBeVisible();const box=await pill.boundingBox();expect(box?.height).toBeGreaterThanOrEqual(28);expect(box?.height).toBeLessThanOrEqual(48);
        } else if(state!=="unavailable") {
          const bar=await page.locator(".cd-source-status-bar").boundingBox();expect(bar?.height).toBeGreaterThanOrEqual(44);expect(bar?.height).toBeLessThanOrEqual(48);
        }
      }
      await page.mouse.move(0,0);await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo({top:0,left:0,behavior:"instant"});});
      await expect(page).toHaveScreenshot(`polish-source-${state}-${theme}-${viewport.name}.png`,{animations:"disabled",caret:"hide"});
    });
  });
}
