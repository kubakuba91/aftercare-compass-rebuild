import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST } from "../app/api/search-tracking/access/route";
async function main(){
 const before={...process.env};Object.assign(process.env,{MARCI_REVIEW_MODE:"true",VERCEL_ENV:"preview",PATHOS_INSIGHTS_ACCESS_CODE:"team-code-test-"+"x".repeat(40)});
 const request=(body:string,origin="https://dashboard.withpathos.com")=>new NextRequest("https://dashboard.withpathos.com/api/search-tracking/access",{method:"POST",headers:{host:"dashboard.withpathos.com",origin,"content-type":"application/x-www-form-urlencoded"},body});
 try{
  assert.equal((await POST(request("code=wrong","https://foreign.example"))).status,403);
  const wrong=await POST(request("code=wrong"));assert.equal(new URL(wrong.headers.get("location")!).pathname,"/aftercare");assert.ok(!wrong.headers.get("set-cookie"));
  const valid=await POST(request(new URLSearchParams({code:process.env.PATHOS_INSIGHTS_ACCESS_CODE!}).toString()));assert.equal(valid.status,303);assert.equal(new URL(valid.headers.get("location")!).pathname,"/aftercare");assert.match(valid.headers.get("set-cookie")!,/HttpOnly/);assert.match(valid.headers.get("set-cookie")!,/SameSite=strict/);assert.match(valid.headers.get("set-cookie")!,/Path=\//);
  const logout=await POST(request("logout=1"));assert.match(logout.headers.get("set-cookie")!,/Max-Age=0/);
  Object.assign(process.env,{NODE_ENV:"production",VERCEL_ENV:"production"});assert.equal((await POST(request("code=wrong"))).status,404);
 }finally{for(const key of Object.keys(process.env))if(!(key in before))delete process.env[key];Object.assign(process.env,before);}
 console.log("Dashboard access passed: separate code, origin check, private cookie, canonical /aftercare route, logout and production isolation.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
