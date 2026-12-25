const puppeteer=require('puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const ok=(n,c,x='')=>console.log((c?'PASS ':'FAIL ')+n+(x?'  ['+x+']':''));
const APP=path.join(__dirname,'app');let DELAY=0,MARK='';let server;
function start(){server=http.createServer((q,s)=>{let f=decodeURIComponent(q.url.split('?')[0]);if(f==='/')f='/index.html';const fp=path.join(APP,f);
  setTimeout(()=>{if(!fs.existsSync(fp)){s.writeHead(404);return s.end()}let b=fs.readFileSync(fp);
    if(f==='/index.html'&&MARK)b=Buffer.from(b.toString().replace('</body>',`<div id="mark">${MARK}</div></body>`));
    const t={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'application/octet-stream';
    s.writeHead(200,{'Content-Type':t,'Cache-Control':'no-store'});s.end(b)},DELAY)}).listen(8767);}
start();
// fake Supabase: can hang
let HANG=false;
function sb(r){const u=new URL(r.url()),hd={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey, authorization, content-type, prefer, x-upsert','Access-Control-Allow-Methods':'GET, POST, PUT, DELETE, OPTIONS'};
  if(r.method()==='OPTIONS')return r.respond({status:204,headers:hd});
  if(HANG)return;   // never answer
  const J=(st,o)=>r.respond({status:st,headers:hd,contentType:'application/json',body:JSON.stringify(o)});
  if(u.pathname==='/rest/v1/rpc/keep_alive')return J(200,new Date().toISOString());
  if(u.pathname==='/auth/v1/token')return J(200,{access_token:'TOK_a',refresh_token:'R',expires_in:3600,user:{id:'a',email:'a@x.com'}});
  if(u.pathname==='/rest/v1/records'&&r.method()==='POST')return J(201,JSON.parse(r.postData()).map(x=>({store:x.store,id:x.id})));
  if(u.pathname==='/rest/v1/records')return J(200,[]);
  return J(200,{})}
(async()=>{
  const b=await puppeteer.launch({executablePath:process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  // ===== 1. time limit
  let p=await b.newPage();await p.setViewport({width:390,height:844});
  await p.evaluateOnNewDocument(()=>{window.NET_LIMIT_MS=1500;Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
  await p.setRequestInterception(true);p.on('request',r=>r.url().startsWith('https://demo.supabase.co')?sb(r):r.continue());
  p.on('pageerror',e=>console.log('  PAGE ERROR',e.message));p.on('dialog',d=>d.accept());
  await p.goto('http://127.0.0.1:8767/index.html',{waitUntil:'networkidle0'});
  HANG=true;await p.type('#lgEmail','a@x.com');await p.type('#lgPass','secret1');await p.click('#lgBtn');await sleep(2500);
  const lg=await p.evaluate(()=>[$('#lgErr').textContent,$('#lgBtn').textContent,$('#lgBtn').disabled]);
  ok('sign-in with no answer: stops waiting and says so',/No answer/.test(lg[0])&&lg[1]==='Sign in'&&!lg[2],lg.join(' | '));
  HANG=false;await p.click('#lgBtn');await sleep(1500);
  ok('sign-in works once the cloud answers',await p.evaluate(()=>!!session));
  await p.evaluate(async()=>{await put('students',{id:'g1',name:'Noa'})});
  HANG=true;const t0=Date.now();
  const r1=await p.evaluate(async()=>{localStorage.removeItem('ag_clockAt');await syncNow();return {st:syncState.status,err:syncState.error,busy:syncing,pend:pendingOps.size,label:syncLabel()}});
  ok('sync with no answer: gives up after the time limit',r1.st==='error'&&!r1.busy&&Date.now()-t0<6000,`${Date.now()-t0} ms`);
  ok('clear message, change kept waiting',/No answer/.test(r1.err)&&r1.pend===1&&r1.label.includes('Problem'),r1.err);
  HANG=false;const r2=await p.evaluate(async()=>{await syncNow();return {st:syncState.status,pend:pendingOps.size}});
  ok('next try works and uploads the change',r2.st==='ok'&&r2.pend===0);
  await p.close();
  // ===== 2. weak signal with the real offline helper
  const ctx=await b.createBrowserContext();p=await ctx.newPage();await p.setViewport({width:390,height:844});
  await p.evaluateOnNewDocument(()=>localStorage.setItem('ag_skipLogin','1'));
  await p.setRequestInterception(true);p.on('request',r=>r.url().includes('supabase.co')?r.abort():r.continue());
  await p.goto('http://127.0.0.1:8767/',{waitUntil:'networkidle0'});
  await p.evaluate(async()=>{await navigator.serviceWorker.ready});await sleep(1500);
  await p.reload({waitUntil:'networkidle0'});
  ok('offline helper installed and in charge',await p.evaluate(()=>!!navigator.serviceWorker.controller));
  DELAY=12000;MARK='NEW-VERSION';
  let t=Date.now();await p.reload({waitUntil:'domcontentloaded',timeout:30000});await p.waitForSelector('#main .hello, #main h1, nav',{timeout:15000});
  const slow=Date.now()-t;
  ok('weak signal: app opens from the saved copy in a few seconds',slow<6000,`${slow} ms with a 12-second slow server`);
  ok('…showing the old copy this time',!(await p.$('#mark')));
  await sleep(11000);DELAY=0;   // background download finishes
  await p.reload({waitUntil:'networkidle0'});
  ok('the newest version arrives on the next open',!!(await p.$('#mark')));
  server.close();server.closeAllConnections?.();await sleep(300);
  t=Date.now();await p.reload({waitUntil:'domcontentloaded',timeout:20000}).catch(e=>console.log('  reload err',e.message));
  await p.waitForSelector('nav',{timeout:10000}).catch(()=>{});
  ok('no internet at all: app still opens',!!(await p.$('nav')),`${Date.now()-t} ms`);
  await b.close();process.exit(0)})().catch(e=>{console.error(e);process.exit(1)});
