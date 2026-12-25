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
    const st=u.searchParams.get('store'),id=u.searchParams.get('id');if(st)rows=rows.filter(x=>x.store===st.slice(3)&&x.id===id.slice(3));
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
  async function newPhone(init){const p=await (await b.createBrowserContext()).newPage();await p.setViewport({width:390,height:844});
    await p.evaluateOnNewDocument(init||(()=>{}));
    await p.evaluateOnNewDocument(()=>{Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
    await p.setRequestInterception(true);p.on('request',r=>r.url().startsWith('https://demo.supabase.co')?handle(r):r.continue());
    p.on('pageerror',e=>console.log('  PAGE ERROR',e.message));p.on('dialog',d=>{p.lastDialog=d.message();d.accept()});
    return p}
  const URLb='http://127.0.0.1:8766/index.html';
  const login=async(p,email)=>{await p.evaluate(()=>{localStorage.removeItem('ag_skipLogin');render()});await p.type('#lgEmail',email);await p.type('#lgPass','secret1');await p.click('#lgBtn');await sleep(1500)};
  const sync=p=>p.evaluate(async()=>{await syncNow();return {st:syncState.status,err:syncState.error,pend:pendingOps.size}});

  // ===== A: phone 1, local data first, then sign up through the confirmation link (#5)
  let p=await newPhone(()=>localStorage.setItem('ag_skipLogin','1'));
  await p.goto(URLb,{waitUntil:'networkidle0'});
  await p.evaluate(async()=>{await put('students',{id:'g1',name:'Noa'});});
  await p.goto(URLb+'#access_token='+jwt('alice','alice@x.com')+'&refresh_token=R&expires_in=3600&type=signup',{waitUntil:'networkidle0'});await sleep(2500);
  ok('#5 signup link uploads data already on the phone',DB.has('alice|students|g1'));

  // ===== #8 half-typed to-do survives switching apps
  await p.evaluate(()=>setTab('todo'));await sleep(200);
  await p.type('#todoText','Call Noa mom');await p.evaluate(()=>{document.activeElement.blur();Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});await sleep(300);
  ok('#8 to-do text kept after coming back',await p.$eval('#todoText',e=>e.value)==='Call Noa mom');

  // ===== #1 big file refused, #2 failed upload doesn't block, #7 deleted file removed
  await p.evaluate(()=>setTab('today'));
  await p.evaluate(async()=>{const big=new File([new Uint8Array(51*1024*1024)],'huge.mp4');await addDocs([big])});
  ok('#1 file over 50 MB refused',(p.lastDialog||'').includes('Too big')&&await p.evaluate(()=>D.docs.length===0));
  await p.evaluate(async()=>{await put('docs',{id:'d1',name:'a.pdf',blob:new Blob(['AAA']),category:'Other',added:1});await put('docs',{id:'d2',name:'b.pdf',blob:new Blob(['BBB']),category:'Other',added:2})});
  FAIL.upload.add('alice/docs/d1');
  await p.evaluate(async()=>{await put('students',{id:'g2',name:'Maya'})});
  let r=await sync(p);
  ok('#2 one failing file: other changes still upload',DB.has('alice|students|g2')&&DB.has('alice|docs|d2')&&FILES.has('alice/docs/d2'),'g2 '+DB.has('alice|students|g2'));
  ok('#2 failing file stays queued with a clear message',r.st==='error'&&r.pend===1&&/a\.pdf.*too big/.test(r.err),r.err.slice(0,90));
  FAIL.upload.clear();r=await sync(p);ok('#2 retry works once possible',r.st==='ok'&&FILES.has('alice/docs/d1'));
  await p.evaluate(async()=>{await del('docs','d2')});await sync(p);await sleep(300);
  ok('#7 deleted document removed from cloud storage',!FILES.has('alice/docs/d2')&&FILES.has('alice/docs/d1'));
  await p.evaluate(async()=>{await put('todos',{id:'t1',text:'v',audio:new Blob(['VOICE']),done:false,created:1})});await sync(p);
  const had=FILES.has('alice/todos/t1');
  await p.evaluate(async()=>{const x=D.todos.find(t=>t.id==='t1');x.audio=null;await put('todos',x)});await sync(p);await sleep(300);
  ok('#7 removed voice note deleted from storage',had&&!FILES.has('alice/todos/t1'));

  // ===== #3 phone 2: a file fails to download -> no crash, retried later
  FAIL.download.add('alice/docs/d1');
  const p2=await newPhone();await p2.goto(URLb,{waitUntil:'networkidle0'});await login(p2,'alice@x.com');await sleep(1000);
  await p2.evaluate(()=>go({tab:'today',page:'docs'}));await sleep(300);
  const txt=await p2.$eval('#main',e=>e.innerText);
  ok('#3 docs page works while a file is missing',/a\.pdf/.test(txt)&&/still downloading/.test(txt));
  FAIL.download.clear();await sync(p2);await p2.evaluate(()=>render());await sleep(200);
  ok('#3 missing file downloads on next sync',await p2.evaluate(()=>D.docs.find(d=>d.id==='d1').blob instanceof Blob&&!D.docs.find(d=>d.id==='d1')._needKey)&&!/still downloading/.test(await p2.$eval('#main',e=>e.innerText)));

  // ===== #6 wrong clock: phone 3 is 10 minutes fast; phone 2 edits later must still win, and all agree
  FAKE_SERVER_SKEW=0;
  const p3=await newPhone(()=>{const off=10*60e3,N=Date.now;Date.now=()=>N()+off;});await p3.goto(URLb,{waitUntil:'networkidle0'});
  await p3.evaluate(()=>{localStorage.removeItem('ag_clockAt')});await login(p3,'alice@x.com');await sleep(800);
  ok('#6 fast phone learns its clock is off',Math.abs(await p3.evaluate(()=>clockOff)+600000)<5000,String(await p3.evaluate(()=>clockOff)));
  await p3.evaluate(async()=>{const g=D.students.find(s=>s.id==='g1');g.phone='111';await put('students',g)});await sync(p3);
  await sleep(50);
  await p2.evaluate(async()=>{const g=D.students.find(s=>s.id==='g1');g.phone='222';await put('students',g)});await sync(p2);
  await sync(p3);
  ok('#6 later edit wins even next to a fast phone',DB.get('alice|students|g1').data.phone==='222'&&await p3.evaluate(()=>D.students.find(s=>s.id==='g1').phone)==='222');
  // refused write converges: force a stale write
  await p2.evaluate(async()=>{const g=D.students.find(s=>s.id==='g1');g.phone='OLD';g._u=1;queueOp('students','g1','put',1);await put('students',g,true)});
  r=await sync(p2);
  ok('#6 refused write: phone takes the cloud version, nothing stuck',r.pend===0&&await p2.evaluate(()=>D.students.find(s=>s.id==='g1').phone)==='222');

  // ===== #4 email link while the user lookup fails
  FAIL.user=true;
  const p4=await newPhone(()=>localStorage.setItem('ag_skipLogin','1'));await p4.goto(URLb,{waitUntil:'networkidle0'});
  await p4.goto(URLb+'#access_token='+jwt('alice','alice@x.com')+'&refresh_token=R&expires_in=3600&type=signup',{waitUntil:'networkidle0'});await sleep(1500);
  ok('#4 sign-in from link still knows the account',await p4.evaluate(()=>session?.user?.id)==='alice');
  FAIL.user=false;

  // ===== review #1: phone 1 signs out, a different account signs in
  const before=[...DB.keys()].filter(k=>k.startsWith('bob|')).length;
  p.lastDialog='';
  await p.evaluate(()=>{saveSession(null);render()});await login(p,'bob@x.com');await sleep(1500);
  const bobRows=[...DB.keys()].filter(k=>k.startsWith('bob|'));
  ok('#1 other account warned, its data removed from phone, not copied',/different account/.test(p.lastDialog)&&bobRows.length===before&&await p.evaluate(()=>D.students.length)===0,'bob rows '+bobRows.length);
  ok('#1 alice data still safe in cloud',DB.has('alice|students|g1')&&DB.has('alice|students|g2'));
  await b.close()})().catch(e=>{console.error(e);process.exit(1)});
