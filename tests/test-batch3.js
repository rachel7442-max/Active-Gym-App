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
  async function newPhone(init){const ctx=await b.createBrowserContext();const p=await ctx.newPage();await p.setViewport({width:390,height:844});
    await p.evaluateOnNewDocument(init||(()=>{}));
    await p.evaluateOnNewDocument(()=>{Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},controller:null,getRegistration:()=>Promise.resolve(null)})})});
    await p.setRequestInterception(true);p.on('request',r=>r.url().startsWith('https://demo.supabase.co')?handle(r):r.continue());
    p.errors=[];p.on('pageerror',e=>{p.errors.push(e.message);console.log('  PAGE ERROR',e.message)});
    p.on('console',m=>{if(/Content Security Policy|Refused/i.test(m.text()))p.errors.push(m.text())});
    p.dialogs=[];p.on('dialog',d=>{p.dialogs.push(d.message());d.accept()});return p}
  const URLb='http://127.0.0.1:8766/index.html';
  const login=async(p,email)=>{await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}localStorage.removeItem('ag_skipLogin');render()});await p.type('#lgEmail',email);await p.type('#lgPass','secret1');await p.click('#lgBtn');await sleep(1500);await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}})};
  const sync=p=>p.evaluate(async()=>{await syncNow();return {st:syncState.status,err:syncState.error,pend:pendingOps.size}});

  // ---- version + updated note
  const VER=+require('fs').readFileSync(__dirname+'/app/sw.js','utf8').match(/active-gym-v(\d+)/)[1];
  let p=await newPhone(()=>localStorage.setItem('ag_ver','1'));await p.goto(URLb,{waitUntil:'networkidle0'});await sleep(1200);
  const toastTxt=await p.evaluate(()=>[...document.querySelectorAll('.toast')].map(t=>t.textContent).join('|'));
  ok('"App updated" note after an update',toastTxt.includes('App updated · version '+VER),toastTxt);
  const swv=require('fs').readFileSync(__dirname+'/app/sw.js','utf8').match(/active-gym-v(\d+)/)[1];
  ok('version in app matches sw.js',await p.evaluate(()=>APP_VERSION)===+swv,swv);
  await login(p,'alice@x.com');
  await p.evaluate(()=>go({tab:'today',page:'more'}));await sleep(300);
  ok('version shown in the menu',(await p.$eval('#main',e=>e.innerText)).includes('App version '+VER));

  // ---- set up data
  await p.evaluate(async()=>{await put('teachers',{id:'t1',name:'Dana',rate:100});await put('classes',{id:'c1',name:'Beginners',location:LOCS[0],day:4,start:'16:00',end:'17:00',teacherId:'t1',since:'2026-01-01'});
    for(const [id,n] of [['g1','Noa'],['g2','Maya'],['g3','Lia']]){const s={id,name:n};setClasses(s,['c1']);await put('students',s)}
    await put('pay',{id:'g1|2026-12',studentId:'g1',month:'2026-12',amount:200});initLocs()});
  await sync(p);

  // ---- attendance merged from two phones
  const p2=await newPhone();await p2.goto(URLb,{waitUntil:'networkidle0'});await login(p2,'alice@x.com');await sync(p2);
  const D8='2026-12-24';
  await p.evaluate(async d=>{await togglePresent('c1',d,'g1');clearTimeout(syncTimer)},D8);
  await p2.evaluate(async d=>{await togglePresent('c1',d,'g2');clearTimeout(syncTimer)},D8);
  await sync(p);await sync(p2);await sync(p);
  const pres=async q=>q.evaluate(d=>(attOf('c1',d)?.present||[]).slice().sort().join(','),D8);
  const cloud=()=>(DB.get('alice|att|c1|'+D8)?.data.present||[]).slice().sort().join(',');
  ok('attendance from two phones: both girls kept everywhere',cloud()==='g1,g2'&&await pres(p)==='g1,g2'&&await pres(p2)==='g1,g2',`cloud ${cloud()} · p1 ${await pres(p)} · p2 ${await pres(p2)}`);
  await p2.evaluate(async d=>{await togglePresent('c1',d,'g1');clearTimeout(syncTimer)},D8);   // phone 2 unticks Noa
  await sleep(20);await p.evaluate(async d=>{await togglePresent('c1',d,'g3');clearTimeout(syncTimer)},D8);   // phone 1 ticks Lia
  await sync(p2);await sync(p);await sync(p2);
  ok('an untick on one phone and a tick on the other both count',cloud()==='g2,g3'&&await pres(p)==='g2,g3'&&await pres(p2)==='g2,g3',`cloud ${cloud()} · p1 ${await pres(p)} · p2 ${await pres(p2)}`);

  // ---- undo delete girl
  p.dialogs=[];await p.evaluate(async()=>{await delStudent('g1')});await sleep(300);await sync(p);
  const gone=DB.get('alice|students|g1').deleted&&DB.get('alice|pay|g1|2026-12').deleted;
  const btn=await p.$('.toast.undo button');ok('"Girl deleted" offers Undo',!!btn&&gone);
  await btn.click();await sleep(600);await sync(p);
  ok('Undo brings back the girl and her payment, also in the cloud',await p.evaluate(()=>!!stu('g1')&&!!payOf('g1','2026-12'))&&!DB.get('alice|students|g1').deleted&&!DB.get('alice|pay|g1|2026-12').deleted);
  // undo delete doc -> file uploaded again
  await p.evaluate(async()=>{await put('docs',{id:'dd',name:'w.pdf',blob:new Blob(['W']),category:'Other',added:1})});await sync(p);
  await p.evaluate(async()=>{await delDoc('dd')});await sleep(200);await sync(p);await sleep(300);const fileGone=!FILES.has('alice/docs/dd');
  await p.$eval('.toast.undo button',b=>b.click());await sleep(500);await sync(p);
  ok('Undo for a file uploads it again',fileGone&&FILES.has('alice/docs/dd')&&!DB.get('alice|docs|dd').deleted);
  // undo delete class
  await p.evaluate(async()=>{await finishDelClass('c1',[])});await sleep(300);
  await p.$eval('.toast.undo button',b=>b.click());await sleep(500);
  ok('Undo for a class puts it and its girls back',await p.evaluate(()=>!!cls('c1')&&studentsOf('c1').length===3));

  // ---- backup reminder
  const rem=async days=>p.evaluate(dd=>{S().lastBackup=Date.now()-dd*864e5;syncState.last=Date.now();return getReminders().some(r=>r.type==='backup')},days);
  ok('backup reminder: not after 10 days when synced',!(await rem(10)));
  ok('backup reminder: yes after 31 days when synced',await rem(31));

  // ---- plain messages
  const pm=await p.evaluate(()=>[plainError(new Error('500 {"x":1}')),plainError(new Error('401 jwt expired')),plainError(new Error('Failed to fetch')),plainError(new Error('400 {"code":"PGRST"}'))]);
  ok('plain-language messages',!pm.some(x=>/\{|PGRST|jwt/.test(x)),pm.join(' / ').slice(0,160));

  // ---- language switch
  await p.evaluate(()=>{localStorage.removeItem('ag_dictLang');setTab('todo')});await sleep(200);
  const l1=await p.$eval('.lang',e=>e.textContent);await p.$eval('.lang',e=>e.click());await sleep(200);const l2=await p.$eval('.lang',e=>e.textContent);
  ok('language switch for Speak',l1!==l2&&[l1,l2].includes('עב')&&[l1,l2].includes('EN'),l1+' → '+l2);

  // ---- safety layer: no blocked resources, no errors
  ok('safety layer (CSP) blocks nothing the app needs',p.errors.length===0&&p2.errors.length===0,p.errors.concat(p2.errors).join(' | ').slice(0,200));
  await b.close()})().catch(e=>{console.error(e);process.exit(1)});
