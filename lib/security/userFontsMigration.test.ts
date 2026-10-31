import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
const sql=readFileSync("supabase/migrations/20261030110000_phase6_run5_user_fonts.sql","utf8");
const rollback=readFileSync("supabase/rollback/phase6_run5_user_fonts_rollback.sql","utf8");
const verification=readFileSync("supabase/verification/phase6_run5_readonly.sql","utf8");

function stripComments(text:string) {
 return text.replace(/\/\*[\s\S]*?\*\//g,"").replace(/--[^\n]*/g,"");
}
function migrationChecks(text:string) {
 const clean=stripComments(text);
 const functions=[...clean.matchAll(/CREATE FUNCTION public\.(\w+)[\s\S]*?\$\$[\s\S]*?\$\$;/g)].map(match=>match[0]);
 return {
  rls:/ALTER TABLE public\.user_fonts ENABLE ROW LEVEL SECURITY\s*;/i.test(clean),
  clientGrants:!/GRANT\s+[^;]+\bON\s+(?:TABLE\s+)?public\.user_fonts\s+TO\s+[^;]*\b(?:authenticated|anon|PUBLIC)\b/i.test(clean),
  functionSettings:functions.length===4 && functions.every(body=>/SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s'/.test(body)),
  policies:!/CREATE POLICY[^;]+ON\s+(?:public\.)?user_fonts\b/i.test(clean),
  bucket:/VALUES\s*\('user-fonts','user-fonts',false,4194304,/.test(clean),
  script:/script text NOT NULL CHECK \(script IN \('sinhala','english','both'\)\)/.test(clean),
  kind:/kind text NOT NULL CHECK \(kind IN \('unicode','legacy_fm'\)\)/.test(clean),
 };
}
function rollbackChecks(text:string) {
 const clean=stripComments(text),guard=clean.indexOf("USER_FONTS_ROLLBACK_REFUSED"),drop=clean.indexOf("DROP FUNCTION");
 return guard>=0&&guard<drop&&clean.includes("IF EXISTS(SELECT 1 FROM public.user_fonts) OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='user-fonts')");
}

describe("unapplied private account-font SQL",()=>{
 it("enables RLS with no metadata client policies or direct grants",()=>{expect(sql).toContain("ALTER TABLE public.user_fonts ENABLE ROW LEVEL SECURITY");expect(sql).toContain("REVOKE ALL ON TABLE public.user_fonts FROM PUBLIC, anon, authenticated, service_role");expect(sql).not.toMatch(/CREATE POLICY[^;]+ON public.user_fonts/i);expect(sql).toContain("REFERENCES auth.users(id) ON DELETE CASCADE");});
 it("restricts bucket privacy and owner paths even against broad client policies",()=>{expect(sql).toContain("'user-fonts','user-fonts',false,4194304");expect(sql).toContain("AS RESTRICTIVE");expect(sql).toContain("FOR ALL TO anon, authenticated");expect(sql).toContain("storage_path = owner_id::text || '/' || sha256");expect(sql).toContain("USING (bucket_id <> 'user-fonts') WITH CHECK (bucket_id <> 'user-fonts')");});
 it("keeps each RPC owner-scoped, security definer and service-only",()=>{expect(sql.match(/SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s'/g)).toHaveLength(4);expect(sql).toContain("FROM PUBLIC,anon,authenticated");expect(sql).toContain("TO service_role");expect(sql).toContain("WHERE owner_id=p_owner AND sha256=p_hash");expect(sql).toContain("WHERE id=p_owner FOR UPDATE");expect(sql).toContain(">=20");expect(sql).toContain("UNIQUE(owner_id,sha256)");});
 it("constrains formats, kinds, scripts, size and attestation",()=>{for(const value of ["format IN ('ttf','otf')","kind IN ('unicode','legacy_fm')","script IN ('sinhala','english','both')","byte_size BETWEEN 1 AND 4194304","CHECK (license_attested)","kind <> 'legacy_fm' OR script = 'sinhala'"])expect(sql).toContain(value);expect(sql).not.toContain("woff2");});
 it("refuses rollback if rows or objects remain",()=>{expect(rollback.indexOf("USER_FONTS_ROLLBACK_REFUSED")).toBeLessThan(rollback.indexOf("DROP FUNCTION"));expect(rollback).toContain("EXISTS(SELECT 1 FROM public.user_fonts)");expect(rollback).toContain("EXISTS(SELECT 1 FROM storage.objects");});
 it("verification is SELECT-only and covers all access/catalog checks",()=>{const clean=stripComments(verification);expect(clean.trim()).toMatch(/^WITH /);expect(clean).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|GRANT|REVOKE|DO|CALL)\b/i);for(const value of ["table_rls","zero_policies","zero_client_grants","private_bucket","function_settings","function_client_denial","function_service_grants","script_constraint","kind_constraint"])expect(verification).toContain(value);});
});

describe("in-memory SQL security mutations",()=>{
 it("the unmutated migration passes every check and rollback refuses populated state",()=>{
  expect(Object.values(migrationChecks(sql))).not.toContain(false);
  expect(rollbackChecks(rollback)).toBe(true);
 });
 it.each([
  {name:"authenticated table GRANT",check:"clientGrants",mutate:(text:string)=>text+"\nGRANT SELECT ON public.user_fonts TO authenticated;"},
  {name:"removed RLS",check:"rls",mutate:(text:string)=>text.replace("ALTER TABLE public.user_fonts ENABLE ROW LEVEL SECURITY;","")},
  {name:"one public search_path",check:"functionSettings",mutate:(text:string)=>text.replace("SET search_path = ''","SET search_path = public")},
  {name:"authenticated table policy",check:"policies",mutate:(text:string)=>text+"\nCREATE POLICY unsafe ON public.user_fonts FOR SELECT TO authenticated USING (true);"},
  {name:"anon table policy",check:"policies",mutate:(text:string)=>text+"\nCREATE POLICY unsafe ON public.user_fonts FOR SELECT TO anon USING (true);"},
  {name:"public bucket",check:"bucket",mutate:(text:string)=>text.replace("'user-fonts','user-fonts',false","'user-fonts','user-fonts',true")},
  {name:"loose script constraint",check:"script",mutate:(text:string)=>text.replace("script IN ('sinhala','english','both')","script IN ('sinhala','english','both','anything')")},
  {name:"loose kind constraint",check:"kind",mutate:(text:string)=>text.replace("kind IN ('unicode','legacy_fm')","kind IN ('unicode','legacy_fm','anything')")},
 ] as const)("detects exactly one $name mutation",({check,mutate})=>{
  expect(migrationChecks(sql)[check]).toBe(true);
  const changed=mutate(sql);expect(changed).not.toBe(sql);
  expect(migrationChecks(changed)[check]).toBe(false);
 });
 it("ignores GRANT statements in line and block comments without masking active grants",()=>{
  const grant="GRANT SELECT ON public.user_fonts TO authenticated;";
  expect(migrationChecks(sql+"\n-- "+grant+"\n/* "+grant+" */")).toEqual(migrationChecks(sql));
  expect(migrationChecks(sql+"\n-- harmless\n"+grant).clientGrants).toBe(false);
 });
 it("detects removal of rollback's refusal guard",()=>{
  const changed=rollback.replace(/DO \$\$[\s\S]*?END; \$\$;/,"");
  expect(changed).not.toBe(rollback);
  expect(rollbackChecks(rollback)).toBe(true);expect(rollbackChecks(changed)).toBe(false);
 });
});


// Static shape check for this SELECT-only report, not a PostgreSQL parser.
function splitTopLevelSql(text:string,separator:RegExp):string[] {
 const parts:string[]=[];let start=0,depth=0,quote:string|null=null;
 for(let index=0;index<text.length;index++){
  const character=text[index];
  if(quote!==null){
   if(character===quote){if(text[index+1]===quote)index++;else quote=null;}
   continue;
  }
  if(character==="'"||character==='"'){quote=character;continue;}
  if(character==="("){depth++;continue;}
  if(character===")"){depth--;if(depth<0)throw new Error("Unbalanced SQL parentheses");continue;}
  if(depth!==0)continue;
  const match=separator.exec(text.slice(index));
  if(match&&match.index===0){
   parts.push(text.slice(start,index));index+=match[0].length-1;start=index+1;
  }
 }
 if(depth!==0||quote!==null)throw new Error("Unbalanced SQL expression");
 parts.push(text.slice(start));return parts;
}
function verificationColumns(text:string){
 const match=stripComments(text).match(/\bWITH\s+checks\s*\([^)]*\)\s+AS\s*\(([\s\S]*)\)\s*SELECT\b/i);
 if(!match)throw new Error("Missing checks CTE");
 return splitTopLevelSql(match[1],/^UNION\s+ALL\b/i).map(branch=>{
  if(!/^\s*SELECT\b/i.test(branch))throw new Error("Missing branch SELECT");
  const expression=branch.replace(/^\s*SELECT\b/i,"");
  const list=splitTopLevelSql(expression,/^FROM\b/i)[0];
  const name=list.match(/^\s*'([^']+)'/)?.[1];
  if(!name)throw new Error("Missing check name");
  return {name,columns:splitTopLevelSql(list,/^,/).length};
 });
}
function assertThreeColumns(text:string){
 const branches=verificationColumns(text);
 expect(branches).toHaveLength(11);
 for(const branch of branches)expect(branch.columns,branch.name).toBe(3);
}

describe("static verification report column shape",()=>{
 it("has exactly three top-level SELECT columns in every UNION ALL branch",()=>{
  assertThreeColumns(verification);
  console.info("VERIFICATION_COLUMNS",JSON.stringify(verificationColumns(verification)));
 });
 it("rejects an in-memory branch with its third column removed",()=>{
  const changed=verification.replace(",count(*)=4,'service role can execute' FROM",",count(*)=4 FROM");
  expect(changed).not.toBe(verification);
  expect(verificationColumns(changed).find(branch=>branch.name==="function_service_grants")).toEqual({name:"function_service_grants",columns:2});
  expect(()=>assertThreeColumns(changed)).toThrow();
 });
 it("ignores commas and UNION ALL inside quoted text, doubled quotes and nested parentheses",()=>{
  const expression=`'label,with''quote',coalesce(concat('a,b','c'),'x'),"identifier,with""quote"`;
  expect(splitTopLevelSql(expression,/^,/)).toHaveLength(3);
  expect(splitTopLevelSql("'text UNION ALL text',concat('a,b','c'),3",/^UNION\s+ALL\b/i)).toHaveLength(1);
 });
});
