import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { fontAction,type FontOptions } from "@/lib/userFonts/actions";
export const runtime="nodejs";
type Context={params:Promise<{hash:string}>};
export function createFontGet(options:FontOptions={}){
 return (request:Request,context:Context)=>{
  return withVerifiedUser<Context>(async(req,user,ctx)=>fontAction("GET",options,(await ctx.params).hash)(req,user),options.verify)(request,context).then(response=>{
   if(response.ok && response.headers.get("content-type")?.startsWith("font/"))response.headers.set("Cache-Control","private, max-age=31536000, immutable");
   return response;
  });
 };
}
export function createFontDelete(options:FontOptions={}){return withVerifiedUser<Context>(async(request,user,context)=>fontAction("DELETE",options,(await context.params).hash)(request,user),options.verify);}
export const GET = createFontGet();
export const DELETE = createFontDelete();
