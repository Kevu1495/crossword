import assert from "node:assert/strict";
const crossword="https://crossword.kevinp.dev";
const privacy="https://privacy.kevinp.dev/crossword";
const admin="https://analytics.kevinp.dev";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let last;
for(let attempt=0;attempt<12;attempt++){
  try {
    const status=await fetch(crossword+"/api/analytics/status",{signal:AbortSignal.timeout(10000)});
    assert.equal(status.status,200);
    assert.equal((await status.json()).enabled,false,"collection must remain disabled before smoke check");
    const health=await fetch(crossword+"/api/health",{signal:AbortSignal.timeout(10000)});
    assert.equal(health.status,200);
    assert.equal((await health.json()).status,"ok");
    const notice=await fetch(privacy,{signal:AbortSignal.timeout(10000)});
    assert.equal(notice.status,200);
    assert.match(await notice.text(),/Crossword privacy notice/i);
    const restricted=await fetch(admin,{redirect:"manual",signal:AbortSignal.timeout(10000)});
    assert.ok([302,303,307,401,403].includes(restricted.status),"Anonymous dashboard access must be denied");
    if([302,303,307].includes(restricted.status))assert.match(restricted.headers.get("location")||"",/^https:\/\/sparkling-truth-5313\.cloudflareaccess\.com\//);
    const unauth=await fetch(crossword+"/api/analytics",{method:"POST",headers:{Origin:crossword,"Content-Type":"application/json"},body:JSON.stringify({action:"register",token:"a".repeat(64)}),signal:AbortSignal.timeout(10000)});
    assert.equal(unauth.status,503,"registration must be disabled before activation");
    console.log("Verified production gameplay health, public privacy notice, anonymous dashboard denial, and disabled analytics gate.");
    last=undefined;break;
  }catch(err){last=err;console.log("Smoke attempt "+(attempt+1)+": "+err.message);if(attempt<11)await sleep(5000);}
}
if(last)throw last;
