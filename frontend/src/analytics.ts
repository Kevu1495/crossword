import type { Puzzle } from "./puzzle";

type Event = "page_view" | "puzzle_start" | "puzzle_request" | "puzzle_complete" | "unique_complete" | "reveal" | "restart" | "repeat_served" | "resume" | "switch_unfinished" | "reveal_letter" | "reveal_word" | "word_check" | "load_failed" | "solve_active_under_5m" | "solve_active_5_15m" | "solve_active_over_15m";
type Mode = Pick<Puzzle, "size" | "difficulty">;
const preferenceKey = "crossword:analytics:consent:v2";
const tokenKey = "crossword:analytics:token:v2";
const expiresKey = "crossword:analytics:expires:v2";
let pageReported = false;
export const featureEnabled = import.meta.env.VITE_USE_API === "true" && import.meta.env.VITE_ANALYTICS_ENABLED === "true";
let serverAvailable = false;
let serverPrivacyBlocked = false;
let availabilityCheck: Promise<boolean> | undefined;
export function initializeAnalytics(): Promise<boolean> {
  if(!featureEnabled)return Promise.resolve(false);
  if(!availabilityCheck)availabilityCheck=fetch("/api/analytics/status",{credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"}).then(async r=>{
    if(r.ok){const data:unknown=await r.json();serverAvailable=!!data&&typeof data==="object"&&"enabled" in data&&data.enabled===true;serverPrivacyBlocked=!!data&&typeof data==="object"&&"privacyBlocked" in data&&data.privacyBlocked===true;}
    if(serverAvailable)reportPage();return serverAvailable;
  }).catch(()=>false);
  return availabilityCheck;
}
export type Preference = "ask"|"accepted"|"rejected"|"pending-delete";
export function privacySignal(): boolean {
  const n=navigator as Navigator & {globalPrivacyControl?:boolean};
  return serverPrivacyBlocked || n.globalPrivacyControl===true || n.doNotTrack==="1" || n.doNotTrack==="yes";
}
export function preference(): Preference {
  try {
    const value=localStorage.getItem(preferenceKey);
    if(value==="pending-delete"||value==="rejected")return value;
    if(value==="accepted" && localStorage.getItem(tokenKey))return Number(localStorage.getItem(expiresKey))>Date.now()?"accepted":"ask";
    return "ask";
  } catch {return "rejected";}
}
function post(payload: object) {
  return fetch("/api/analytics",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),credentials:"omit",referrerPolicy:"no-referrer",keepalive:true});
}
export function analyticsEnabled(): boolean {
  return featureEnabled && serverAvailable && !privacySignal() && preference()==="accepted";
}
export async function acceptPreference(): Promise<boolean> {
  if(!featureEnabled||!serverAvailable||privacySignal())return false;
  try {
    if(localStorage.getItem(tokenKey) && !await withdrawPreference())return false;
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
    // Store token first so an interrupted registration can still be deleted.
    localStorage.setItem(tokenKey,token);
    localStorage.setItem(preferenceKey,"pending-delete");
    const res=await post({action:"register",token});
    if(!res.ok)return false;
    localStorage.setItem(expiresKey,String(Date.now()+89*86400000));
    localStorage.setItem(preferenceKey,"accepted");
    pageReported=false;reportPage();return true;
  }catch{return false;}
}
export async function withdrawPreference(): Promise<boolean>{
  try {
    const token=localStorage.getItem(tokenKey);
    localStorage.setItem(preferenceKey,token?"pending-delete":"rejected");
    if(token){
      const res=await post({action:"withdraw",token});
      if(!res.ok)return false;
    }
    localStorage.removeItem(tokenKey);localStorage.removeItem(expiresKey);
    localStorage.setItem(preferenceKey,"rejected");return true;
  }catch{return false;}
}
export function report(event: Event, mode?: Mode, puzzleId?:string):void {
  if(!analyticsEnabled())return;
  try {
    const token=localStorage.getItem(tokenKey);
    if(!token)return;
    void post({action:"event",token,event,size:mode?.size??0,difficulty:mode?.difficulty??"none",puzzle_id:event==="puzzle_complete"?puzzleId:null}).catch(()=>{});
  }catch{/* optional telemetry never affects play */}
}
export function reportPage():void {
  if(pageReported||!analyticsEnabled())return;
  pageReported=true;report("page_view");
}
export function recordCompletion(puzzle: Puzzle):void {report("puzzle_complete",puzzle,puzzle.id);}

/** Lower-bound active time, in coarse bands; never send exact duration or interaction timestamps. */
export class ActiveTime {
  private last: number | undefined;
  private total = 0;
  touch(now = performance.now()): void {
    if (this.last !== undefined) this.total += Math.max(0, Math.min(30_000, now - this.last));
    this.last = now;
  }
  pause(): void { this.last = undefined; }
  reset(): void { this.total = 0; this.last = undefined; }
  band(): Event {
    return this.total < 300_000 ? "solve_active_under_5m" :
      this.total < 900_000 ? "solve_active_5_15m" : "solve_active_over_15m";
  }
}
