// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,within,waitFor} from "@testing-library/react";
import {readFileSync} from "node:fs";
import {FontImportDialog} from "./FontImportDialog";
import styles from "./ImportedFontsList.module.css";
import {ImportedFontsList} from "./ImportedFontsList";
import {FontCoverageWarnings} from "./FontCoverageWarnings";
import {ASSIGNED_SINHALA_POINTS} from "@/lib/userFonts/coverage";
import {FONT_LIMITS,LATIN_POINTS,type UserFont} from "@/lib/userFonts/types";
const base:UserFont={id:"fixture",sha256:"a".repeat(64),familyName:"Imported_fixture",displayName:"Fixture font",format:"ttf",kind:"unicode",script:"both",coverage:[...ASSIGNED_SINHALA_POINTS,...LATIN_POINTS],byteSize:4,partial:true,legacyEligible:true};
afterEach(cleanup);
it("header count uses the shared account limit and primary Import button",()=>{
 const onImport=vi.fn();render(<ImportedFontsList fonts={[base]} busy={false} onImport={onImport} onDelete={vi.fn()}/>);
 expect(screen.getByRole("heading",{name:"Imported fonts"})).toBeVisible();
 expect(screen.getByText(`1 of ${FONT_LIMITS.perAccount}`)).toBeVisible();
 const button=screen.getByRole("button",{name:"Import font"});expect(button).toHaveClass("cd-btn-primary");fireEvent.click(button);expect(onImport).toHaveBeenCalledOnce();
});
it("empty state keeps one Import action and the exact private-account explanation",()=>{
 render(<ImportedFontsList fonts={[]} busy={false} onImport={vi.fn()} onDelete={vi.fn()}/>);
 expect(screen.getByText(`0 of ${FONT_LIMITS.perAccount}`)).toBeVisible();
 expect(screen.getByText("Add your own Sinhala or English fonts. They stay private to your account.")).toBeVisible();
 expect(screen.getAllByRole("button",{name:"Import font"})).toHaveLength(1);expect(screen.queryByRole("list")).toBeNull();
});
it.each([
 {name:"full",font:base,script:"Sinhala + English",type:"Unicode",warning:null},
 {name:"partial Sinhala",font:{...base,coverage:base.coverage.filter(p=>p!==0x0d85),partial:false},script:"Sinhala + English",type:"Unicode",warning:"Some Sinhala characters are missing"},
 {name:"partial English",font:{...base,coverage:base.coverage.filter(p=>p!==65),partial:false},script:"Sinhala + English",type:"Unicode",warning:"Some English characters are missing"},
 {name:"Sinhala only",font:{...base,script:"sinhala" as const,coverage:[...ASSIGNED_SINHALA_POINTS]},script:"Sinhala",type:"Unicode",warning:null},
 {name:"English only",font:{...base,script:"english" as const,coverage:LATIN_POINTS},script:"English",type:"Unicode",warning:null},
 {name:"legacy",font:{...base,kind:"legacy_fm" as const,script:"sinhala" as const,coverage:[65]},script:"Sinhala",type:"Legacy FM/4u",warning:null},
])("card shows derived coverage and script/type chips for $name",({font,script,type,warning})=>{
 render(<ImportedFontsList fonts={[font]} busy={false} onImport={vi.fn()} onDelete={vi.fn()}/>);
 const card=screen.getByRole("listitem");expect(within(card).getByTitle(font.displayName)).toHaveTextContent(font.displayName);
 expect(within(card).getByText(script)).toBeVisible();expect(within(card).getByText(type)).toBeVisible();
 if(warning){expect(within(card).getAllByText("Partial coverage")).toHaveLength(2);expect(within(card).getByText(warning)).toBeVisible();expect(within(card).getByRole("status")).toHaveTextContent("Missing characters use browser fallback fonts.");}
 else{expect(within(card).getByText("Full coverage")).toBeVisible();expect(within(card).queryByRole("status")).toBeNull();}
});
it("Delete keeps its accessible name, visible short label, busy state and direct callback",()=>{
 const onDelete=vi.fn();const view=render(<ImportedFontsList fonts={[base]} busy={false} onImport={vi.fn()} onDelete={onDelete}/>);
 const button=screen.getByRole("button",{name:"Delete Fixture font"});expect(button).toHaveTextContent("Delete");expect(button).not.toHaveTextContent("Fixture font");fireEvent.click(button);expect(onDelete).toHaveBeenCalledExactlyOnceWith(base);
 view.rerender(<ImportedFontsList fonts={[base]} busy={true} onImport={vi.fn()} onDelete={onDelete}/>);expect(button).toBeDisabled();fireEvent.click(button);expect(onDelete).toHaveBeenCalledOnce();
});
it("long font names retain the complete title",()=>{
 const displayName="Long synthetic font name ".repeat(20)+"End";render(<ImportedFontsList fonts={[{...base,displayName}]} busy={false} onImport={vi.fn()} onDelete={vi.fn()}/>);
 const name=within(screen.getByRole("listitem")).getByText(displayName);
 expect(name.getAttribute("title")).toBe(displayName);expect(name).toHaveClass(styles.name);expect(name).not.toHaveAttribute("style");
 const css=readFileSync("components/editor/ImportedFontsList.module.css","utf8");expect(css).toMatch(/\.name\s*\{[^}]*text-overflow:\s*ellipsis/s);
});
it("callout keeps exact strings, optional name and warning-only styling",()=>{
 const font={...base,coverage:[0x0d85,65]};const view=render(<FontCoverageWarnings font={font}/>);
 expect(screen.queryByText(base.displayName)).toBeNull();
 for(const text of ["Partial coverage","Some Sinhala characters are missing","Some English characters are missing"])expect(screen.getByText(text)).toBeVisible();
 expect(screen.getAllByText("Missing characters use browser fallback fonts.",{exact:false})).toHaveLength(2);
 view.rerender(<FontCoverageWarnings font={font} fontName={base.displayName}/>);expect(screen.getByText(base.displayName)).toBeVisible();expect(screen.getByRole("status").className).not.toMatch(/danger/i);
 const css=readFileSync("components/editor/FontCoverageWarnings.module.css","utf8");expect(css).toContain("var(--warning-wash)");expect(css).not.toContain("--danger");expect(css).toContain("var(--text-secondary)");
});

it("card Delete makes exactly one request with the existing cache and credentials options",async()=>{
 const transport=vi.fn<typeof fetch>(async()=>Response.json({deleted:true})),refresh=vi.fn();
 render(<FontImportDialog fonts={[base]} refresh={refresh} transport={transport}/>);
 fireEvent.click(screen.getByRole("button",{name:"Delete "+base.displayName}));
 await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());
 expect(transport).toHaveBeenCalledExactlyOnceWith("/api/user-fonts/"+base.sha256,{method:"DELETE",cache:"no-store",credentials:"same-origin"});
});
