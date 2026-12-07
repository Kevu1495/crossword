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

const fmt=n=>Number(n||0).toLocaleString("en-US");
const pct=(n,d)=>d>0?(100*n/d).toFixed(1)+"%":"—";
function tile(label,value,note=""){return "<div class='tile'><span>"+esc(label)+"</span><strong>"+esc(value)+"</strong><small>"+esc(note)+"</small></div>";}
function bars(rows){
  const peak=Math.max(1,...rows.map(r=>Number(r.count)||0));
  return "<div class='bars'>"+rows.map(r=>"<div class='bar-row'><span>"+esc(r.label)+"</span><div class='track'><div class='bar' style='width:"+Math.max(0,Math.min(100,100*(Number(r.count)||0)/peak))+"%'></div></div><strong>"+esc(fmt(r.count))+"</strong></div>").join("")+"</div>";
}
function section(id,title,body,note=""){return "<section id='"+esc(id)+"'><h2>"+esc(title)+"</h2>"+(note?"<p class='muted'>"+esc(note)+"</p>":"")+body+"</section>";}
function dailyChart(rows,days){
  const utc=new Map();
  for(const r of rows){if(r.basis!=="UTC day")continue;const v=utc.get(r.bucket_utc)||{};v[r.event]=(v[r.event]||0)+r.count;utc.set(r.bucket_utc,v);}
  const today=new Date().toISOString().slice(0,10);
  const series=Array.from({length:days},(_,i)=>{const d=new Date(today+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-days+1+i);const day=d.toISOString().slice(0,10);return {day,...utc.get(day)};});
  const keys=[["page_view","Views","views"],["puzzle_request","Requests","requests"],["puzzle_complete","Completions","completes"]];
  const peak=Math.max(1,...series.flatMap(r=>keys.map(([k])=>r[k]||0)));
  const chart="<div class='legend'>"+keys.map(([,name,cl])=>"<span><i class='"+cl+"'></i>"+esc(name)+"</span>").join("")+"</div><div class='chart-scroll'><div class='trend'>"+series.map((r,i)=>"<div class='day' title='"+esc(r.day+" · "+keys.map(([k,n])=>n+": "+(r[k]||0)).join(" · "))+"'><div class='sticks'>"+keys.map(([k,n,cl])=>"<i class='"+cl+"' style='height:"+((r[k]||0)*100/peak)+"%' aria-label='"+esc(n+": "+(r[k]||0))+"'></i>").join("")+"</div><small>"+(i===0||i===series.length-1||i%(days>30?14:days>7?5:1)===0?esc(r.day.slice(5)):"&nbsp;")+"</small></div>").join("")+"</div></div>";
  return chart+"<details><summary>Daily numbers (UTC)</summary>"+table(series.slice().reverse().map(r=>({day:r.day,views:r.page_view||0,requests:r.puzzle_request||0,starts:r.puzzle_start||0,completed:r.puzzle_complete||0,repeats:r.repeat_served||0})),[["day","Date"],["views","Views"],["requests","Requests"],["starts","Starts"],["completed","Completions"],["repeats","Repeats"]])+"</details>";
}

export default {async fetch(request,env){
  if(!await authorized(request,env))return new Response("Forbidden",{status:403,headers});
  return renderDashboard(request,env);
}};
export async function renderDashboard(request,env){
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
    const [population,breakdowns,coverage]=await Promise.all([
      env.DB.prepare("SELECT count(*) AS profiles FROM analytics_profile_dates WHERE expiry_utc>datetime('now')").first(),
      env.DB.prepare("SELECT 'Country' AS dimension,country AS label,count(*) AS count FROM analytics_profile_dates WHERE expiry_utc>datetime('now') GROUP BY country UNION ALL SELECT 'Device',device,count(*) FROM analytics_profile_dates WHERE expiry_utc>datetime('now') GROUP BY device UNION ALL SELECT 'Operating system',os,count(*) FROM analytics_profile_dates WHERE expiry_utc>datetime('now') GROUP BY os UNION ALL SELECT 'Browser',browser,count(*) FROM analytics_profile_dates WHERE expiry_utc>datetime('now') GROUP BY browser ORDER BY dimension,count DESC,label").all(),
      env.DB.prepare("SELECT count(DISTINCT d.browser_key) AS reporting_profiles FROM analytics_browser_daily_report d JOIN analytics_profile_dates b ON b.browser_key=d.browser_key WHERE b.expiry_utc>datetime('now') AND d.period_day>=date('now',?1)").bind("-"+(days-1)+" days").first()
    ]);
    const count=event=>totals[event]||0;
    const modeRows=[];
    for(const size of [7,11,15])for(const difficulty of ["easy","medium","hard"]){
      const mode={};for(const r of daily.results)if(r.size===size&&r.difficulty===difficulty)mode[r.event]=(mode[r.event]||0)+r.count;
      const published=stock.results.find(r=>r.size===size&&r.difficulty===difficulty)?.published||0;
      const requests=mode.puzzle_request||0,repeats=mode.repeat_served||0;
      modeRows.push({grid:size+" × "+size,difficulty,published,requests,starts:mode.puzzle_start||0,completions:mode.puzzle_complete||0,repeats,repeat_share:pct(repeats,requests),reveals:(mode.reveal_letter||0)+(mode.reveal_word||0),failures:mode.load_failed||0});
    }
    const popular=modeRows.slice().sort((x,y)=>y.requests-x.requests);
    const solveBands=[{label:"Under 5 min",count:count("solve_active_under_5m")},{label:"5–15 min",count:count("solve_active_5_15m")},{label:"Over 15 min",count:count("solve_active_over_15m")}];
    const stockTarget=stock.results.reduce((s,r)=>s+r.published,0);
    const summary=section("overview","Overview · "+days+" days","<div class='grid'>"+[
      tile("Published puzzles",fmt(stockTarget),"All currently published"),
      tile("Active consented profiles",fmt(population?.profiles),"Not unique people or devices"),
      tile("Reporting profiles",fmt(coverage?.reporting_profiles),"Still-active profiles with events in period"),
      tile("Page views",fmt(count("page_view")),"Consented events"),
      tile("Puzzle requests",fmt(count("puzzle_request")),"New puzzle requests"),
      tile("Puzzle starts",fmt(count("puzzle_start")),"Recorded starts"),
      tile("Completion events",fmt(count("puzzle_complete")),"Excludes imported history"),
      tile("First recorded live completions",fmt(count("unique_complete")),"Per browser, per puzzle"),
      tile("Repeat requests",fmt(count("repeat_served")),pct(count("repeat_served"),count("puzzle_request"))+" of requests"),
      tile("Load failures",fmt(count("load_failed")),"Recorded failures")
    ].join("")+"</div>","Global gameplay totals; browser filters below do not change these totals. Counts are events, not sessions or people.");
    const trends=section("trends","Daily gameplay trend",dailyChart(daily.results,days),"UTC days only. Days without recorded events are shown as zero. Legacy day ranges are included in totals and listed separately in the event log.");
    const modes=section("modes","Puzzle size and difficulty",table(popular,[["grid","Grid"],["difficulty","Difficulty"],["published","Published"],["requests","Requests"],["starts","Starts"],["completions","Completion events"],["repeats","Repeats"],["repeat_share","Repeat / requests"],["reveals","Hints"],["failures","Failures"]]),"Sorted by recorded requests. Requests, starts and completions are independent events, not a tracked conversion funnel.");
    const engagement=section("engagement","Engagement and solving","<div class='split'><div><h3>Gameplay actions</h3>"+bars([{label:"Resumes",count:count("resume")},{label:"Restarts",count:count("restart")},{label:"Unfinished switches",count:count("switch_unfinished")},{label:"Letter reveals",count:count("reveal_letter")},{label:"Word reveals",count:count("reveal_word")},{label:"Word checks",count:count("word_check")}])+"</div><div><h3>Recorded active solving time</h3>"+bars(solveBands)+"<p class='muted'>Coarse active-time bands for completion events. Not exact duration, time on site, or an average.</p></div></div>");
    const audience=section("audience","Consented browser breakdown","<div class='split'>"+["Country","Device","Operating system","Browser"].map(d=>"<div><h3>"+esc(d)+"</h3>"+(breakdowns.results.some(r=>r.dimension===d)?bars(breakdowns.results.filter(r=>r.dimension===d)):"<p class='empty'>No profiles.</p>")+"</div>").join("")+"</div>","Current unexpired browser profiles, grouped by their latest coarse metadata. A browser profile is not a physical device.");

    const inventory=[];for(const size of [7,11,15])for(const difficulty of ["easy","medium","hard"]){
      const s=stock.results.find(r=>r.size===size&&r.difficulty===difficulty), d=usage.results.find(r=>r.size===size&&r.difficulty===difficulty);
      const published=s?.published||0,repeats=d?.repeats||0;
      inventory.push({size:size+" × "+size,difficulty,published,gap:Math.max(0,10-published),completed:d?.completions||0,repeats,recommendation:published<10&&repeats>=3?"Priority: low stock + repeats":published<10?"Build stock":repeats>=3?"Review repeat demand":"Monitor"});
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
      env.DB.prepare("SELECT d.country,d.event,SUM(d.count) AS count FROM analytics_browser_daily_report d JOIN analytics_profile_dates b ON b.browser_key=d.browser_key WHERE b.expiry_utc>datetime('now') AND d.period_day>=date('now',?1) AND (?2='' OR d.country=?2) AND (?3='' OR b.device=?3) AND (?4='' OR b.os=?4) AND (?5='' OR b.browser=?5) AND (?6='' OR substr(b.browser_key,1,12)=?6) GROUP BY d.country,d.event ORDER BY d.country,d.event").bind("-"+(days-1)+" days",...binds).all()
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
    const profileSection="<section id='profiles'><h2>Consented browser inventory</h2><p class='muted'>Only browsers that accepted optional analytics. Browser IDs are not people or physical devices. Country is last observed country; geography below uses country at event time. Inventory is all currently published puzzles, including locally verified saved completions explicitly shared under updated consent. Imported completions count toward inventory but not daily completion events or historical solving times. Up to 200 active profiles. Filters apply to this section only.</p><form method='GET' style='display:flex;flex-wrap:wrap;gap:12px'><input type='hidden' name='days' value='"+days+"'>"+select("country","Country",countries.results.map(r=>r.country),country)+select("device","Device",distinct("device"),device)+select("os","OS",distinct("os"),os)+select("browser","Browser",distinct("browser"),browser)+"<label>Browser ID <input name='device_id' maxlength='12' value='"+esc(selected)+"'></label><button type='submit'>Apply</button><a href='?days="+days+"'>Reset</a></form>"+table(browserRows,[["label","Browser ID"],["country","Country"],["device","Device"],["os","OS"],["browser","Browser family"],["consent_utc","Consented (UTC)"],["activity_utc","Last active (UTC)"],["available","Published"],["completed","Completed"],["imported","Imported saved"],["remaining","Not recorded complete"]])+"<h3>Per-browser inventory by mode</h3>"+table(details,[["label","Browser"],["size","Grid"],["difficulty","Difficulty"],["available","Available"],["done","Completed"],["remaining","Not recorded complete"],["repeats","Repeat requests in period"]])+exactSection+"<h3>Consented country events in period</h3>"+table(geography.results.map(r=>({...r,event:metricNames[r.event]||r.event})),[["country","Country"],["event","Event"],["count","Count"]])+"</section>";
    const archive=env.TRAFFIC_ARCHIVE||{}, columns=[["label","Category"],["count","Estimated requests"]];
    const trafficSections=[["Country",archive.requests_by_country],["Device category",archive.requests_by_device_category],["Browser",archive.requests_by_browser],["Operating system",archive.requests_by_os],["Daily traffic (UTC)",archive.daily_requests_utc]].map(([name,data])=>"<h3>"+esc(name)+"</h3>"+table(pairs(data),columns)).join("");
    const expanded=summary+trends+modes+engagement+audience;
    const html="<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>Private crossword analytics</title><style>body{margin:0;background:#f7f7f4;color:#203030;font:15px system-ui,sans-serif}main{max-width:1220px;margin:auto;padding:32px 18px}h1{font-size:30px;letter-spacing:-1px}h2{font-size:21px;margin-top:30px}h3{font-size:16px}.muted,.empty{color:#617171}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px}.tile,section{background:white;border:1px solid #dce4df;border-radius:12px;padding:16px}.tile strong{display:block;font-size:28px;margin-top:8px}section{margin:18px 0;scroll-margin-top:12px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:10px 8px;text-align:left;border-bottom:1px solid #e4e9e5}th{color:#52635a}a{color:#245d49}nav a{margin-right:14px}.status{font-weight:600}p{line-height:1.55}small{color:#617171}.split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px}.tile small{display:block;color:#617171;font-size:11px}.bars{display:grid;gap:9px}.bar-row{display:grid;grid-template-columns:minmax(85px,1fr) 2fr 38px;align-items:center;gap:8px}.track{height:10px;background:#ecf0ec;border-radius:4px;overflow:hidden}.bar{height:100%;background:#729c82;border-radius:4px}.bar-row strong{text-align:right}.legend{display:flex;gap:16px;flex-wrap:wrap;margin:10px 0}.legend span{display:flex;gap:5px;align-items:center}.legend i{width:11px;height:11px;border-radius:2px;display:inline-block}.views{background:#7f9f86}.requests{background:#476f9b}.completes{background:#c79355}.chart-scroll{overflow:auto}.trend{display:flex;gap:4px;min-width:420px;align-items:stretch;border-bottom:1px solid #dce4df}.day{flex:1;min-width:10px;text-align:center}.sticks{height:155px;display:flex;gap:1px;align-items:flex-end;border-bottom:1px solid #cdd7cf}.sticks i{flex:1;min-width:1px}.day small{font-size:9px;white-space:nowrap;display:block;padding:5px 0}summary{cursor:pointer;margin:12px 0}nav{display:flex;flex-wrap:wrap;gap:8px}table{white-space:nowrap}@media(max-width:640px){main{padding:18px 12px}section{padding:13px}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.split{grid-template-columns:1fr}.tile strong{font-size:23px}.tile{padding:11px}}</style><main><h1>Crossword analytics</h1><p class='muted'>Private administrator report · Gameplay dates in UTC</p><p class='status'>Collection: "+(state?.enabled===1?"Enabled":"Disabled")+"</p><nav>Period: <a href='?days=7'>7 days</a><a href='?days=30'>30 days</a><a href='?days=90'>90 days</a></nav><nav aria-label='Sections'><a href='#overview'>Overview</a><a href='#trends'>Trends</a><a href='#modes'>Puzzle modes</a><a href='#engagement'>Engagement</a><a href='#audience'>Audience</a><a href='#profiles'>Browser inventory</a></nav>"+expanded+"<section><h2>Inventory & demand</h2><p class='muted'>Published stock and recent seven-day aggregate demand (UTC; legacy day ranges are included whole). Completion events are not unique people or individual remaining inventory.</p>"+table(inventory,[["size","Grid"],["difficulty","Difficulty"],["published","Published"],["gap","Gap to target 10"],["completed","First completions"],["repeats","Repeats"],["recommendation","Recommendation"]])+"</section>"+profileSection+"<section><h2>All gameplay checkpoints</h2>"+table(Object.entries(metricNames).map(([event,label])=>({label,count:totals[event]||0})),[["label","Metric"],["count","Events"]])+"<h3>Daily gameplay (UTC)</h3><p class='muted'>Legacy ranges are shown in UTC without inventing event times. A range crossing a period boundary is counted as a whole.</p>"+table(daily.results.map(r=>({...r,event:metricNames[r.event]||r.event})),[["bucket_utc","UTC day / range"],["basis","Bucket type"],["event","Event"],["size","Size"],["difficulty","Difficulty"],["count","Count"]])+"</section><section><h2>Historical HTTP traffic · Nov 11 – Dec 4, 2026</h2><p class='muted'>Archived Cloudflare sampled estimates; not live, not individual visitors. Independent dimensions may differ. Daily traffic buckets are UTC. <a href='https://dash.cloudflare.com/'>Live Cloudflare analytics</a>.</p>"+trafficSections+"</section><p class='muted'>Consented browser-level progress only. No raw IP records, city-level tracking, raw user agents or fingerprinting.</p><a href='/cdn-cgi/access/logout'>Sign out</a></main></html>";
    return new Response(html,{headers});
  }catch{return new Response("Analytics temporarily unavailable",{status:503,headers});}
}
