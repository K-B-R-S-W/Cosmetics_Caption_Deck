import { test, expect } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";
import { signInForTest } from "./helpers/auth";
import { setSourceReconnectFixture, installSourceHandleFixture, installSourceVisualAuthBridge, PROJECT_FIXTURE_ID, type SourceFixtureMode } from "./support/projects-fixtures";
const states=["unavailable","permission-needed","compare-mismatch","compare-probable","timing-review","unresolved-timing"] as const;
for(const viewport of [{name:"desktop",width:1440,height:900},{name:"mobile",width:390,height:844}]) {
  test.describe(viewport.name,()=>{
    test.use({viewport:{width:viewport.width,height:viewport.height}});
    for(const theme of ["light","dark"] as const)for(const state of states)test(`source ${state} ${theme}`,async({page,request})=>{
      const mode:SourceFixtureMode=state==="permission-needed"?"permission":state==="compare-mismatch"?"mismatch":state==="compare-probable"?"probable":state==="timing-review"||state==="unresolved-timing"?"shorter":"unavailable";
      const media=await setSourceReconnectFixture(request,mode);
      await installSourceVisualAuthBridge(page);
      await installSourceHandleFixture(page,media,{stored:state!=="unavailable",permission:state==="permission-needed"?"prompt":"granted"});
      await page.clock.install({time:new Date("2026-10-28T12:00:00Z")});
      await page.addInitScript(value=>localStorage.setItem("captiondeck-theme",value),theme);
      await page.route("**/api/transcription/projects/*/latest-job",route=>route.fulfill({json:{job:null}}));
      await signInForTest(page,`/editor?project=${PROJECT_FIXTURE_ID}`);
      await expect(page.locator('.cd-editor-root[data-font-status="loaded"]')).toBeVisible();
      if(state==="permission-needed")await expect(page.getByRole("button",{name:"Retry access"})).toBeVisible();
      else if(state==="unavailable")await expect(page.getByText(/Your captions are saved. Reconnect/)).toBeVisible();
      else await expect(page.getByRole("dialog",{name:"Reconnect this video?"})).toBeVisible();
      if(state==="timing-review"||state==="unresolved-timing") {
        await page.getByRole("button",{name:"Use this file anyway"}).click();
        await expect(page.getByRole("dialog",{name:"Review caption timing"})).toBeVisible();
        if(state==="unresolved-timing") {await page.getByRole("button",{name:"Keep all captions and review timing"}).click();await expect(page.getByText(/MP4 export is disabled until/)).toBeVisible();await expect(page.locator(".cd-owned-save")).toContainText("Saved");}
      }
      await expect(page.locator("html")).toHaveAttribute("data-theme",theme);await page.evaluate(()=>document.fonts.ready);
      await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+100)));
      await page.mouse.move(0,0);await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo({top:0,left:0,behavior:"instant"});});
      const directory=path.join(process.cwd(),"tests/source-reconnect-visual.spec.ts-candidates");fs.mkdirSync(directory,{recursive:true});
      // Candidate-only capture. No tracked baseline is read, replaced or adopted.
      await page.screenshot({path:path.join(directory,`source-${state}-${theme}-${viewport.name}-production-csp-win32.png`),animations:"disabled",caret:"hide"});
    });
  });
}
