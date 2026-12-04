import {describe,it,expect} from "vitest";
import {browserKey,deviceMetadata,consentAnalytics} from "./consent-analytics";
describe("consented analytics",()=>{
  it("stores a hash rather than browser token",async()=>{
    const token="a".repeat(64);const key=await browserKey(token);
    expect(key).toMatch(/^[0-9a-f]{64}$/);expect(key).not.toBe(token);
  });
  it("returns coarse categories, not raw user agent",()=>{
    expect(deviceMetadata("Mozilla/5.0 (Linux; Android 14; Mobile) Chrome/123")).toEqual({device:"mobile",os:"Android",browser:"Chrome"});
  });
  it("rejects alternate hosts and cross-origin submissions",async()=>{
    const db={} as D1Database;
    for(const [url,origin] of [["https://crossword.example.workers.dev/api/analytics","https://crossword.example.workers.dev"],["https://crossword.kevinp.dev/api/analytics","https://other.example"]]){
      const r=await consentAnalytics(new Request(url,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:"{}"}),db);
      expect(r.status).toBe(403);
    }
  });
  it("honors GPC before database access",async()=>{
    const r=await consentAnalytics(new Request("https://crossword.kevinp.dev/api/analytics",{method:"POST",headers:{Origin:"https://crossword.kevinp.dev","Content-Type":"application/json","Sec-GPC":"1"},body:JSON.stringify({action:"register",token:"a".repeat(64)})}),{} as D1Database);
    expect(r.status).toBe(403);
  });
});
