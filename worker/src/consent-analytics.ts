import { utcDay, validEvent } from "./analytics";

const reply = (status: number) => new Response(null,{status,headers:{"Cache-Control":"no-store"}});
const tokenPattern = /^[0-9a-f]{64}$/;
export function deviceMetadata(ua: string) {
  const device = /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? "tablet" : /Mobile|iPhone|Android/i.test(ua) ? "mobile" : /Windows|Macintosh|Linux|CrOS/i.test(ua) ? "desktop" : "unknown";
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) ? "iOS" : /Windows/i.test(ua) ? "Windows" : /Macintosh/i.test(ua) ? "macOS" : /CrOS/i.test(ua) ? "ChromeOS" : /Linux/i.test(ua) ? "Linux" : "Unknown";
  const browser = /Edg\//i.test(ua) ? "Edge" : /Firefox|FxiOS/i.test(ua) ? "Firefox" : /Chrome|CriOS/i.test(ua) ? "Chrome" : /Safari/i.test(ua) ? "Safari" : "Other";
  return {device,os,browser};
}
export async function browserKey(token: string) {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
async function readBody(request: Request): Promise<Record<string,unknown>|null> {
  const reader=request.body?.getReader();
  if(!reader)return null;
  let n=0,body="";
  const decoder=new TextDecoder();
  while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>512){await reader.cancel();return null;}body+=decoder.decode(value,{stream:true});}
  const obj:unknown=JSON.parse(body+decoder.decode());
  return obj && typeof obj==="object" && !Array.isArray(obj) ? obj as Record<string,unknown> : null;
}
export async function consentAnalytics(request: Request,db: D1Database): Promise<Response> {
  if(request.method!=="POST")return reply(405);
  const url=new URL(request.url);
  if(url.hostname!=="crossword.kevinp.dev" || request.headers.get("Origin")!==url.origin || request.headers.get("Sec-Fetch-Site")==="cross-site")return reply(403);
  if(!request.headers.get("Content-Type")?.startsWith("application/json"))return reply(415);
  try {
    const v=await readBody(request);
    if(!v||typeof v.token!=="string"||!tokenPattern.test(v.token))return reply(400);
    const key=await browserKey(v.token);
    if(v.action==="withdraw" && Object.keys(v).sort().join(",")==="action,token"){
      // Withdrawal works even if collection is switched off.
      await db.batch([
        db.prepare("DELETE FROM analytics_browser_daily WHERE browser_key=?1").bind(key),
        db.prepare("DELETE FROM analytics_browser_daily_utc WHERE browser_key=?1").bind(key),
        db.prepare("DELETE FROM analytics_browser_completed WHERE browser_key=?1").bind(key),
        db.prepare("DELETE FROM analytics_browsers WHERE browser_key=?1").bind(key)
      ]);
      return reply(204);
    }
    if(request.headers.get("Sec-GPC")==="1" || request.headers.get("DNT")==="1")return reply(403);
    const setting=await db.prepare("SELECT enabled FROM analytics_settings WHERE id=1").first<{enabled:number}>();
    if(setting?.enabled!==1)return reply(503);
    const today=utcDay(new Date());
    const cf=(request as Request & {cf?:{country?:string}}).cf;
    const country=/^[A-Z]{2}$/.test(cf?.country??"") ? cf!.country! : "ZZ";
    const {device,os,browser}=deviceMetadata(request.headers.get("User-Agent")??"");
    if(v.action==="register" && Object.keys(v).sort().join(",")==="action,token"){
      const expiry=utcDay(new Date(Date.now()+90*86400000));
      await db.prepare("INSERT OR IGNORE INTO analytics_browsers(browser_key,consent_day,expires_day,last_day,country,device,os,browser,consent_day_utc,last_day_utc,expires_at_utc) VALUES (?1,?2,?3,?2,?4,?5,?6,?7,?2,?2,?3 || ' 00:00:00')").bind(key,today,expiry,country,device,os,browser).run();
      return reply(204);
    }
    if(v.action==="enable_saved_progress" && Object.keys(v).sort().join(",")==="action,token"){
      const result=await db.prepare("UPDATE analytics_browsers SET saved_progress_allowed=1 WHERE browser_key=?1 AND COALESCE(expires_at_utc,datetime(expires_day,'-330 minutes'))>datetime('now')").bind(key).run();
      return reply(result.meta.changes?204:410);
    }
    if(v.action==="sync_saved_progress" && Object.keys(v).sort().join(",")==="action,puzzle_ids,token"){
      if(!Array.isArray(v.puzzle_ids)||v.puzzle_ids.length<1||v.puzzle_ids.length>15||v.puzzle_ids.some(id=>typeof id!=="string"||!/^[a-f0-9]{20}$/.test(id)))return reply(400);
      const permission=await db.prepare("SELECT saved_progress_allowed FROM analytics_browsers WHERE browser_key=?1 AND COALESCE(expires_at_utc,datetime(expires_day,'-330 minutes'))>datetime('now')").bind(key).first<{saved_progress_allowed:number}>();
      if(!permission)return reply(410);
      if(permission.saved_progress_allowed!==1)return reply(403);
      await db.prepare("INSERT OR IGNORE INTO analytics_browser_completed(browser_key,puzzle_id,source) SELECT ?1,p.id,'saved_progress' FROM puzzles p WHERE p.published=1 AND p.id IN (SELECT value FROM json_each(?2)) AND EXISTS(SELECT 1 FROM analytics_browsers b WHERE b.browser_key=?1 AND b.saved_progress_allowed=1 AND COALESCE(b.expires_at_utc,datetime(b.expires_day,'-330 minutes'))>datetime('now'))").bind(key,JSON.stringify([...new Set(v.puzzle_ids)])).run();
      return reply(204);
    }
    if(v.action!=="event" || Object.keys(v).sort().join(",")!=="action,difficulty,event,puzzle_id,size,token")return reply(400);
    const event={event:v.event,size:v.size,difficulty:v.difficulty};
    if(!validEvent(event)||event.event==="unique_complete")return reply(400);
    const completed=event.event==="puzzle_complete";
    if(completed){
      if(typeof v.puzzle_id!=="string"||!/^[a-f0-9]{20}$/.test(v.puzzle_id))return reply(400);
      const puzzle=await db.prepare("SELECT id FROM puzzles WHERE id=?1 AND published=1 AND size=?2 AND difficulty=?3").bind(v.puzzle_id,event.size,event.difficulty).first();
      if(!puzzle)return reply(400);
    }else if(v.puzzle_id!==null)return reply(400);
    const registered=await db.prepare("SELECT browser_key FROM analytics_browsers WHERE browser_key=?1 AND COALESCE(expires_at_utc,datetime(expires_day,'-330 minutes'))>datetime('now')").bind(key).first();
    if(!registered)return reply(410);
    // INSERT ... SELECT checks registration again at write time; no re-creation after withdrawal.
    const active="EXISTS(SELECT 1 FROM analytics_browsers WHERE browser_key=?1 AND COALESCE(expires_at_utc,datetime(expires_day,'-330 minutes'))>datetime('now'))";
    const writes=[
      db.prepare("UPDATE analytics_browsers SET last_day_utc=?2,country=?3,device=?4,os=?5,browser=?6 WHERE browser_key=?1 AND COALESCE(expires_at_utc,datetime(expires_day,'-330 minutes'))>datetime('now')").bind(key,today,country,device,os,browser),
      db.prepare("INSERT INTO analytics_browser_daily_utc(browser_key,day_utc,country,event,size,difficulty,count) SELECT ?1,?2,?3,?4,?5,?6,1 WHERE "+active+" ON CONFLICT(browser_key,day_utc,country,event,size,difficulty) DO UPDATE SET count=count+1").bind(key,today,country,event.event,event.size,event.difficulty),
      db.prepare("INSERT INTO analytics_daily_utc(day_utc,event,size,difficulty,count) SELECT ?2,?3,?4,?5,1 WHERE "+active+" ON CONFLICT(day_utc,event,size,difficulty) DO UPDATE SET count=count+1").bind(key,today,event.event,event.size,event.difficulty)
    ];
    if(completed){
      writes.push(db.prepare("INSERT INTO analytics_daily_utc(day_utc,event,size,difficulty,count) SELECT ?2,'unique_complete',?4,?5,1 WHERE "+active+" AND NOT EXISTS(SELECT 1 FROM analytics_browser_completed WHERE browser_key=?1 AND puzzle_id=?3) ON CONFLICT(day_utc,event,size,difficulty) DO UPDATE SET count=count+1").bind(key,today,v.puzzle_id,event.size,event.difficulty));
      writes.push(db.prepare("INSERT OR IGNORE INTO analytics_browser_completed(browser_key,puzzle_id) SELECT ?1,?3 WHERE "+active).bind(key,today,v.puzzle_id));
    }
    await db.batch(writes);
    return reply(204);
  } catch {return reply(503);}
}
