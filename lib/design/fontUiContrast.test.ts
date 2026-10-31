import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";

type Color=readonly [number,number,number,number];
type Pair={name:string;foreground:string;background:readonly string[];minimum:4.5|3};
// Background layers run from the opaque surface upwards. Neutral outlines are
// decorative; warning borders, dots and focus rings convey meaning. Disabled
// controls are excluded. Button text and its currentColor icon share a pair.
export const fontUiContrastPairs:readonly Pair[]=[
 {name:"Font name",foreground:"--text-primary",background:["--surface-2"],minimum:4.5},
 {name:"Header",foreground:"--text-primary",background:["--surface-1"],minimum:4.5},
 {name:"Count",foreground:"--text-secondary",background:["--surface-1"],minimum:4.5},
 {name:"Script/type chip",foreground:"--text-secondary",background:["--surface-3"],minimum:4.5},
 {name:"Full chip text",foreground:"--text-primary",background:["--surface-2","--success-wash"],minimum:4.5},
 {name:"Partial chip text",foreground:"--text-primary",background:["--surface-2","--warning-wash"],minimum:4.5},
 ...(["--surface-1","--surface-2","--surface-3"] as const).flatMap(surface=>[
  {name:"Callout heading/name on "+surface,foreground:"--text-primary",background:[surface,"--warning-wash"],minimum:4.5 as const},
  {name:"Callout body on "+surface,foreground:"--text-secondary",background:[surface,"--warning-wash"],minimum:4.5 as const},
  {name:"Warning icon/border on "+surface,foreground:"--warning",background:[surface,"--warning-wash"],minimum:3 as const},
  {name:"Warning border outer edge on "+surface,foreground:"--warning",background:[surface],minimum:3 as const},
 ]),
 {name:"Empty-state helper",foreground:"--text-secondary",background:["--surface-2"],minimum:4.5},
 {name:"Dialog helper/labels",foreground:"--text-primary",background:["--surface-3"],minimum:4.5},
 {name:"Dialog title",foreground:"--text-primary",background:["--surface-3"],minimum:4.5},
 {name:"Input/result/preview text",foreground:"--text-primary",background:["--surface-2"],minimum:4.5},
 {name:"Delete text/icon",foreground:"--danger",background:["--surface-2"],minimum:4.5},
 {name:"Delete hover text/icon",foreground:"--danger",background:["--surface-2","--danger-wash"],minimum:4.5},
 {name:"Error outside dialog",foreground:"--danger",background:["--surface-1"],minimum:4.5},
 {name:"Error inside dialog",foreground:"--danger",background:["--surface-3"],minimum:4.5},
 {name:"Import/Save text/icon",foreground:"--on-accent",background:["--accent"],minimum:4.5},
 {name:"Import/Save hover text/icon",foreground:"--on-accent",background:["--accent-hover"],minimum:4.5},
 {name:"Import/Save pressed text/icon (scoped)",foreground:"--on-accent",background:["--accent"],minimum:4.5},
 {name:"Check/Cancel text",foreground:"--text-primary",background:["--surface-2"],minimum:4.5},
 {name:"Check/Cancel hover text",foreground:"--text-primary",background:["--surface-3"],minimum:4.5},
 {name:"Full status dot",foreground:"--success",background:["--surface-2","--success-wash"],minimum:3},
 {name:"Partial status dot",foreground:"--warning",background:["--surface-2","--warning-wash"],minimum:3},
 ...(["--surface-1","--surface-2","--surface-3"] as const).map(surface=>({name:"Focus ring on "+surface,foreground:"--focus-ring",background:[surface],minimum:3 as const})),
 {name:"Import boundary against panel",foreground:"--accent",background:["--surface-1"],minimum:3},
 {name:"Save boundary against dialog",foreground:"--accent",background:["--surface-3"],minimum:3},
];
function palette(theme:"dark"|"light"):Record<string,string>{
 const css=readFileSync("lib/design/tokens.css","utf8").replace(/\/\*[\s\S]*?\*\//g,"");
 const common:Record<string,string>={},dark:Record<string,string>={},light:Record<string,string>={};
 for(const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
  const selector=block[1].trim();
  const target=selector.includes('[data-theme="dark"]')?dark:selector.includes('[data-theme="light"]')?light:selector===":root"?common:null;
  if(target)for(const prop of block[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))target[prop[1]]=prop[2].trim();
 }
 return {...common,...dark,...(theme==="light"?light:{})};
}
function color(value:string):Color{
 if(/^#[\da-f]{6}$/i.test(value))return [parseInt(value.slice(1,3),16)/255,parseInt(value.slice(3,5),16)/255,parseInt(value.slice(5,7),16)/255,1];
 const match=/^rgba?\(([^)]+)\)$/.exec(value);
 if(!match)throw new Error("Unsupported token color "+value);
 const parts=match[1].split(",").map(Number);
 if(parts.length!==3&&parts.length!==4)throw new Error("Invalid color");
 return [parts[0]/255,parts[1]/255,parts[2]/255,parts[3]??1];
}
function composite(top:Color,bottom:Color):Color{
 const alpha=top[3]+bottom[3]*(1-top[3]);
 const channel=(i:0|1|2)=>(top[i]*top[3]+bottom[i]*bottom[3]*(1-top[3]))/alpha;
 return [channel(0),channel(1),channel(2),alpha];
}
function luminance(c:Color){
 return c.slice(0,3).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
}
export function pairContrast(tokens:Record<string,string>,pair:Pick<Pair,"foreground"|"background">){
 const resolve=(name:string)=>{const value=tokens[name];if(!value)throw new Error("Missing token "+name);return color(value);};
 const background=pair.background.map(resolve).reduce((bottom,top)=>composite(top,bottom));
 if(background[3]!==1)throw new Error("Background must be opaque");
 const foreground=composite(resolve(pair.foreground),background),a=luminance(foreground),b=luminance(background);
 return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
}
describe.each(["dark","light"] as const)("Imported-font UI contrast: %s",theme=>{
 const tokens=palette(theme);
 it.each(fontUiContrastPairs)("$name",pair=>{
  const ratio=pairContrast(tokens,pair);expect(ratio,pair.name+" "+theme+": "+ratio).toBeGreaterThanOrEqual(pair.minimum);
  console.log(JSON.stringify({pair:pair.name,theme,ratio,minimum:pair.minimum}));
 });
});
it("negative control detects the original low-contrast light warning text",()=>{
 const ratio=pairContrast(palette("light"),{foreground:"--warning",background:["--surface-2","--warning-wash"]});
 expect(ratio).toBeGreaterThan(4);expect(ratio).toBeLessThan(4.5);
});
