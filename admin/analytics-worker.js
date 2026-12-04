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
      env.DB.prepare("SELECT day_ist,event,size,difficulty,count FROM analytics_daily_ist WHERE day_ist>=date('now','+330 minutes',?1) ORDER BY day_ist DESC,event,size,difficulty").bind("-"+(days-1)+" days").all(),
      env.DB.prepare("SELECT size,difficulty,count(*) AS published FROM puzzles WHERE published=1 GROUP BY size,difficulty").all(),
      env.DB.prepare("SELECT size,difficulty,SUM(CASE WHEN event='unique_complete' THEN count ELSE 0 END) AS completions,SUM(CASE WHEN event='repeat_served' THEN count ELSE 0 END) AS repeats FROM analytics_daily_ist WHERE day_ist>=date('now','+330 minutes','-6 days') GROUP BY size,difficulty").all()
    ]);
    const totals={};for(const r of daily.results)totals[r.event]=(totals[r.event]||0)+r.count;
    const inventory=[];for(const size of [7,11,15])for(const difficulty of ["easy","medium","hard"]){
      const s=stock.results.find(r=>r.size===size&&r.difficulty===difficulty), d=usage.results.find(r=>r.size===size&&r.difficulty===difficulty);
      const published=s?.published||0,repeats=d?.repeats||0;
      inventory.push({size:size+" × "+size,difficulty,published,completed:d?.completions||0,repeats,recommendation:published<10||repeats>=3?"Review replenishment":"Monitor"});
    }
    const archive=env.TRAFFIC_ARCHIVE||{}, columns=[["label","Category"],["count","Estimated requests"]];
    const trafficSections=[["Country",archive.requests_by_country],["Device category",archive.requests_by_device_category],["Browser",archive.requests_by_browser],["Operating system",archive.requests_by_os],["Daily traffic (UTC)",archive.daily_requests_utc]].map(([name,data])=>"<h3>"+esc(name)+"</h3>"+table(pairs(data),columns)).join("");
    const html="<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>Private crossword analytics</title><style>body{margin:0;background:#f7f7f4;color:#203030;font:15px system-ui,sans-serif}main{max-width:1060px;margin:auto;padding:32px 18px}h1{font-size:30px;letter-spacing:-1px}h2{font-size:21px;margin-top:30px}h3{font-size:16px}.muted,.empty{color:#617171}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px}.tile,section{background:white;border:1px solid #dce4df;border-radius:12px;padding:16px}.tile strong{display:block;font-size:28px;margin-top:8px}section{margin:18px 0}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:10px 8px;text-align:left;border-bottom:1px solid #e4e9e5}th{color:#52635a}a{color:#245d49}nav a{margin-right:14px}.status{font-weight:600}p{line-height:1.55}small{color:#617171}</style><main><h1>Crossword analytics</h1><p class='muted'>Private administrator report · Gameplay dates in IST</p><p class='status'>Collection: "+(state?.enabled===1?"Enabled":"Disabled")+"</p><nav>Period: <a href='?days=7'>7 days</a><a href='?days=30'>30 days</a><a href='?days=90'>90 days</a></nav><h2>Gameplay · "+days+" days</h2><div class='grid'>"+["page_view","puzzle_start","puzzle_complete","unique_complete","repeat_served","resume"].map(k=>"<div class='tile'>"+esc(metricNames[k])+"<strong>"+esc(totals[k]||0)+"</strong></div>").join("")+"</div><section><h2>Inventory & demand</h2><p class='muted'>Published stock and recent seven-day aggregate demand. Completion events are not unique people or individual remaining inventory.</p>"+table(inventory,[["size","Grid"],["difficulty","Difficulty"],["published","Published"],["completed","First completions"],["repeats","Repeats"],["recommendation","Recommendation"]])+"</section><section><h2>All gameplay checkpoints</h2>"+table(Object.entries(metricNames).map(([event,label])=>({label,count:totals[event]||0})),[["label","Metric"],["count","Events"]])+"<h3>Daily gameplay</h3>"+table(daily.results.map(r=>({...r,event:metricNames[r.event]||r.event})),[["day_ist","IST date"],["event","Event"],["size","Size"],["difficulty","Difficulty"],["count","Count"]])+"</section><section><h2>Historical HTTP traffic · Nov 11 – Dec 4, 2026</h2><p class='muted'>Archived Cloudflare sampled estimates; not live, not individual visitors. Independent dimensions may differ. Daily traffic buckets are UTC. <a href='https://dash.cloudflare.com/'>Live Cloudflare analytics</a>.</p>"+trafficSections+"</section><p class='muted'>No individual visitor profiles, raw IP records, city-level tracking or precise device identifiers.</p><a href='/cdn-cgi/access/logout'>Sign out</a></main></html>";
    return new Response(html,{headers});
  }catch{return new Response("Analytics temporarily unavailable",{status:503,headers});}
}};
