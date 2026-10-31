// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {afterEach,beforeEach,it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor,cleanup} from "@testing-library/react";
import {FontImportDialog} from "./FontImportDialog";
import {ASSIGNED_SINHALA_POINTS} from "@/lib/userFonts/coverage";
import {LATIN_POINTS,type UserFont,type FontScript} from "@/lib/userFonts/types";

const fontsDescriptor=Object.getOwnPropertyDescriptor(document,"fonts");
const methods=new Map(["showModal","close"].map(name=>[name,Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,name)]));
beforeEach(()=>{
 class Face{constructor(public family:string){}async load(){return this;}}
 vi.stubGlobal("FontFace",Face);
 Object.defineProperty(document,"fonts",{configurable:true,value:{add:vi.fn(),delete:vi.fn()}});
 Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute("open","");}});
 Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute("open");}});
});
afterEach(()=>{
 cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();
 for(const[name,descriptor]of methods){if(descriptor)Object.defineProperty(HTMLDialogElement.prototype,name,descriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,name);}
 if(fontsDescriptor)Object.defineProperty(document,"fonts",fontsDescriptor);else Reflect.deleteProperty(document,"fonts");
});
async function inspect(coverage:readonly number[],script:FontScript,partial:boolean,legacyEligible=false){
 const sha256="a".repeat(64);
 const font:UserFont={id:"fixture",sha256,familyName:"Imported_"+sha256,displayName:"Coverage Fixture",format:"ttf",kind:"unicode",script,byteSize:4,coverage:[...coverage],partial,legacyEligible};
 const transport=vi.fn<typeof fetch>(async()=>Response.json({font}));
 render(<FontImportDialog fonts={[]} refresh={vi.fn()} transport={transport}/>);
 fireEvent.click(screen.getByRole("button",{name:"Import font"}));
 const file=new File(["font"],"coverage.ttf");Object.defineProperty(file,"arrayBuffer",{value:async()=>new Uint8Array([1,2,3,4]).buffer});
 fireEvent.change(screen.getByLabelText("Font file"),{target:{files:[file]}});
 fireEvent.click(screen.getByLabelText("I have permission to upload and use this font."));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Check font"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Check font"}));await screen.findByText(/Detected script/);
}
const cases:[string,readonly number[],FontScript,boolean,boolean][]=[
 ["assigned Sinhala only",ASSIGNED_SINHALA_POINTS,"sinhala",false,false],
 ["complete English only",LATIN_POINTS,"english",false,false],
 ["complete both scripts",[...ASSIGNED_SINHALA_POINTS,...LATIN_POINTS],"both",false,false],
 ["some English missing",[...ASSIGNED_SINHALA_POINTS,...LATIN_POINTS.filter(point=>point!==65)],"both",false,true],
 ["assigned Sinhala letter missing",[...ASSIGNED_SINHALA_POINTS.filter(point=>point!==0x0d85),...LATIN_POINTS],"both",true,false],
];
it.each(cases)("derives accurate dialog warnings for %s even with a stale stored boolean",async(_name,points,script,sinhalaPartial,latinPartial)=>{
 await inspect(points,script,!(sinhalaPartial||latinPartial));
 const sinhala=screen.queryByText("Some Sinhala characters are missing"),latin=screen.queryByText("Some English characters are missing");
 if(sinhalaPartial)expect(sinhala).toBeVisible();else expect(sinhala).toBeNull();
 if(latinPartial)expect(latin).toBeVisible();else expect(latin).toBeNull();
 if(sinhalaPartial||latinPartial){expect(screen.getByText("Partial coverage")).toBeVisible();expect(screen.getByText(/Missing characters use browser fallback fonts/)).toBeVisible();}
 else {expect(screen.queryByText("Partial coverage")).toBeNull();expect(screen.queryByText(/Missing characters use browser fallback fonts/)).toBeNull();}
});
it("switching to legacy keeps the approval flow and suppresses Unicode coverage warnings",async()=>{
 await inspect([65,0x0d85],"both",true,true);
 expect(screen.getByText("Some Sinhala characters are missing")).toBeVisible();expect(screen.getByText("Some English characters are missing")).toBeVisible();
 fireEvent.change(screen.getByLabelText("Font type"),{target:{value:"legacy_fm"}});
 expect(screen.queryByText("Partial coverage")).toBeNull();expect(screen.queryByText("Some Sinhala characters are missing")).toBeNull();expect(screen.queryByText("Some English characters are missing")).toBeNull();
 expect(screen.getByLabelText("I reviewed and approve the Sinhala legacy preview.")).not.toBeChecked();expect(screen.getByRole("button",{name:"Save font"})).toBeDisabled();
});
