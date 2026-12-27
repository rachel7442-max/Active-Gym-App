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
  if(path==='/rest/v1/records'&&m==='POST'){const body=r.postData();
    if(/\\u0000/.test(body))return J(400,{code:'22P05',message:'unsupported Unicode escape sequence'});
    if(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f][0-9a-f]{2})/i.test(body)||/(?<!\\ud[89ab][0-9a-f]{2})\\ud[c-f][0-9a-f]{2}/i.test(body))return J(400,{code:'22P02',message:'Unicode low surrogate must follow a high surrogate'});
    let rows;try{rows=JSON.parse(body)}catch(e){return J(400,{code:'PGRST102',message:'Empty or invalid json'})}
    const keys=JSON.stringify(Object.keys(rows[0]||{}).sort());
    for(const x of rows){if(JSON.stringify(Object.keys(x).sort())!==keys)return J(400,{code:'PGRST102',message:'All object keys must match'});
      if(x.id==null||x.store==null||x.updated==null)return J(400,{code:'23502',message:'null value violates not-null constraint'});
      if(typeof x.updated!=='number'||!Number.isInteger(x.updated))return J(400,{code:'22P02',message:'invalid input syntax for type bigint'});
      if(typeof x.deleted!=='boolean')return J(400,{code:'22P02',message:'invalid input syntax for type boolean'});
      if(typeof x.id!=='string'&&typeof x.id!=='number')return J(400,{code:'22P02',message:'invalid text'});
      x.id=String(x.id)}
    const out=[];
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
    if(u.searchParams.get('deleted')==='is.false')rows=rows.filter(x=>!x.deleted);
    rows.sort((a,b)=>a.synced_at<b.synced_at?-1:1);
    const off=+(u.searchParams.get('offset')||0),lim=+(u.searchParams.get('limit')||1e9);rows=rows.slice(off,off+lim);
    return J(200,rows)}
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
  const errs=[];p.on('pageerror',e=>{errs.push(e.message);console.log('  PAGE ERROR',e.message)});p.on('dialog',d=>d.accept());
  await p.goto('http://127.0.0.1:8766/index.html',{waitUntil:'networkidle0'});
  await p.type('#lgEmail','alice@x.com');await p.type('#lgPass','secret1');await p.click('#lgBtn');await sleep(1500);
  await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}});

  // ---------- 4. break it on purpose: 2000 messy records saved the "old" way (no cleaning), plus broken queue entries
  const fuzz=await p.evaluate(async()=>{
    let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647,pickOne=a=>a[Math.floor(rnd()*a.length)];
    const weird=['ok','Noa','שירה לוי','emoji 🤸‍♀️','\u0000','a\u0000b','\uD83D','\uDE00x','x\uD83D\uD83D','\u200f\u202e','"quotes"',"it's",'back\\slash','new\nline','tab\t','\u0001\u001f','x'.repeat(50000),'','  '];
    const vals=()=>pickOne([()=>pickOne(weird),()=>NaN,()=>Infinity,()=>-Infinity,()=>-0,()=>1e308,()=>undefined,()=>null,()=>true,()=>new Date('nope'),()=>new Date(0),()=>[pickOne(weird),NaN,[undefined]],()=>({[pickOne(weird)]:pickOne(weird),n:NaN,deep:{a:[1,2,{b:pickOne(weird)}]}}),()=>12345678901234567890n])();
    const stores=['students','teachers','classes','att','pay','tpay','todos','plans'];let n=0;
    for(let i=0;i<2000;i++){const st=pickOne(stores),id=pickOne([()=>'f'+i,()=>'f'+i+'|"q"',()=>'f '+i+' sp\u0000',()=>'f'+i+'\uD83D'])();
      const o={id,name:vals(),notes:vals(),phone:vals(),extra:vals(),classIds:[vals(),vals()],present:[vals()],_u:pickOne([NaN,undefined,1.5,-3,'abc',Date.now()])};
      for(const k of Object.keys(o))if(o[k]===undefined)delete o[k];o.id=id;
      await new Promise(r=>{const t=db.transaction(st,'readwrite');t.objectStore(st).put(o);t.oncomplete=r;t.onerror=r});   // saved the old way, without cleaning
      D[st].push(o);pendingOps.set(st+'|'+id,{id:st+'|'+id,store:st,recId:id,op:'put',t:pickOne([NaN,undefined,1.5,'x',-1,Date.now()])});n++}
    clearTimeout(syncTimer);
    for(let k=0;k<6&&pendingOps.size;k++)await syncNow();
    const left=[...pendingOps.values()].slice(0,3).map(o=>o.id.slice(0,40));
    return {left,n,pend:pendingOps.size,st:syncState.status,err:syncState.error,det:(syncState.detail||'').slice(0,200)}});
  const stored=[...DB.keys()].filter(k=>k.startsWith('alice|')&&/\|f ?\d/.test(k)).length;
  const dirty=[...DB.values()].some(x=>/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(JSON.stringify(x.data)+x.id));
  ok('break-it test: 2000 messy records all reach the cloud, nothing stuck',fuzz.pend===0&&fuzz.st==='ok'&&stored>=1990,`stored ${stored} · waiting ${fuzz.pend} · ${fuzz.err} ${fuzz.det} ${JSON.stringify(fuzz.left)}`);
  ok('…and nothing the cloud refuses was stored',!dirty);

  // ---------- 2. phone and cloud match check
  await p.evaluate(async()=>{await put('students',{id:'m1',name:'Match One'});await put('students',{id:'m2',name:'Match Two'});await syncNow()});
  DB.delete('alice|students|m1');                                                      // the cloud lost one
  DB.set('alice|students|m3',{user_id:'alice',store:'students',id:'m3',data:{name:'Only In Cloud'},updated:Date.now(),deleted:false,synced_at:'2000-01-01T00:00:00Z'});   // the phone never got one
  await p.evaluate(async()=>{await checkMatch(true);await new Promise(r=>setTimeout(r,800));await syncNow()});
  ok('match check re-sends what the cloud is missing',DB.has('alice|students|m1'));
  ok('match check downloads what the phone is missing',await p.evaluate(()=>!!stu('m3')));
  await p.evaluate(async()=>{await checkMatch(true)});
  const ml=await p.evaluate(()=>matchLine());ok('after fixing, phone and cloud match',/✓ Phone and cloud match/.test(ml),ml);
  await p.evaluate(()=>go({tab:'today',page:'cloud'}));await sleep(300);
  ok('Cloud sync page shows the match line and a Check button',/Phone and cloud match/.test(await p.$eval('#main',e=>e.innerText))&&/Check phone and cloud match/.test(await p.$eval('#main',e=>e.innerText)));

  // ---------- 3. warning when changes have waited over a day
  await p.evaluate(()=>{pendingOps.set('students|old',{id:'students|old',store:'students',recId:'old',op:'put',t:nowMs()-2*864e5});setTab('today')});await sleep(300);
  ok('main page warns when changes have waited over a day',/haven't reached the cloud since/.test(await p.$eval('#main',e=>e.innerText)));
  await p.evaluate(()=>{pendingOps.delete('students|old')});

  // ---------- mini calendar
  await p.evaluate(()=>editStudent('m2'));await sleep(400);
  await p.$eval('#sheet-body .datebtn',b=>b.click());await sleep(200);
  await p.select('#dpY','2016');await sleep(100);await p.select('#dpM','2');await sleep(100);
  await p.$eval('#dp button[data-v="2016-03-26"]',b=>b.click());await sleep(200);
  ok('calendar: birthday picked by year, month and day',await p.$eval('#sBirth',e=>e.value)==='2016-03-26'&&/26 March 2016/.test(await p.$eval('#sheet-body .datebtn',e=>e.textContent)));
  await p.evaluate(()=>saveStudent('m2'));await sleep(300);
  ok('…and it is saved',await p.evaluate(()=>stu('m2').birthday==='2016-03-26'));
  await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}setTab('todo')});await sleep(300);
  await p.evaluate(()=>[...document.querySelectorAll('.composer .when label')].pop().click());await sleep(200);
  const tomorrow2=await p.evaluate(()=>addDays(today(),2));
  await p.evaluate(v=>{const b=document.querySelector(`#dp button[data-v="${v}"]`);if(b)b.click();else{document.querySelector('#dp .nav[data-a="1"]').click();document.querySelector(`#dp button[data-v="${v}"]`).click()}},tomorrow2);await sleep(300);
  ok('calendar: to-do date',await p.evaluate(()=>ui.todoDue)===tomorrow2);
  const n=await p.evaluate(()=>document.querySelectorAll('input[type="date"]').length);
  ok('no old-style date boxes left on screen',n===0);
  ok('no page errors',errs.length===0,errs.join(' | ').slice(0,200));
  await p.evaluate(()=>{editStudent('m2')});await sleep(300);await p.$eval('#sheet-body .datebtn',b=>b.click());await sleep(200);await p.screenshot({path:__dirname+'/t_cal.png'});
  await b.close()})().catch(e=>{console.error(e);process.exit(1)});
