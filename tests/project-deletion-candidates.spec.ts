import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { PROJECT_DELETE_ENABLED } from "../lib/projects/projectDeleteFlag";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";
import { setProjectsFixture } from "./support/projects-fixtures";
import { openPersistenceProject, setPersistenceFixture, PERSISTENCE_ID } from "./support/project-persistence-fixtures";
const directory = "tests/project-deletion-visual-candidates/delete-enabled";
test.describe.configure({mode:"serial"});
test.skip(!PROJECT_DELETE_ENABLED, "Deletion is disabled by the production constant");
for (const viewport of [{name:"desktop",width:1440,height:900},{name:"mobile",width:390,height:844}])
for (const theme of ["light","dark"] as const)
for (const state of ["confirm","conflict","retryable","failed","deleted","not-found"] as const)
test(`deletion candidate ${state} ${theme} ${viewport.name}`,async({page,request})=>{
  test.skip(NEW_UI&&state!=="deleted"&&state!=="not-found","Screenshots of the classic Projects dialog");
  await page.setViewportSize(viewport);
  await page.addInitScript(value=>localStorage.setItem("captiondeck-theme",value),theme);
  await page.clock.install({time:new Date("2026-10-29T12:00:00Z")});
  if(state==="deleted"||state==="not-found") {
    await setPersistenceFixture(request,"current");await openPersistenceProject(page);
    if(state==="deleted")await request.post("http://127.0.0.1:54329/__test/deletion",{data:{deleteElsewhere:true,projectId:PERSISTENCE_ID}});
    else await page.route("**/api/projects/*/document",route=>route.request().method()==="PUT"?route.fulfill({status:404,json:{errorCode:"PROJECT_NOT_FOUND"}}):route.continue());
    await page.getByLabel("Caption 1 text",{exact:true}).fill("Local draft retained after project became unavailable.");await page.clock.runFor(1500);
    await expect(page.getByRole("region",{name:"Unavailable project"})).toContainText(state==="deleted"?"This project was deleted":"This project is no longer available");
  }else {
    await setProjectsFixture(request);await signInForTest(page,"/projects");
    await page.getByRole("button",{name:"Delete",exact:true}).first().click();
    if(state!=="confirm") {
      await request.post("http://127.0.0.1:54329/__test/deletion",{data:{mode:state==="retryable"?"unavailable":state==="failed"?"drift":"conflict"}});
      await page.getByRole("button",{name:"Delete permanently",exact:true}).click();await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
    }
  }
  await expect(page.locator("html")).toHaveAttribute("data-theme",theme);await page.evaluate(()=>document.fonts.ready);
  await page.mouse.move(0,0);await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();});
  await mkdir(directory,{recursive:true});await page.screenshot({path:`${directory}/deletion-${state}-${theme}-${viewport.name}.png`,animations:"disabled",caret:"hide"});
});
