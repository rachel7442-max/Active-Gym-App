const puppeteer=require('puppeteer-core');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');
const jwt=(sub,email)=>b64({alg:'HS256'})+'.'+b64({sub,email})+'.sig';
// ---- fake Supabase ----
const DB=new Map(),FILES=new Map(),LOG=[];let seq=0;const FAIL={upload:new Set(),download:new Set(),user:false};
const userOf=a=>{const t=(a||'').replace('Bearer ','');if(t.startsWith('TOK_'))return t.slice(4);try{return JSON.parse(Buffer.from(t.split('.')[1],'base64').toString()).sub}catch(e){return null}};
function handle(r){const u=new URL(r.url()),m=r.method(),path=u.pathname,uid=userOf(r.headers().authorization);
  const hd={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey, authorization, content-type, prefer, x-upsert','Access-Control-Allow-Methods':'GET, POST, PUT, DELETE, OPTIONS'};
  const J=(st,o)=>r.respond({status:st,headers:hd,contentType:'application/json',body:JSON.stringify(o)});
  if(m==='OPTIONS')return r.respond({status:204,headers:hd});
  LOG.push(m+' '+path+(u.search||''));
  if(path==='/rest/v1/rpc/keep_alive')return J(200,new Date(Date.now()+FAKE_SERVER_SKEW).toISOString());
  if(path==='/auth/v1/user'){if(FAIL.user)return J(500,{msg:'down'});return J(200,{id:uid,email:uid+'@x.com'})}
  if(path==='/auth/v1/token'){const b=JSON.parse(r.postData());return J(200,{access_token:'TOK_'+b.email.split('@')[0],refresh_token:'R',expires_in:3600,user:{id:b.email.split('@')[0],email:b.email}})}
  if(path==='/rest/v1/records'&&m==='POST'){const rows=JSON.parse(r.postData()),out=[];
    if(rows.some(x=>x.data&&x.data.name==='BAD'))return J(400,{code:'22P02',message:'invalid input syntax (pretend)'});
    if(/\\u0000/.test(r.postData()))return J(400,{code:'22P05',message:'unsupported Unicode escape sequence'});   // like real Postgres
    if(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i.test(r.postData()))return J(400,{code:'22P02',message:'Unicode low surrogate must follow a high surrogate'});
    for(const row of rows){const k=uid+'|'+row.store+'|'+row.id,old=DB.get(k);
      if(old&&row.updated<old.updated)continue;   // the trigger
      DB.set(k,{...row,user_id:uid,synced_at:new Date(Date.now()+(++seq)).toISOString()});out.push({store:row.store,id:row.id})}
    return J(201,out)}
  if(path==='/rest/v1/records'&&m==='GET'){let rows=[...DB.values()].filter(x=>x.user_id===uid);
    const sa=u.searchParams.get('synced_at');if(sa)rows=rows.filter(x=>x.synced_at>sa.slice(3));
    const st=u.searchParams.get('store'),id=u.searchParams.get('id');
    if(st)rows=rows.filter(x=>x.store===st.slice(3));
    if(id&&id.startsWith('eq.'))rows=rows.filter(x=>x.id===id.slice(3));
    if(id&&id.startsWith('in.('))rows=rows.filter(x=>JSON.parse('['+id.slice(4,-1)+']').includes(x.id));
    rows.sort((a,b)=>a.synced_at<b.synced_at?-1:1);return J(200,rows)}
  if(path.startsWith('/storage/v1/object/files/')&&m==='POST'){const key=path.slice('/storage/v1/object/files/'.length);
    if(FAIL.upload.has(key))return J(413,{error:'Payload too large'});FILES.set(key,r.postData()||'x');return J(200,{Key:key})}
  if(path==='/storage/v1/object/files'&&m==='DELETE'){for(const k of JSON.parse(r.postData()).prefixes)FILES.delete(k);return J(200,[])}
  if(path.startsWith('/storage/v1/object/authenticated/files/')){const key=path.slice('/storage/v1/object/authenticated/files/'.length);
    if(FAIL.download.has(key)||!FILES.has(key))return J(400,{error:'not found'});return r.respond({status:200,headers:hd,contentType:'text/plain',body:FILES.get(key)})}
  return J(404,{})}
let FAKE_SERVER_SKEW=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(name,cond,extra='')=>console.log((cond?'PASS ':'FAIL ')+name+(extra?'  ['+extra+']':''));
(async()=>{
  const b=await puppeteer.launch({executablePath:process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  const p=await (await b.createBrowserContext()).newPage();await p.setViewport({width:390,height:844});
  await p.evaluateOnNewDocument(()=>{Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
  await p.setRequestInterception(true);p.on('request',r=>r.url().startsWith('https://demo.supabase.co')?handle(r):r.continue());
  p.on('pageerror',e=>console.log('  PAGE ERROR',e.message));p.on('dialog',d=>d.accept());
  await p.goto('http://127.0.0.1:8766/index.html',{waitUntil:'networkidle0'});
  await p.type('#lgEmail','alice@x.com');await p.type('#lgPass','secret1');await p.click('#lgBtn');await sleep(1500);
  await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}clearTimeout(syncTimer);
    for(let i=0;i<20;i++)await put('students',{id:'g'+i,name:'Girl '+i});await put('students',{id:'bad',name:'BAD'});clearTimeout(syncTimer)});
  const r=await p.evaluate(async()=>{await syncNow();return {st:syncState.status,err:syncState.error,det:syncState.detail,pend:pendingOps.size}});
  ok('one refused change: the other 20 still upload',[...Array(20)].every((_,i)=>DB.has('alice|students|g'+i))&&!DB.has('alice|students|bad'));
  ok('the stuck one stays waiting and is named',r.pend===1&&/refused 1 change \(girl “BAD”\)/.test(r.err),r.err);
  ok('the exact reason is kept for Claude',/students\/bad: 400 .*invalid input syntax/.test(r.det||''),(r.det||'').slice(0,90));
  await p.evaluate(()=>go({tab:'today',page:'cloud'}));await sleep(300);
  ok('Cloud sync page shows "Details for Claude"',/Details for Claude: students\/bad/.test(await p.$eval('#main',e=>e.innerText)));
  await p.screenshot({path:__dirname+'/t_stuck.png'});
  await p.evaluate(async()=>{const s=stu('bad');s.name='Fixed';await put('students',s)});
  const r2=await p.evaluate(async()=>{await syncNow();return {st:syncState.status,pend:pendingOps.size}});
  ok('once fixed, it uploads and the problem clears',r2.st==='ok'&&r2.pend===0&&DB.has('alice|students|bad'));
  // the real bug: invisible NUL character / broken emoji in text saved by an older version
  await p.evaluate(async()=>{const bad={id:'nul',name:'Shira\u0000 Levi',notes:'hi \uD83D'};D.students.push(bad);queueOp('students','nul','put',nowMs());clearTimeout(syncTimer)});
  const r3=await p.evaluate(async()=>{await syncNow();return {st:syncState.status,pend:pendingOps.size,err:syncState.error}});
  const up=DB.get('alice|students|nul');
  ok('text with the invisible NUL character / broken emoji now uploads (cleaned)',r3.st==='ok'&&r3.pend===0&&up&&up.data.name==='Shira Levi'&&up.data.notes==='hi \uFFFD',r3.err+' '+(up&&JSON.stringify(up.data)));
  await p.evaluate(async()=>{await put('todos',{id:'tt',text:'call\u0000 mom',due:'',done:false,created:1})});
  ok('new text is cleaned when saved on the phone',await p.evaluate(()=>D.todos.find(t=>t.id==='tt').text==='call mom'));
  await b.close()})().catch(e=>{console.error(e);process.exit(1)});
