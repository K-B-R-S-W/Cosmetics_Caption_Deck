import {it,expect} from "vitest";
import {Font,Glyph,Path} from "opentype.js";
import {ASSIGNED_SINHALA_POINTS,fontCoverageFlags} from "./coverage";
import {LATIN_POINTS,SINHALA_POINTS,type FontScript} from "./types";
import {validateFont,LEGACY_REQUIRED_POINTS} from "./validation";

function fixture(points:readonly number[]){
 const path=new Path();path.moveTo(0,0);path.lineTo(100,0);path.lineTo(100,100);path.close();
 return new Uint8Array(new Font({familyName:"Synthetic Coverage",styleName:"Regular",unitsPerEm:1000,ascender:800,descender:-200,glyphs:[new Glyph({name:".notdef",advanceWidth:500,path}),...points.map((unicode,index)=>new Glyph({name:"g"+index,unicode,advanceWidth:500,path}))]}).toArrayBuffer());
}
it("pins all 91 assigned Sinhala points and excludes the 37 offline Unicode-unassigned points",()=>{
 expect(ASSIGNED_SINHALA_POINTS).toHaveLength(91);expect(new Set(ASSIGNED_SINHALA_POINTS).size).toBe(91);
 expect(ASSIGNED_SINHALA_POINTS).toEqual(SINHALA_POINTS.filter(point=>! /\p{Unassigned}/u.test(String.fromCodePoint(point))));
 expect(SINHALA_POINTS.filter(point=>!ASSIGNED_SINHALA_POINTS.includes(point))).toHaveLength(37);
 for(const point of [0x0d81,0x0d85,0x0dca,0x0de6,0x0df4])expect(ASSIGNED_SINHALA_POINTS).toContain(point);
});
const cases:[string,readonly number[],FontScript,boolean,boolean][]=[
 ["assigned Sinhala only without unassigned points",ASSIGNED_SINHALA_POINTS,"sinhala",false,false],
 ["complete English only without Sinhala",LATIN_POINTS,"english",false,false],
 ["complete both scripts",[...ASSIGNED_SINHALA_POINTS,...LATIN_POINTS],"both",false,false],
 ["both scripts missing English A",[...ASSIGNED_SINHALA_POINTS,...LATIN_POINTS.filter(point=>point!==65)],"both",false,true],
 ["both scripts missing assigned Sinhala letter A",[...ASSIGNED_SINHALA_POINTS.filter(point=>point!==0x0d85),...LATIN_POINTS],"both",true,false],
];
it.each(cases)("validates %s and derives the separate flags without storing them",async(_name,points,script,sinhalaPartial,latinPartial)=>{
 const result=await validateFont(fixture(points),"otf","unicode");
 expect(result.script).toBe(script);expect(result.partial).toBe(sinhalaPartial||latinPartial);
 expect(fontCoverageFlags(result)).toEqual({sinhalaPartial,latinPartial});
 expect(result).not.toHaveProperty("sinhalaPartial");expect(result).not.toHaveProperty("latinPartial");
 expect(result.coverage.filter(point=>point>=0x0d80&&point<=0x0dff).every(point=>ASSIGNED_SINHALA_POINTS.includes(point))).toBe(true);
});
it("never warns for an absent or unclaimed script",()=>{
 expect(fontCoverageFlags({coverage:[...LATIN_POINTS,0x0d85],script:"english",kind:"unicode"})).toEqual({sinhalaPartial:false,latinPartial:false});
 expect(fontCoverageFlags({coverage:[...ASSIGNED_SINHALA_POINTS,65],script:"sinhala",kind:"unicode"})).toEqual({sinhalaPartial:false,latinPartial:false});
});
it("keeps a validated legacy FM font non-partial and suppresses both flags",async()=>{
 const result=await validateFont(fixture(LEGACY_REQUIRED_POINTS),"otf","legacy_fm");
 expect(result.kind).toBe("legacy_fm");expect(result.partial).toBe(false);
 expect(fontCoverageFlags(result)).toEqual({sinhalaPartial:false,latinPartial:false});
});
