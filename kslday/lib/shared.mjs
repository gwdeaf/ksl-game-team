export const headers={
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'X-Robots-Tag':'noindex, nofollow'
};
export function reply(body,status=200,type='text/plain',extra={}){
  return new Response(body,{status,headers:{...headers,'Content-Type':type+'; charset=utf-8',...extra}});
}
export function redirect(location,extra={}){
  return new Response(null,{status:303,headers:{...headers,Location:location,...extra}});
}
export const kst=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
export function sameOrigin(req){
  try{return req.headers.get('origin')===new URL(req.url).origin;}catch{return false;}
}
export async function boundedText(req,max){
  const n=req.headers.get('content-length');
  if(n!==null&&(!/^\d+$/.test(n)||Number(n)>max))throw new RangeError('body');
  const reader=req.body?.getReader();
  if(!reader)return '';
  const chunks=[];let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>max){await reader.cancel();throw new RangeError('body');}
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export function envConfig(env=process.env){
  const base=env.SUPABASE_URL;
  if(!base)throw new Error('configuration');
  const url=new URL(base);
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('configuration');
  return {origin:url.origin, secret:env.SUPABASE_SECRET_KEY, publishable:env.SUPABASE_PUBLISHABLE_KEY,
    admins:new Set((env.ADMIN_USER_IDS||'').toLowerCase().split(/[,;\s]+/).filter(x=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x)))};
}
export async function supFetch(cfg,path,{key=cfg.secret,token,method='GET',data}={},fetcher=fetch){
  if(!key)throw new Error('missing API key');
  const h={'apikey':key,'Accept':'application/json'};
  if(token)h.Authorization='Bearer '+token;
  else if(key.startsWith('eyJ'))h.Authorization='Bearer '+key; // legacy JWT key only
  if(data!==undefined)h['Content-Type']='application/json';
  return fetcher(cfg.origin+path,{method,headers:h,body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(12000),redirect:'error'});
}
export async function rpc(cfg,name,args,fetcher=fetch){
  const res=await supFetch(cfg,'/rest/v1/rpc/'+name,{method:'POST',data:args},fetcher);
  if(!res.ok)throw new Error('database');
  return res;
}
