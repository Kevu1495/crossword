import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Miniflare } from "miniflare";
import { chromium } from "@playwright/test";
const output = ".cloudflare/output/v0/workers/default";
const configuration = JSON.parse(
  readFileSync(`${output}/worker.config.json`, "utf8"),
);
const mf = new Miniflare({
  telemetry: { enabled: false },
  enableDevRegistry: false,
  cf: false,
  host: "127.0.0.1",
  port: 0,
  workers: [
    {
      config: {
        name: configuration.name,
        compatibilityDate: configuration.compatibilityDate,
        env: configuration.env,
        assets: {
          ...configuration.assets,
          directory: resolve(`${output}/assets`),
          hasUserWorker: true,
        },
        manifest: {
          mainModule: "index.js",
          modules: {
            "index.js": {
              type: "esm",
              contents: readFileSync(`${output}/bundle/index.js`, "utf8"),
            },
          },
        },
      },
      dev: { rootPath: process.cwd() },
    },
  ],
});
let browser;
try {
  const address = await mf.ready;
  const db = await mf.getD1Database("DB");
  // This migration has no triggers or semicolons inside string literals.
  for (const migration of ["0001_initial.sql", "0002_analytics.sql", "0003_analytics_ist.sql", "0004_analytics_settings.sql", "0005_consent_analytics.sql", "0006_analytics_utc.sql", "0007_saved_progress.sql"])
  for (const sql of readFileSync(`worker/migrations/${migration}`, "utf8")
    .replace(/^\s*--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await db.prepare(sql).run();
  const statements = readFileSync("worker/seed.sql", "utf8").trim().split("\n");
  for (let i = 0; i < statements.length; i += 40)
    await db.batch(statements.slice(i, i + 40).map((sql) => db.prepare(sql)));
  for (const size of [7, 11, 15])
    for (const difficulty of ["easy", "medium", "hard"]) {
      const response = await mf.dispatchFetch(
        `${address}api/puzzles?size=${size}&difficulty=${difficulty}`,
      );
      assert.equal(response.status, 200);
      const puzzle = await response.json();
      assert.equal(puzzle.size, size);
      assert.equal(puzzle.difficulty, difficulty);
      const excluded = await mf.dispatchFetch(
        `${address}api/puzzles?size=${size}&difficulty=${difficulty}&exclude=${puzzle.id}`,
      );
      const next = await excluded.json();
      // Medium 11x11 initially has one puzzle, where repeat is the intended fallback.
      const count = await db
        .prepare(
          "SELECT count(*) AS n FROM puzzles WHERE size=?1 AND difficulty=?2",
        )
        .bind(size, difficulty)
        .first();
      if (count.n > 1) assert.notEqual(next.id, puzzle.id);
    }
  const endpoint = new URL("https://crossword.kevinp.dev/api/analytics");
  const token = "a".repeat(64);
  const post = (payload, extra = {}) => mf.dispatchFetch(endpoint.toString(), {
    method: "POST", headers: { Origin: endpoint.origin, "Content-Type": "application/json", ...extra },
    body: JSON.stringify(payload),
  });
  const registration = {action:"register",token};
  const puzzle = await db.prepare("SELECT id FROM puzzles WHERE published=1 AND size=7 AND difficulty='easy' LIMIT 1").first();
  assert.ok(puzzle.id);
  const completion={action:"event",token,event:"puzzle_complete",size:7,difficulty:"easy",puzzle_id:puzzle.id};
  assert.equal((await post(registration)).status, 503);
  await db.prepare("INSERT INTO analytics_settings(id,enabled) VALUES(1,1)").run();
  assert.equal((await post(completion)).status, 410);
  assert.equal((await post(registration,{"Sec-GPC":"1"})).status,403);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browsers").first()).n,0);
  assert.equal((await post(registration)).status,204);
  const savedSync={action:"sync_saved_progress",token,puzzle_ids:[puzzle.id]};
  assert.equal((await post(savedSync)).status,403);
  assert.equal((await post({action:"enable_saved_progress",token})).status,204);
  assert.equal((await post(savedSync,{"Sec-GPC":"1"})).status,403);

  assert.equal((await post(completion)).status,204);
  assert.equal((await post(completion)).status,204);
  assert.equal((await db.prepare("SELECT SUM(count) AS n FROM analytics_daily_utc WHERE event='puzzle_complete'").first()).n,2);
  assert.equal((await db.prepare("SELECT SUM(count) AS n FROM analytics_daily_utc WHERE event='unique_complete'").first()).n,1);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browser_completed").first()).n,1);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browsers WHERE browser_key=?1").bind(token).first()).n,0);
  const other=await db.prepare("SELECT id FROM puzzles WHERE published=1 AND id<>?1 LIMIT 1").bind(puzzle.id).first();
  const imported={action:"sync_saved_progress",token,puzzle_ids:[other.id,other.id,"0".repeat(20)]};
  assert.equal((await post(imported)).status,204);
  assert.equal((await post(imported)).status,204);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browser_completed WHERE source='saved_progress'").first()).n,1);
  assert.equal((await db.prepare("SELECT SUM(count) AS n FROM analytics_daily_utc WHERE event='puzzle_complete'").first()).n,2);
  assert.equal((await post({action:"withdraw",token})).status,204);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browsers").first()).n,0);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browser_completed").first()).n,0);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browser_daily_utc").first()).n,0);
  assert.equal((await post(completion)).status,410);
  // Exercise dashboard SQL against isolated D1.
  const {default:adminWorker,renderDashboard}=await import("../admin/analytics-worker.js");
  assert.equal((await adminWorker.fetch(new Request("https://analytics.kevinp.dev/"),{})).status,403);
  for(const suffix of ["?days=7","?days=30&country=CA","?days=90&device=desktop"]){
    const response=await renderDashboard(new Request("https://analytics.kevinp.dev/"+suffix),{DB:db});
    assert.equal(response.status,200);
    const html=await response.text();
    for(const label of ["Daily gameplay trend","Puzzle size and difficulty","Consented browser breakdown","Inventory & demand","Historical HTTP traffic"])assert.ok(html.includes(label));
    assert.match(response.headers.get("Cache-Control"),/no-store/);
  }
  console.log("Verified dashboard SQL, reporting periods, filters, and anonymous access denial.");
  await db.prepare("UPDATE analytics_settings SET enabled=0 WHERE id=1").run();
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROME_PATH,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(address.toString());
  const requests = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/puzzles"))
      requests.push(response.status());
  });
  for (const size of [11, 15, 7]) {
    await page
      .getByRole("button", { name: `${size} × ${size}`, exact: false })
      .click();
    await page
      .getByRole("group", { name: `${size} by ${size} crossword` })
      .waitFor();
    for (const difficulty of ["Steady", "Thoughtful", "Gentle"]) {
      await page.getByRole("button", { name: difficulty, exact: true }).click();
      await page.waitForFunction(
        (d) =>
          document
            .querySelector('.difficulty button[aria-pressed="true"]')
            ?.textContent?.includes(d),
        difficulty,
      );
    }
  }
  assert.ok(requests.length >= 9);
  assert.ok(requests.every((status) => status === 200));
  assert.deepEqual(errors, []);
  if (process.env.VITE_ANALYTICS_ENABLED === "true") {
    await db.prepare("UPDATE analytics_settings SET enabled=1 WHERE id=1").run();
    const preparePage=async(signal="none")=>{
      const ctx=await browser.newContext({viewport:{width:390,height:844}});
      if(signal==="DNT")await ctx.addInitScript(()=>Object.defineProperty(navigator,"doNotTrack",{get:()=>"1"}));
      if(signal==="GPC")await ctx.addInitScript(()=>Object.defineProperty(navigator,"globalPrivacyControl",{get:()=>true}));
      const p=await ctx.newPage();
      const posts=[];
      // Preserve the production hostname guard; only the isolated test adapts localhost.
      await p.route("**/api/analytics**",async route=>{
        const req=route.request(), u=new URL(req.url());
        const body=req.postData();
        if(req.method()==="POST")posts.push(JSON.parse(body));
        const res=await mf.dispatchFetch("https://crossword.kevinp.dev"+u.pathname,{
          method:req.method(),headers:{Origin:"https://crossword.kevinp.dev","Content-Type":"application/json"},
          ...(body?{body}:{}),
        });
        await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
      });
      await p.goto(address.toString());
      await p.getByRole("button",{name:"Reject optional",exact:true}).waitFor();
      assert.equal(posts.length,0);
      assert.equal(await p.evaluate(()=>localStorage.getItem("crossword:analytics:token:v2")),null);
      return {ctx,p,posts};
    };
    const rejected=await preparePage();
    await rejected.p.getByRole("button",{name:"Reject optional",exact:true}).click();
    await rejected.p.getByRole("button",{name:"Privacy settings",exact:true}).waitFor();
    assert.equal(rejected.posts.length,0);
    await rejected.p.reload();
    await rejected.p.getByRole("button",{name:"Privacy settings",exact:true}).waitFor();
    assert.equal(await rejected.p.getByRole("button",{name:"Accept analytics",exact:true}).count(),0);
    assert.equal(rejected.posts.length,0);
    await rejected.ctx.close();
    for(const signal of ["DNT","GPC"]){
      const protectedPage=await preparePage(signal);
      assert.equal(await protectedPage.p.getByRole("button",{name:"Accept analytics",exact:true}).isDisabled(),true);
      assert.equal(await protectedPage.p.getByText("Your browser sends a Do Not Track or Global Privacy Control signal.",{exact:false}).isVisible(),true);
      await protectedPage.p.getByText("Browser privacy settings guide",{exact:true}).click();
      for(const platform of ["Android","iPhone / iPad","Windows","Mac"]){
        assert.equal(await protectedPage.p.locator(".analytics-guide dt").getByText(platform,{exact:true}).isVisible(),true);
      }
      assert.equal(await protectedPage.p.getByRole("button",{name:"Accept analytics",exact:true}).isDisabled(),true);
      await protectedPage.p.getByRole("button",{name:"Continue playing",exact:true}).click();
      assert.equal(protectedPage.posts.length,0);
      assert.equal(await protectedPage.p.evaluate(()=>localStorage.getItem("crossword:analytics:token:v2")),null);
      await protectedPage.ctx.close();
    }
    const accepted=await preparePage();
    const second=await preparePage();
    const oldGrid=JSON.parse((await db.prepare("SELECT body_json FROM puzzles WHERE id=?1").bind(puzzle.id).first()).body_json);
    const partialGrid=JSON.parse((await db.prepare("SELECT body_json FROM puzzles WHERE id=?1").bind(other.id).first()).body_json);
    await accepted.p.evaluate(({oldGrid,partialGrid})=>{
      const letters={};
      oldGrid.solution.forEach((row,r)=>Array.from(row).forEach((ch,c)=>{if(ch!=="#")letters[r+","+c]=ch;}));
      localStorage.setItem("crossword:v1:"+oldGrid.id,JSON.stringify({letters,revealed:[]}));
      localStorage.setItem("crossword:v1:"+partialGrid.id,JSON.stringify({letters:{},revealed:[]}));
    },{oldGrid,partialGrid});
    assert.equal(accepted.posts.length,0);

    for(const entry of [accepted,second]){
      await entry.p.getByRole("button",{name:"Accept analytics",exact:true}).click();
      await entry.p.getByRole("button",{name:"Privacy settings",exact:true}).waitFor();
      assert.equal(await entry.p.evaluate(()=>localStorage.getItem("crossword:analytics:consent:v2")),"accepted");
      assert.ok(entry.posts.some(x=>x.action==="register"));
    }
    assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browsers").first()).n,2);
    const keys=await Promise.all([accepted,second].map(x=>x.p.evaluate(()=>localStorage.getItem("crossword:analytics:token:v2"))));
    assert.notEqual(keys[0],keys[1]);
    await accepted.p.waitForFunction(()=>JSON.parse(localStorage.getItem("crossword:completed:v1")||"[]").length>0);
    for(let attempt=0;attempt<40;attempt++){
      if((await db.prepare("SELECT count(*) AS n FROM analytics_browser_completed WHERE source='saved_progress'").first()).n===1)break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browser_completed WHERE source='saved_progress' AND puzzle_id=?1").bind(oldGrid.id).first()).n,1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browser_completed WHERE puzzle_id=?1").bind(partialGrid.id).first()).n,0);
    assert.ok(accepted.posts.some(x=>x.action==="sync_saved_progress"&&x.puzzle_ids.includes(oldGrid.id)));
    assert.ok(accepted.posts.filter(x=>x.action==="sync_saved_progress").every(x=>Object.keys(x).sort().join(",")==="action,puzzle_ids,token"));
    // Earlier opt-in must not silently expand its scope.
    await second.p.evaluate(()=>localStorage.removeItem("crossword:analytics:saved-progress:v1"));
    await second.p.reload();
    await second.p.getByRole("button",{name:"Accept analytics",exact:true}).waitFor();
    const before=second.posts.filter(x=>x.action==="enable_saved_progress").length;
    await second.p.getByRole("button",{name:"Accept analytics",exact:true}).click();
    await second.p.getByRole("button",{name:"Privacy settings",exact:true}).waitFor();
    assert.equal(await second.p.evaluate(()=>localStorage.getItem("crossword:analytics:token:v2")),keys[1]);
    assert.equal(second.posts.filter(x=>x.action==="enable_saved_progress").length,before+1);
    console.log("Verified local saved progress import, incomplete puzzle exclusion, and renewed consent with unchanged browser credential.");

    for(const entry of [accepted,second]){
      await entry.p.getByRole("button",{name:"Privacy settings",exact:true}).click();
      await entry.p.getByRole("button",{name:"Withdraw & delete",exact:true}).click();
      await entry.p.getByRole("button",{name:"Privacy settings",exact:true}).waitFor();
      assert.equal(await entry.p.evaluate(()=>localStorage.getItem("crossword:analytics:token:v2")),null);
      await entry.ctx.close();
    }
    assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browsers").first()).n,0);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM analytics_browser_daily_utc").first()).n,0);
    await db.prepare("UPDATE analytics_settings SET enabled=0 WHERE id=1").run();
    console.log("Verified consent banner, rejection persistence, independent browsers and withdrawal.");
  }
  console.log(
    "Verified all nine modes through browser → bundled Worker → local D1 → response, including unseen selection.",
  );
} finally {
  await browser?.close();
  await mf.dispose();
}
