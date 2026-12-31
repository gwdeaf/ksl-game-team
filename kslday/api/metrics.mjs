import {createHash} from 'node:crypto';
import {reply,kst,sameOrigin,boundedText,envConfig,rpc} from '../lib/shared.mjs';
const games=['ox','match','scene','lab'];
const options={visit:[''],start:games,finish:games,view:['home','learn','culture','daily','games','mine'],lesson:['1','2','3','4','5','6','7'],external:[''],cert:['']};
export function createMetrics({env=process.env,fetcher=fetch,today=kst}={}){
  return async req=>{
    if(req.method!=='POST')return reply('',405,'text/plain',{Allow:'POST'});
    if(!sameOrigin(req)||req.headers.get('x-activity')!=='ksl27'||!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply('',403);
    let data;
    try{data=JSON.parse(await boundedText(req,512));}catch(e){return reply('',e instanceof RangeError?413:400);}
    if(!data||typeof data!=='object'||Array.isArray(data))return reply('',400);
    const {kind,item,visitor,points,seconds}=data;
    if(typeof visitor!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(visitor)||typeof kind!=='string'||!Object.hasOwn(options,kind)||!options[kind].includes(item)||!Number.isInteger(points)||points<0||points>100||!Number.isInteger(seconds)||seconds<0||seconds>900)return reply('',400);
    try{
      const cfg=envConfig(env);
      // Match the source site's hashing so imported aggregate visitor counts can be combined.
      const hash=createHash('sha256').update('ksl27/'+visitor).digest('hex');
      await rpc(cfg,'ksl_record_metric',{p_day:today(),p_visitor:hash,p_kind:kind,p_item:item,p_points:kind==='finish'?points:0,p_seconds:kind==='finish'&&item==='lab'?seconds:0},fetcher);
      return reply(null,204);
    }catch{return reply('통계를 기록하지 못했습니다.',503);}
  };
}
export default {fetch:createMetrics()};
