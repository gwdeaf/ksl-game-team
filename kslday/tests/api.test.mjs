import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createMetrics} from '../api/metrics.mjs';
import {createReport} from '../api/report.mjs';
const site='https://site.example';
const admin='11111111-1111-1111-1111-111111111111';
const other='33333333-3333-3333-3333-333333333333';
const visitor='22222222-2222-2222-2222-222222222222';
const env={SUPABASE_URL:'https://db.example',SUPABASE_SECRET_KEY:'sb_secret_mock',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',ADMIN_USER_IDS:admin};
let calls=[];
const stats={total:{opens:2,visitors:1,players:1,attempts:1,finishers:1,finishes:1,recipients:0,certs:0,clicks:0},days:[],items:[]};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
async function mock(url,init){
  calls.push({url,...init});
  if(url.includes('/auth/v1/token')){
    const {email,password}=JSON.parse(init.body);
    if(password!=='test-password')return json({},400);
    return json({access_token:'mock.valid.token',expires_in:3600,user:{id:email==='admin@example.org'?admin:other}});
  }
  if(url.endsWith('/auth/v1/user')){
    if(init.headers.Authorization==='Bearer mock.valid.token')return json({id:admin});
    if(init.headers.Authorization==='Bearer mock.other.token')return json({id:other});
    return json({},401);
  }
  if(url.endsWith('/ksl_record_metric'))return new Response('',{status:200});
  if(url.endsWith('/ksl_report'))return json(stats);
  throw Error('unexpected route');
}
const metrics=createMetrics({env,fetcher:mock,today:()=> '2027-02-03'});
const report=createReport({env,fetcher:mock});
const body={kind:'finish',item:'lab',visitor,points:100,seconds:60};
const metric=(b=body,opts={})=>new Request(site+'/api/metrics',{method:'POST',headers:{Origin:site,'X-Activity':'ksl27','Content-Type':'application/json',...opts.headers},body:typeof b==='string'?b:JSON.stringify(b)});
const request=(path,opts={})=>new Request(site+path,opts);
const login=(email,password='test-password',origin=site)=>request('/api/report?action=login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email,password})});
const auth=(path,token='mock.valid.token')=>request(path,{headers:{Cookie:'__Host-ksl_admin='+token}});
test('valid metric hashes the browser ID and atomically calls the service-only RPC',async()=>{
  const res=await metrics(metric());assert.equal(res.status,204);
  const call=calls.at(-1);assert.equal(call.url,'https://db.example/rest/v1/rpc/ksl_record_metric');
  assert.equal(call.headers.apikey,env.SUPABASE_SECRET_KEY);assert.equal(call.headers.Authorization,undefined);
  assert.deepEqual(JSON.parse(call.body),{p_day:'2027-02-03',p_visitor:createHash('sha256').update('ksl27/'+visitor).digest('hex'),p_kind:'finish',p_item:'lab',p_points:100,p_seconds:60});
  assert.equal((await metrics(metric({...body,kind:'visit',item:'',points:99,seconds:99}))).status,204);
  assert.equal(JSON.parse(calls.at(-1).body).p_seconds,0);
  assert.equal(JSON.parse(calls.at(-1).body).p_points,0);
});
test('reject invalid/cross-origin/oversized metric bodies',async()=>{
  for(const b of [{...body,item:'other'},{...body,points:101},{...body,visitor:'name'},{...body,kind:'__proto__'},null,'invalid'])assert.equal((await metrics(metric(b))).status,400);
  assert.equal((await metrics(metric('x'.repeat(513)))).status,413);
  assert.equal((await metrics(metric(body,{headers:{Origin:'https://other.example'}}))).status,403);
  assert.equal((await metrics(request('/api/metrics'))).status,405);
});
test('database outage does not reveal credentials',async()=>{
  const res=await createMetrics({env,fetcher:async()=>json({secret:'sensitive'},500)})(metric());
  assert.equal(res.status,503);assert.doesNotMatch(await res.text(),/sensitive/);
});
test('anonymous administrator receives login page, data is blocked',async()=>{
  const res=await report(request('/report'));
  assert.equal(res.status,200);assert.match(await res.text(),/로그인/);assert.doesNotMatch(res.headers.get('cache-control'),/^public/);
  assert.equal((await report(request('/api/report?action=data&from=2027-02-01&to=2027-02-07'))).status,401);
  assert.equal((await report(auth('/api/report?action=data&from=2027-02-01&to=2027-02-07','mock.other.token'))).status,401);
});
test('email/password login enforces UID allowlist and sets protected cookie',async()=>{
  const res=await report(login('admin@example.org'));assert.equal(res.status,303);assert.equal(res.headers.get('location'),'/report');
  assert.match(res.headers.get('set-cookie'),/__Host-ksl_admin=mock.valid.token;.*Path=\/; HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await report(login('other@example.org'))).status,403);
  assert.equal((await report(login('admin@example.org','wrong'))).status,401);
  assert.equal((await report(login('admin@example.org','test-password','https://evil.example'))).status,403);
});
test('verified admin reads original report and receives aggregated data, not raw visitor IDs',async()=>{
  const res=await report(auth('/report'));assert.equal(res.status,200);assert.match(await res.text(),/참여 실적 보고서/);
  const data=await report(auth('/api/report?action=data&from=2027-02-01&to=2027-02-07'));
  assert.equal(data.status,200);assert.deepEqual(await data.json(),stats);
  assert.equal(calls.at(-1).url,'https://db.example/rest/v1/rpc/ksl_report');
  assert.deepEqual(JSON.parse(calls.at(-1).body),{p_from:'2027-02-01',p_to:'2027-02-07'});
  assert.equal((await report(auth('/api/report?action=data&from=2027-02-30&to=2027-02-07'))).status,400);
});
test('logout requires same origin and expires session cookie',async()=>{
  const res=await report(request('/api/report?action=logout',{method:'POST',headers:{Origin:site}}));
  assert.equal(res.status,303);assert.match(res.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await report(request('/api/report?action=logout',{method:'POST',headers:{Origin:'https://evil.example'}}))).status,403);
});
test('missing configuration is fail-closed',async()=>{
  assert.equal((await createReport({env:{}})(request('/report'))).status,503);
  assert.equal((await createMetrics({env:{}})(metric())).status,503);
});
