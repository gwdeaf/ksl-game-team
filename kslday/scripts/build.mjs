import {rmSync, cpSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
const input=new URL('../public/',import.meta.url);
const output=new URL('../dist/',import.meta.url);
rmSync(output,{recursive:true,force:true});
mkdirSync(output,{recursive:true});
cpSync(input,output,{recursive:true});
let base=process.env.PUBLIC_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
if(base){
  if(!/^https?:\/\//i.test(base))base='https://'+base;
  const url=new URL(base);
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('PUBLIC_SITE_URL must be a plain HTTPS site origin.');
  const htmlPath=new URL('index.html',output);
  const html=readFileSync(htmlPath,'utf8')
    .replace('content="/share.png?v=2"','content="'+url.origin+'/share.png?v=2"')
    .replace('property="og:url" content="/"','property="og:url" content="'+url.origin+'"');
  writeFileSync(htmlPath,html);
}
const report=readFileSync(new URL('../lib/report.html',import.meta.url),'utf8');
writeFileSync(new URL('../lib/report-html.mjs',import.meta.url),'export default '+JSON.stringify(report)+';\n');
console.log('Built dist/ and synchronized administrator report template.');
