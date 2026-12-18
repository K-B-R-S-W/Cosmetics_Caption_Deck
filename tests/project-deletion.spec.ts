import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { PROJECT_DELETE_ENABLED } from "../lib/projects/projectDeleteFlag";
import { signInForTest } from "./helpers/auth";
import { NEW_UI, deletedMessage, openDeleteDialog, projectCards } from "./helpers/ui";
import { setProjectsFixture, setSourceReconnectFixture, installSourceHandleFixture, PROJECT_FIXTURE_ID } from "./support/projects-fixtures";
import { setPersistenceFixture, openPersistenceProject } from "./support/project-persistence-fixtures";

test.describe.configure({ mode:"serial" });
const enabled = PROJECT_DELETE_ENABLED;
const button = (page:Page) => page.getByRole("button",{name:"Delete",exact:true}).first();
const confirm = (page:Page) => page.getByRole("button",{name:"Delete permanently",exact:true});
test("flag off retains disabled Delete and existing explanation",async({page,request})=>{
  test.skip(enabled,"Production gate is enabled; explicit flag-off coverage runs through the component prop in Vitest");
  await setProjectsFixture(request);await signInForTest(page,"/projects");
  await expect(button(page)).toBeDisabled();await expect(page.getByText("Available after cleanup-safe deletion is added").first()).toBeVisible();
});
test.describe("enabled mocked deletion",()=>{
  test.skip(!enabled,"Deletion is disabled by the production constant");
  test.beforeEach(async({request})=>{await setProjectsFixture(request);});
  test("Cancel, Escape, default focus and Enter in the title never delete",async({page,request})=>{
  test.skip(NEW_UI, "Classic Projects dialog. The same checks for the new page are in tests/v2/projects-v2.spec.ts");
    await signInForTest(page,"/projects");const trigger=button(page);await trigger.click();
    const dialog=page.getByRole("dialog");await expect(dialog.getByRole("button",{name:"Cancel",exact:true})).toBeFocused();
    await dialog.locator(".cd-project-delete-title").click();await page.keyboard.press("Enter");expect((await (await request.get("http://127.0.0.1:54329/__test/deletion")).json()).calls).toBe(0);
    await page.keyboard.press("Escape");await expect(dialog).not.toBeVisible();await expect(trigger).toBeFocused();
    await trigger.focus();await page.keyboard.press("Enter");await expect(dialog).toBeVisible();
    await page.keyboard.press("Shift+Tab");await page.keyboard.press("Tab");await expect(dialog.getByRole("button",{name:"Cancel",exact:true})).toBeFocused();
    await dialog.getByRole("button",{name:"Cancel",exact:true}).click();await expect(trigger).toBeFocused();
  });
  test("202 removes the card, is double-click safe, and clears only the confirmed project's local handle",async({page,request})=>{
    const media=await setSourceReconnectFixture(request,"exact");await installSourceHandleFixture(page,media,{stored:true,legacy:false});
    await signInForTest(page,"/projects");
    await page.evaluate(()=>{const key="captiondeck-test-source-records";const rows=JSON.parse(sessionStorage.getItem(key)!);rows["v2:00000000-0000-4000-8000-000000000001:another-project"]={name:"another.mp4"};sessionStorage.setItem(key,JSON.stringify(rows));});
    await openDeleteDialog(page);
    let release!:()=>void;const gate=new Promise<void>(done=>{release=done;});await page.route("**/api/projects/*",async route=>{if(route.request().method()==="DELETE")await gate;await route.continue();});
    await confirm(page).evaluate((node:HTMLButtonElement)=>{node.click();node.click();});await expect(page.getByRole("button",{name:"Deleting..."})).toBeDisabled();release();
    await expect(deletedMessage(page)).toBeVisible();await expect(projectCards(page)).toHaveCount(0);
    await expect.poll(async()=>Object.keys(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("captiondeck-test-source-records")!)))).toEqual(["v2:other-account:other-project","v2:00000000-0000-4000-8000-000000000001:another-project"]);
    expect((await(await request.get("http://127.0.0.1:54329/__test/deletion")).json()).calls).toBe(1);
  });
  for(const [mode,copy] of [["conflict","This project changed elsewhere. Refresh and try again."],["unavailable","Couldn't connect. Check your connection and try again."],["drift","Couldn't delete this project. Please try again later or contact an admin."]] as const)
    test(`${mode} retains the card and dialog`,async({page,request})=>{
      await request.post("http://127.0.0.1:54329/__test/deletion",{data:{mode}});await signInForTest(page,"/projects");await openDeleteDialog(page);await confirm(page).click();
      await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(copy);await expect(projectCards(page)).toHaveCount(2);await expect(confirm(page)).toBeEnabled();
      if(mode==="unavailable"){await request.post("http://127.0.0.1:54329/__test/deletion",{data:{mode:"success"}});await confirm(page).click();await expect(deletedMessage(page)).toBeVisible();}
    });
  test("404 removes the already-gone card with a neutral message",async({page,request})=>{
    await request.post("http://127.0.0.1:54329/__test/deletion",{data:{mode:"not-found"}});await signInForTest(page,"/projects");await openDeleteDialog(page);await confirm(page).click();await expect(page.getByText("This project is no longer available.")).toBeVisible();await expect(projectCards(page)).toHaveCount(1);
  });
  test("offline deletion can be retried without closing the dialog",async({page,context})=>{
    await signInForTest(page,"/projects");await openDeleteDialog(page);await context.setOffline(true);await confirm(page).click();await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Check your connection");await context.setOffline(false);await confirm(page).click();await expect(deletedMessage(page)).toBeVisible();
  });
  test("mobile keyboard-only permanent confirmation",async({page})=>{
    test.skip(NEW_UI,"Focuses the classic Delete button; the new page opens it from a menu");
    await page.setViewportSize({width:390,height:844});await signInForTest(page,"/projects");await button(page).focus();await page.keyboard.press("Enter");await expect(page.getByRole("button",{name:"Cancel",exact:true})).toBeFocused();await page.keyboard.press("Tab");await expect(confirm(page)).toBeFocused();await page.keyboard.press("Enter");await expect(deletedMessage(page)).toBeVisible();
  });
});
test("open editor observes deletion, retains Copy/Download draft and stops all autosave/retry",async({page,request,context})=>{
  const media=await setSourceReconnectFixture(request,"exact");await installSourceHandleFixture(page,media,{stored:true,legacy:false});
  await context.grantPermissions(["clipboard-read","clipboard-write"]);await openPersistenceProject(page);
  if(!NEW_UI)await expect(page.getByRole("button",{name:"Video attached",exact:true})).toBeVisible();
  await request.post("http://127.0.0.1:54329/__test/deletion",{data:{deleteElsewhere:true,projectId:PROJECT_FIXTURE_ID}});
  await page.getByLabel("Caption 1 text",{exact:true}).fill("Retained deleted project draft");
  const panel=page.getByRole("region",{name:"Unavailable project"});await expect(panel).toContainText("This project was deleted");await expect(page.locator(".cd-owned-save")).toContainText("not saved");
  await expect(page.locator("video")).not.toHaveAttribute("src", /.+/);
  await expect.poll(()=>page.evaluate(()=>Object.keys(JSON.parse(sessionStorage.getItem("captiondeck-test-source-records")!)))).toEqual(["v2:other-account:other-project"]);
  await panel.getByRole("button",{name:"Copy draft",exact:true}).click();expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe("Retained deleted project draft");
  const download=page.waitForEvent("download");await panel.getByRole("button",{name:"Download draft",exact:true}).click();const file=await download;expect(await fs.readFile((await file.path())!,"utf8")).toContain("Retained deleted project draft");
  let puts=0;page.on("request",r=>{if(r.method()==="PUT"&&r.url().includes("/document"))puts++;});
  await page.getByLabel("Caption 1 text",{exact:true}).fill("Still only local");await page.clock.install();await page.clock.runFor(15000);expect(puts).toBe(0);await expect(page.locator(".cd-owned-save")).not.toHaveText("Saved");
  await panel.getByRole("button",{name:"Back to projects"}).click();await expect(page).toHaveURL(/\/projects$/);
});
test("a generic missing receipt preserves the local draft without claiming deletion",async({page,request})=>{
  await setPersistenceFixture(request,"current");await openPersistenceProject(page);
  await page.route("**/api/projects/*/document",route=>route.request().method()==="PUT"?route.fulfill({status:404,json:{errorCode:"PROJECT_NOT_FOUND"}}):route.continue());
  await page.getByLabel("Caption 1 text",{exact:true}).fill("Generic not-found draft");const panel=page.getByRole("region",{name:"Unavailable project"});await expect(panel).toContainText("This project is no longer available");await expect(panel).not.toContainText("This project was deleted");await expect(page.getByLabel("Caption 1 text",{exact:true})).toHaveValue("Generic not-found draft");
});
