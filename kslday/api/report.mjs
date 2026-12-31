import {reply,redirect,sameOrigin,boundedText,envConfig,supFetch,rpc} from '../lib/shared.mjs';
import reportHtml from '../lib/report-html.mjs';
const COOKIE='__Host-ksl_admin';
const cookieValue=(token,age)=>COOKIE+'='+token+'; Max-Age='+age+'; Path=/; HttpOnly; Secure; SameSite=Lax';
const clearCookie=cookieValue('',0);
function tokenFrom(req){
  const pair=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='));
  const token=pair?.slice(COOKIE.length+1)||'';
  return /^[A-Za-z0-9_.-]{1,8000}$/.test(token)?token:'';
}
function loginPage(message=''){
  // Messages passed here are fixed server-side strings, never request values.
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>운영자 로그인</title><style>*{box-sizing:border-box}body{margin:0;background:#f3f6f2;color:#173f38;font:17px/1.55 system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:20px}main{max-width:420px;width:100%;background:#fff;border:1px solid #dce6df;border-radius:24px;padding:28px}h1{font-size:28px;letter-spacing:-.05em;margin:10px 0 24px}small,p{color:#47635c}label{display:block;margin:15px 0 7px}input,button{width:100%;font:inherit;padding:13px;border-radius:12px;border:1px solid #b9cfc7}button{margin-top:20px;background:#195647;color:#fff;font-weight:700;cursor:pointer}a{color:#195647}p[role=alert]{color:#a93232;background:#fff0ef;padding:12px;border-radius:10px}input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #7bb7a3;outline-offset:2px}</style></head><body><main><small>2027 제7회 한국수어의 날 · 운영자 전용</small><h1>참여 실적 보고서 로그인</h1>'+(message?'<p role="alert">'+message+'</p>':'')+'<form method="post" action="/api/report?action=login"><label for="email">이메일</label><input id="email" name="email" type="email" autocomplete="username" required maxlength="254"><label for="password">비밀번호</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button type="submit">로그인</button></form><p><a href="/">← 공개 사이트로 돌아가기</a></p></main></body></html>';
}
const validDate=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d);
async function getAdmin(req,cfg,fetcher){
  const token=tokenFrom(req);
  if(!token)return null;
  const response=await supFetch(cfg,'/auth/v1/user',{key:cfg.publishable,token},fetcher);
  if([401,403].includes(response.status))return null;
  if(!response.ok)throw new Error('auth unavailable');
  const user=await response.json();
  return cfg.admins.has(String(user.id||'').toLowerCase())?user:null;
}
export function createReport({env=process.env,fetcher=fetch}={}){
  return async req=>{
    const u=new URL(req.url),action=u.searchParams.get('action')||'';
    if(!['','login','logout','data'].includes(action))return reply('',404);
    try{
      if(action==='logout'){
        if(req.method!=='POST'||!sameOrigin(req))return reply('',403);
        return redirect('/report',{'Set-Cookie':clearCookie});
      }
      const cfg=envConfig(env);
      if(!cfg.publishable||!cfg.secret||!cfg.admins.size)return reply(loginPage('운영자 인증 설정이 완료되지 않았습니다.'),503,'text/html');
      if(action==='login'){
        if(req.method!=='POST'||!sameOrigin(req)||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return reply('',403);
        let form;
        try{form=new URLSearchParams(await boundedText(req,4096));}catch(e){return reply('',e instanceof RangeError?413:400);}
        const email=(form.get('email')||'').trim(),password=form.get('password')||'';
        if(!email||email.length>254||!password||password.length>256)return reply(loginPage('이메일과 비밀번호를 확인해 주세요.'),400,'text/html');
        const response=await supFetch(cfg,'/auth/v1/token?grant_type=password',{key:cfg.publishable,method:'POST',data:{email,password}},fetcher);
        if(response.status===429)return reply(loginPage('로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.'),429,'text/html');
        if(!response.ok){
          if(response.status>=500)throw new Error('auth unavailable');
          return reply(loginPage('로그인 정보 또는 관리자 권한을 확인해 주세요.'),401,'text/html');
        }
        const session=await response.json(),token=session.access_token;
        if(!cfg.admins.has(String(session.user?.id||'').toLowerCase())||typeof token!=='string'||!(/^[A-Za-z0-9_.-]{1,8000}$/.test(token)))return reply(loginPage('로그인 정보 또는 관리자 권한을 확인해 주세요.'),403,'text/html');
        const age=Math.max(1,Math.min(3600,Math.floor(Number(session.expires_in)||3600)));
        return redirect('/report',{'Set-Cookie':cookieValue(token,age)});
      }
      if(!['GET','HEAD'].includes(req.method))return reply('',405,'text/plain',{Allow:'GET, HEAD'});
      const user=await getAdmin(req,cfg,fetcher);
      if(!user){
        if(action==='data')return reply('',401,'text/plain',{'Set-Cookie':clearCookie});
        return reply(req.method==='HEAD'?null:loginPage(),200,'text/html',{'Set-Cookie':clearCookie});
      }
      if(action==='data'){
        const a=u.searchParams.get('from'),b=u.searchParams.get('to');
        if(!validDate(a)||!validDate(b)||a>b)return reply('날짜를 확인하세요.',400);
        const res=await rpc(cfg,'ksl_report',{p_from:a,p_to:b},fetcher);
        const result=await res.json();
        if(!result||typeof result.total!=='object'||!Array.isArray(result.days)||!Array.isArray(result.items))throw new Error('invalid report');
        return reply(req.method==='HEAD'?null:JSON.stringify(result),200,'application/json');
      }
      return reply(req.method==='HEAD'?null:reportHtml,200,'text/html');
    }catch{return reply('서비스 연결에 문제가 있습니다. 잠시 후 다시 시도하세요.',503);}
  };
}
export default {fetch:createReport()};
