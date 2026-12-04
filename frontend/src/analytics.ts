import type { Puzzle } from "./puzzle";

type Event = "page_view" | "puzzle_start" | "puzzle_request" | "puzzle_complete" | "unique_complete" | "reveal" | "restart" | "repeat_served" | "resume" | "switch_unfinished" | "reveal_letter" | "reveal_word" | "word_check" | "load_failed" | "solve_active_under_5m" | "solve_active_5_15m" | "solve_active_over_15m";
type Mode = Pick<Puzzle, "size" | "difficulty">;
const preferenceKey = "crossword:analytics:consent:v2";
const tokenKey = "crossword:analytics:token:v2";
const expiresKey = "crossword:analytics:expires:v2";
const historyKey = "crossword:analytics:saved-progress:v1";
const ledgerKey = "crossword:completed:v1";
const idPattern = /^[a-f0-9]{20}$/;
let syncInFlight: Promise<void> | undefined;
let pageReported = false;
export const featureEnabled = import.meta.env.VITE_USE_API === "true" && import.meta.env.VITE_ANALYTICS_ENABLED === "true";
let serverAvailable = false;
let serverPrivacyBlocked = false;
let availabilityCheck: Promise<boolean> | undefined;
export function initializeAnalytics(): Promise<boolean> {
  if(!featureEnabled)return Promise.resolve(false);
  if(!availabilityCheck)availabilityCheck=fetch("/api/analytics/status",{credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"}).then(async r=>{
    if(r.ok){const data:unknown=await r.json();serverAvailable=!!data&&typeof data==="object"&&"enabled" in data&&data.enabled===true;serverPrivacyBlocked=!!data&&typeof data==="object"&&"privacyBlocked" in data&&data.privacyBlocked===true;}
    if(serverAvailable){reportPage();void syncSavedProgress();}return serverAvailable;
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
export function historyAllowed(): boolean {
  try{return preference()==="accepted" && localStorage.getItem(historyKey)===localStorage.getItem(tokenKey) && !!localStorage.getItem(tokenKey);}catch{return false;}
}
function ledger(): string[] {
  try{const v:unknown=JSON.parse(localStorage.getItem(ledgerKey)||"[]");return Array.isArray(v)?v.filter((id):id is string=>typeof id==="string"&&idPattern.test(id)):[];}catch{return [];}
}
function saveLedger(ids: string[]): void {
  try{localStorage.setItem(ledgerKey,JSON.stringify([...new Set([...ledger(),...ids])]));}catch{/* local storage unavailable */}
}
export function syncSavedProgress(): Promise<void> {
  if(!analyticsEnabled()||!historyAllowed())return Promise.resolve();
  if(syncInFlight)return syncInFlight;
  syncInFlight=(async()=>{
    const token=localStorage.getItem(tokenKey);
    if(!token)return;
    const stillAllowed=()=>analyticsEnabled()&&historyAllowed()&&localStorage.getItem(tokenKey)===token;
    const completed=new Set(ledger());
    const saved=new Map<string,Record<string,string>>();
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);
      if(!k?.startsWith("crossword:v1:"))continue;
      const id=k.slice("crossword:v1:".length);
      if(!idPattern.test(id)||completed.has(id))continue;
      try{const v=JSON.parse(localStorage.getItem(k)||"null");if(v&&v.letters&&typeof v.letters==="object"&&!Array.isArray(v.letters))saved.set(id,v.letters);}catch{/* corrupt local save */}
    }
    if(saved.size){
      let after="";
      do{
        if(!stillAllowed())return;
        const response=await fetch("/api/puzzles/catalog?after="+encodeURIComponent(after),{credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"});
        if(!response.ok)break;
        const data=await response.json() as {puzzles:Array<Pick<Puzzle,"id"|"size"|"solution">>,next:string|null};
        if(!Array.isArray(data.puzzles))break;
        for(const p of data.puzzles){
          const letters=saved.get(p.id);
          if(!letters)continue;
          if([7,11,15].includes(p.size)&&Array.isArray(p.solution)&&p.solution.length===p.size&&p.solution.every(row=>typeof row==="string"&&row.length===p.size&&/^[A-Z#]+$/.test(row))&&p.solution.some(row=>/[A-Z]/.test(row))&&p.solution.every((row,r)=>Array.from(row).every((ch,c)=>ch==="#"||letters[r+","+c]===ch)))completed.add(p.id);
          saved.delete(p.id);
        }
        if(!data.next||!idPattern.test(data.next)||data.next<=after)break;
        after=data.next;
      }while(saved.size>0);
    }
    if(!stillAllowed())return;
    saveLedger([...completed]);
    const ids=[...completed];
    for(let i=0;i<ids.length;i+=15){
      if(!stillAllowed())return;
      const response=await post({action:"sync_saved_progress",token,puzzle_ids:ids.slice(i,i+15)});
      if(!response.ok)return;
    }
  })().catch(()=>{}).finally(()=>{syncInFlight=undefined;});
  return syncInFlight;
}
async function enableHistory(token:string):Promise<boolean>{
  const res=await post({action:"enable_saved_progress",token});
  if(!res.ok)return false;
  localStorage.setItem(historyKey,token);
  void syncSavedProgress();
  return true;
}
export async function acceptPreference(): Promise<boolean> {
  if(!featureEnabled||!serverAvailable||privacySignal())return false;
  try {
    const current=localStorage.getItem(tokenKey);
    if(preference()==="accepted" && current)return historyAllowed()||await enableHistory(current);
    if(current && !await withdrawPreference())return false;
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
    // Store token first so an interrupted registration can still be deleted.
    localStorage.setItem(tokenKey,token);
    localStorage.setItem(preferenceKey,"pending-delete");
    const res=await post({action:"register",token});
    if(!res.ok)return false;
    localStorage.setItem(expiresKey,String(Date.now()+89*86400000));
    localStorage.setItem(preferenceKey,"accepted");
    pageReported=false;reportPage();return await enableHistory(token);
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
    localStorage.removeItem(tokenKey);localStorage.removeItem(expiresKey);localStorage.removeItem(historyKey);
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
export function recordCompletion(puzzle: Puzzle):void {saveLedger([puzzle.id]);report("puzzle_complete",puzzle,puzzle.id);}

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
