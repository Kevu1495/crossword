import assert from "node:assert/strict";
import {chromium} from "@playwright/test";
const origin="https://crossword.kevinp.dev";
const status=await fetch(origin+"/api/analytics/status",{cache:"no-store",signal:AbortSignal.timeout(15000)});
assert.equal(status.status,200);
const data=await status.json();
console.log("Live analytics status:",data);
assert.equal(data.enabled,true);
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH,args:["--no-sandbox"]});
try{
 for(const mobile of [false,true]){
 const ctx=await browser.newContext(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true,userAgent:"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36"}:{viewport:{width:1280,height:800}});
 const p=await ctx.newPage();const posts=[],errors=[],requests=[];
 p.on("pageerror",e=>errors.push(e.message));
 p.on("response",r=>{if(r.url().includes("/api/analytics/status"))requests.push(r.status());});
 await p.route("**/api/analytics",r=>{posts.push(r.request().method());return r.abort();});
 await p.goto(origin,{waitUntil:"domcontentloaded"});
 const banner=p.getByRole("heading",{name:"Optional puzzle analytics",exact:true});
 try{await banner.waitFor({state:"visible",timeout:15000});}catch(e){console.log("Diagnostic",JSON.stringify({mobile,requests,errors,privacy:await p.evaluate(()=>({dnt:navigator.doNotTrack,gpc:navigator.globalPrivacyControl,choice:localStorage.getItem("crossword:analytics:consent:v2"),settings:document.body.innerText.includes("Privacy settings")}))}));throw e;}
 assert.equal(await p.getByRole("button",{name:"Accept analytics",exact:true}).isVisible(),true);
 assert.equal(await p.getByRole("button",{name:"Reject optional",exact:true}).isVisible(),true);
 assert.equal(posts.length,0);
 console.log(mobile?"Mobile":"Desktop","fresh visit: both consent buttons visible, no analytics POST.");
 await p.getByRole("button",{name:"Reject optional",exact:true}).click();
 await p.reload();
 await p.getByRole("button",{name:"Privacy settings",exact:true}).waitFor();
 assert.equal(await p.getByRole("button",{name:"Accept analytics",exact:true}).count(),0);
 assert.equal(posts.length,0);
 await ctx.close();
 }
 for(const signal of ["DNT","GPC"]){
 const ctx=await browser.newContext({viewport:{width:360,height:740},isMobile:true,hasTouch:true,extraHTTPHeaders:signal==="DNT"?{"DNT":"1"}:{"Sec-GPC":"1"}});
 await ctx.addInitScript(flag=>{if(flag==="DNT")Object.defineProperty(navigator,"doNotTrack",{get:()=>"1"});else Object.defineProperty(navigator,"globalPrivacyControl",{get:()=>true});},signal);
 const p=await ctx.newPage();const posts=[];
 await p.route("**/api/analytics",r=>{posts.push(r.request().method());return r.abort();});
 await p.goto(origin,{waitUntil:"domcontentloaded"});
 await p.getByRole("heading",{name:"Optional puzzle analytics",exact:true}).waitFor({state:"visible",timeout:15000});
 const accept=p.getByRole("button",{name:"Accept analytics",exact:true});
 assert.equal(await accept.isVisible(),true);
 assert.equal(await accept.isDisabled(),true);
 assert.equal(await p.getByRole("button",{name:"Reject optional",exact:true}).isEnabled(),true);
 assert.equal(await p.getByText("Your browser sends a Do Not Track or Global Privacy Control signal.",{exact:false}).isVisible(),true);
 await p.getByRole("button",{name:"Continue playing",exact:true}).click();
 assert.equal(await p.getByRole("heading",{name:"Optional puzzle analytics",exact:true}).count(),0);
 assert.equal(posts.length,0);
 assert.equal(await p.evaluate(()=>localStorage.getItem("crossword:analytics:token:v2")),null);
 console.log(signal+": explanation and disabled Accept visible; dismissal sends no analytics.");
 await ctx.close();
 }
}finally{await browser.close();}
