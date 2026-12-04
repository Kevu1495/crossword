// Separate read-only analytics Worker. No public game UI changes.
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const decode = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")), c=>c.charCodeAt(0));
const jsonPart = s => JSON.parse(new TextDecoder().decode(decode(s)));
async function authorized(request, env) {
  if (new URL(request.url).hostname !== "analytics.kevinp.dev") return false;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || token.length > 16000) return false;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const [h,p,s]=parts, head=jsonPart(h), claims=jsonPart(p);
    const now=Date.now()/1000;
    if(head.alg!=="RS256" || typeof head.kid!=="string" ||
       claims.iss!==env.ACCESS_ISSUER || !Array.isArray(claims.aud) ||
       !claims.aud.includes(env.ACCESS_AUD) || typeof claims.exp!=="number" || claims.exp<=now ||
       (claims.nbf!==undefined && claims.nbf>now) || claims.email?.toLowerCase()!==env.OWNER_EMAIL.toLowerCase()) return false;
    const res=await fetch(env.ACCESS_ISSUER+"/cdn-cgi/access/certs");
    if(!res.ok) return false;
    const jwks=await res.json(), jwk=jwks.keys?.find(k=>k.kid===head.kid && k.kty==="RSA");
    if(!jwk) return false;
    const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
    return crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(s),new TextEncoder().encode(h+"."+p));
  } catch { return false; }
}
const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
function table(rows, columns) {
  if(!rows.length)return "<p class='empty'>No data recorded for this period.</p>";
  return "<div class='scroll'><table><thead><tr>"+columns.map(c=>"<th>"+esc(c[1])+"</th>").join("")+"</tr></thead><tbody>"+rows.map(r=>"<tr>"+columns.map(c=>"<td>"+esc(r[c[0]])+"</td>").join("")+"</tr>").join("")+"</tbody></table></div>";
}
function pairs(o){return Object.entries(o||{}).map(([label,count])=>({label,count}));}
const metricNames={page_view:"Page views",puzzle_start:"Starts",puzzle_request:"Requests",puzzle_complete:"Completed",unique_complete:"Browser-first completions",resume:"Resumes",restart:"Restarts",repeat_served:"Repeat puzzles",switch_unfinished:"Unfinished switches",reveal_letter:"Letter reveals",reveal_word:"Word reveals",word_check:"Word checks",load_failed:"Load failures",solve_active_under_5m:"Active time under 5 min",solve_active_5_15m:"Active time 5–15 min",solve_active_over_15m:"Active time over 15 min"};
export default {async fetch(request,env){
  if(!await authorized(request,env))return new Response("Forbidden",{status:403,headers});
  if(request.method!=="GET")return new Response("Method not allowed",{status:405,headers});
  const u=new URL(request.url);
  if(u.pathname!=="/")return new Response("Not found",{status:404,headers});
  const days=[7,30,90].includes(Number(u.searchParams.get("days")))?Number(u.searchParams.get("days")):30;
  try {
    const [state,daily,stock,usage]=await Promise.all([
      env.DB.prepare("SELECT enabled FROM analytics_settings WHERE id=1").first(),
      env.DB.prepare("SELECT bucket_utc,basis,event,size,difficulty,count FROM analytics_daily_report WHERE period_day>=date('now',?1) ORDER BY period_day DESC,event,size,difficulty").bind("-"+(days-1)+" days").all(),
      env.DB.prepare("SELECT size,difficulty,count(*) AS published FROM puzzles WHERE published=1 GROUP BY size,difficulty").all(),
      env.DB.prepare("SELECT size,difficulty,SUM(CASE WHEN event='unique_complete' THEN count ELSE 0 END) AS completions,SUM(CASE WHEN event='repeat_served' THEN count ELSE 0 END) AS repeats FROM analytics_daily_report WHERE period_day>=date('now','-6 days') GROUP BY size,difficulty").all()
    ]);
    const totals={};for(const r of daily.results)totals[r.event]=(totals[r.event]||0)+r.count;
    const inventory=[];for(const size of [7,11,15])for(const difficulty of ["easy","medium","hard"]){
      const s=stock.results.find(r=>r.size===size&&r.difficulty===difficulty), d=usage.results.find(r=>r.size===size&&r.difficulty===difficulty);
      const published=s?.published||0,repeats=d?.repeats||0;
      inventory.push({size:size+" × "+size,difficulty,published,completed:d?.completions||0,repeats,recommendation:published<10||repeats>=3?"Review replenishment":"Monitor"});
    }
    // Country on profile is last observed country; event country is at reporting time.
    const country=u.searchParams.get("country")||"", device=u.searchParams.get("device")||"", os=u.searchParams.get("os")||"", browser=u.searchParams.get("browser")||"";
    const chosen=(u.searchParams.get("device_id")||"").toLowerCase();
    const selected=/^[0-9a-f]{12}$/.test(chosen)?chosen:"";
    const filters=[country,device,os,browser].map(s=>s.slice(0,32));
    const where="b.expiry_utc>datetime('now') AND (?1='' OR b.country=?1) AND (?2='' OR b.device=?2) AND (?3='' OR b.os=?3) AND (?4='' OR b.browser=?4) AND (?5='' OR substr(b.browser_key,1,12)=?5)";
    const binds=[...filters,selected];
    const [profiles,progress,events,countries,categories,geography]=await Promise.all([
      env.DB.prepare("SELECT substr(b.browser_key,1,12) AS label,b.country,b.device,b.os,b.browser,b.consent_utc,b.activity_utc,(SELECT count(*) FROM analytics_browser_completed c JOIN puzzles p ON p.id=c.puzzle_id AND p.published=1 WHERE c.browser_key=b.browser_key) AS completed,(SELECT count(*) FROM analytics_browser_completed c JOIN puzzles p ON p.id=c.puzzle_id AND p.published=1 WHERE c.browser_key=b.browser_key AND c.source='saved_progress') AS imported FROM analytics_profile_dates b WHERE "+where+" ORDER BY b.activity_utc DESC,b.browser_key LIMIT 200").bind(...binds).all(),
      env.DB.prepare("SELECT substr(b.browser_key,1,12) AS label,p.size,p.difficulty,count(*) AS completed FROM analytics_profile_dates b JOIN analytics_browser_completed c ON c.browser_key=b.browser_key JOIN puzzles p ON p.id=c.puzzle_id AND p.published=1 WHERE "+where+" GROUP BY b.browser_key,p.size,p.difficulty").bind(...binds).all(),
      env.DB.prepare("SELECT substr(b.browser_key,1,12) AS label,d.event,d.size,d.difficulty,sum(d.count) AS count FROM analytics_profile_dates b JOIN analytics_browser_daily_report d ON d.browser_key=b.browser_key WHERE "+where+" AND d.period_day>=date('now',?6) GROUP BY b.browser_key,d.event,d.size,d.difficulty").bind(...binds,"-"+(days-1)+" days").all(),
      env.DB.prepare("SELECT DISTINCT country FROM analytics_profile_dates WHERE expiry_utc>datetime('now') ORDER BY country").all(),
      env.DB.prepare("SELECT DISTINCT device,os,browser FROM analytics_profile_dates WHERE expiry_utc>datetime('now')").all(),
      env.DB.prepare("SELECT d.country,d.event,SUM(d.count) AS count FROM analytics_browser_daily d JOIN analytics_browsers b ON b.browser_key=d.browser_key WHERE b.expiry_utc>datetime('now') AND d.period_day>=date('now',?1) AND (?2='' OR d.country=?2) AND (?3='' OR b.device=?3) AND (?4='' OR b.os=?4) AND (?5='' OR b.browser=?5) AND (?6='' OR substr(b.browser_key,1,12)=?6) GROUP BY d.country,d.event ORDER BY d.country,d.event").bind("-"+(days-1)+" days",...binds).all()
    ]);
    const distinct=(key)=>[...new Set(categories.results.map(r=>r[key]))].sort();
    const select=(name,label,values,value)=>"<label>"+esc(label)+" <select name='"+esc(name)+"'><option value=''>All</option>"+values.map(v=>"<option value='"+esc(v)+"'"+(v===value?" selected":"")+">"+esc(v)+"</option>").join("")+"</select></label>";
    const stockTotal=stock.results.reduce((sum,r)=>sum+r.published,0);
    const browserRows=profiles.results.map(b=>({...b,remaining:Math.max(0,stockTotal-b.completed),completed:b.completed,available:stockTotal}));
    const details=browserRows.flatMap(b=>[7,11,15].flatMap(size=>["easy","medium","hard"].map(difficulty=>{
      const available=stock.results.find(r=>r.size===size&&r.difficulty===difficulty)?.published||0;
      const done=progress.results.find(r=>r.label===b.label&&r.size===size&&r.difficulty===difficulty)?.completed||0;
      const repeats=events.results.find(r=>r.label===b.label&&r.size===size&&r.difficulty===difficulty&&r.event==="repeat_served")?.count||0;
      return {label:b.label,size:size+" × "+size,difficulty,available,done,remaining:Math.max(0,available-done),repeats};
    })));
    const completedRows=selected ? (await env.DB.prepare("SELECT p.id AS puzzle_id,p.size,p.difficulty,CASE WHEN c.source='saved_progress' THEN 'Saved progress (date unknown)' ELSE 'Live completion' END AS origin FROM analytics_profile_dates b JOIN analytics_browser_completed c ON c.browser_key=b.browser_key JOIN puzzles p ON p.id=c.puzzle_id WHERE "+where+" AND p.published=1 ORDER BY p.size,p.difficulty,p.id LIMIT 500").bind(...binds).all()).results : [];
    const exactSection=selected?"<h3>Recorded completed puzzles</h3>"+table(completedRows,[["puzzle_id","Puzzle ID"],["size","Grid size"],["difficulty","Difficulty"],["origin","Source"]]):"<p class='muted'>Enter a browser label above to view its exact completed puzzle IDs.</p>";
    const profileSection="<section><h2>Consented browser inventory</h2><p class='muted'>Only browsers that accepted optional analytics. Browser IDs are not people or physical devices. Country is last observed country; geography below uses country at event time. Inventory is all currently published puzzles, including locally verified saved completions explicitly shared under updated consent. Imported completions count toward inventory but not daily completion events or historical solving times. Up to 200 active profiles.</p><form method='GET' style='display:flex;flex-wrap:wrap;gap:12px'><input type='hidden' name='days' value='"+days+"'>"+select("country","Country",countries.results.map(r=>r.country),country)+select("device","Device",distinct("device"),device)+select("os","OS",distinct("os"),os)+select("browser","Browser",distinct("browser"),browser)+"<label>Browser label <input name='device_id' maxlength='12' value='"+esc(selected)+"'></label><button type='submit'>Apply</button><a href='?days="+days+"'>Reset</a></form>"+table(browserRows,[["label","Browser"],["country","Country"],["device","Device"],["os","OS"],["browser","Browser family"],["consent_utc","Consented (UTC)"],["activity_utc","Last active (UTC)"],["available","Published"],["completed","Completed"],["imported","Imported saved"],["remaining","Not recorded complete"]])+"<h3>Per-browser inventory by mode</h3>"+table(details,[["label","Browser"],["size","Grid"],["difficulty","Difficulty"],["available","Available"],["done","Completed"],["remaining","Not recorded complete"],["repeats","Repeat requests in period"]])+exactSection+"<h3>Consented country events in period</h3>"+table(geography.results.map(r=>({...r,event:metricNames[r.event]||r.event})),[["country","Country"],["event","Event"],["count","Count"]])+"</section>";
    const archive=env.TRAFFIC_ARCHIVE||{}, columns=[["label","Category"],["count","Estimated requests"]];
    const trafficSections=[["Country",archive.requests_by_country],["Device category",archive.requests_by_device_category],["Browser",archive.requests_by_browser],["Operating system",archive.requests_by_os],["Daily traffic (UTC)",archive.daily_requests_utc]].map(([name,data])=>"<h3>"+esc(name)+"</h3>"+table(pairs(data),columns)).join("");
    const html="<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>Private crossword analytics</title><style>body{margin:0;background:#f7f7f4;color:#203030;font:15px system-ui,sans-serif}main{max-width:1060px;margin:auto;padding:32px 18px}h1{font-size:30px;letter-spacing:-1px}h2{font-size:21px;margin-top:30px}h3{font-size:16px}.muted,.empty{color:#617171}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px}.tile,section{background:white;border:1px solid #dce4df;border-radius:12px;padding:16px}.tile strong{display:block;font-size:28px;margin-top:8px}section{margin:18px 0}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:10px 8px;text-align:left;border-bottom:1px solid #e4e9e5}th{color:#52635a}a{color:#245d49}nav a{margin-right:14px}.status{font-weight:600}p{line-height:1.55}small{color:#617171}</style><main><h1>Crossword analytics</h1><p class='muted'>Private administrator report · Gameplay dates in UTC</p><p class='status'>Collection: "+(state?.enabled===1?"Enabled":"Disabled")+"</p><nav>Period: <a href='?days=7'>7 days</a><a href='?days=30'>30 days</a><a href='?days=90'>90 days</a></nav><h2>Gameplay · "+days+" days</h2><div class='grid'>"+["page_view","puzzle_start","puzzle_complete","unique_complete","repeat_served","resume"].map(k=>"<div class='tile'>"+esc(metricNames[k])+"<strong>"+esc(totals[k]||0)+"</strong></div>").join("")+"</div><section><h2>Inventory & demand</h2><p class='muted'>Published stock and recent seven-day aggregate demand (UTC; legacy day ranges are included whole). Completion events are not unique people or individual remaining inventory.</p>"+table(inventory,[["size","Grid"],["difficulty","Difficulty"],["published","Published"],["completed","First completions"],["repeats","Repeats"],["recommendation","Recommendation"]])+"</section>"+profileSection+"<section><h2>All gameplay checkpoints</h2>"+table(Object.entries(metricNames).map(([event,label])=>({label,count:totals[event]||0})),[["label","Metric"],["count","Events"]])+"<h3>Daily gameplay (UTC)</h3><p class='muted'>Legacy ranges are shown in UTC without inventing event times. A range crossing a period boundary is counted as a whole.</p>"+table(daily.results.map(r=>({...r,event:metricNames[r.event]||r.event})),[["bucket_utc","UTC day / range"],["basis","Bucket type"],["event","Event"],["size","Size"],["difficulty","Difficulty"],["count","Count"]])+"</section><section><h2>Historical HTTP traffic · Nov 11 – Dec 4, 2026</h2><p class='muted'>Archived Cloudflare sampled estimates; not live, not individual visitors. Independent dimensions may differ. Daily traffic buckets are UTC. <a href='https://dash.cloudflare.com/'>Live Cloudflare analytics</a>.</p>"+trafficSections+"</section><p class='muted'>Consented browser-level progress only. No raw IP records, city-level tracking, raw user agents or fingerprinting.</p><a href='/cdn-cgi/access/logout'>Sign out</a></main></html>";
    return new Response(html,{headers});
  }catch{return new Response("Analytics temporarily unavailable",{status:503,headers});}
}};
