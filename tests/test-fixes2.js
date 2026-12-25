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
  async function newPhone(init){const ctx=await b.createBrowserContext();const p=await ctx.newPage();await p.setViewport({width:390,height:844});
    await p.evaluateOnNewDocument(init||(()=>{}));
    await p.evaluateOnNewDocument(()=>{Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
    await p.setRequestInterception(true);p.on('request',r=>r.url().startsWith('https://demo.supabase.co')?handle(r):r.continue());
    p.on('pageerror',e=>console.log('  PAGE ERROR',e.message));p.dialogs=[];p.on('dialog',d=>{p.dialogs.push(d.message());d.accept()});
    return p}
  const URLb='http://127.0.0.1:8766/index.html';
  const login=async(p,email)=>{await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}localStorage.removeItem('ag_skipLogin');render()});await p.type('#lgEmail',email);await p.type('#lgPass','secret1');await p.click('#lgBtn');await sleep(1500)};
  const sync=p=>p.evaluate(async()=>{await syncNow();return {st:syncState.status,err:syncState.error,pend:pendingOps.size}});
  const bobRows=()=>[...DB.keys()].filter(k=>k.startsWith('bob|')).length;

  let p=await newPhone();await p.goto(URLb,{waitUntil:'networkidle0'});await login(p,'alice@x.com');
  await p.evaluate(async()=>{await put('students',{id:'a1',name:'Noa'});await put('students',{id:'a2',name:'Maya'})});await sync(p);
  // #1 password reset for another account: no sync until the account check
  await p.evaluate(async()=>{await put('students',{id:'a3',name:'Pending'});clearTimeout(syncTimer);
    keepSession({access_token:'TOK_bob',refresh_token:'R',expires_in:3600,user:{id:'bob',email:'bob@x.com'}});ui.newPass=true;render()});
  await p.evaluate(async()=>{await syncNow()});await sleep(300);
  ok('#1 nothing synced into the other account while on the new-password screen',bobRows()===0&&!DB.has('bob|students|a3'));
  p.dialogs=[];await p.reload({waitUntil:'networkidle0'});await sleep(1500);   // app closed and opened again
  ok('#1 reopening runs the account check first',p.dialogs.some(d=>/different account/.test(d))&&bobRows()===0,p.dialogs.join(' | ').slice(0,120));
  ok('#3 un-uploaded change is mentioned honestly + backup made',p.dialogs.some(d=>/never uploaded/.test(d)),'');
  // #2 back to alice: everything downloads again
  await p.evaluate(()=>{saveSession(null);render()});p.dialogs=[];await login(p,'alice@x.com');await sleep(1000);
  const names=await p.evaluate(()=>D.students.map(s=>s.name).sort().join(','));
  ok('#2 switching back: all of the account\'s data comes back',names==='Maya,Noa',names);

  // #4 reminder button inside a pop-up
  await p.evaluate(()=>{openSheet('<h3>x</h3>');go({tab:'today',page:'payments',month:'2026-11'})});await sleep(400);
  ok('#4 reminder in pop-up closes it and opens the page',await p.evaluate(()=>!sheetOpen&&view.page==='payments'&&!document.querySelector('#sheet').classList.contains('open')));

  // #5 recording survives a pop-up
  await p.evaluate(async()=>{setTab('todo');window._stopped=0;rec={state:'recording',stop(){window._stopped++}};openSheet('<h3>x</h3>')});await sleep(200);
  await p.evaluate(()=>closeSheet());await sleep(300);
  ok('#5 closing a pop-up keeps the recording going',await p.evaluate(()=>window._stopped===0));
  await p.evaluate(()=>{rec=null});

  // #7 double tap
  await p.evaluate(async()=>{setTab('todo');await new Promise(r=>setTimeout(r,100));$('#todoText').value='Buy mats';const n=D.todos.length;await Promise.all([addTodo(),addTodo()]);window._added=D.todos.length-n});
  ok('#7 double tap adds only one',await p.evaluate(()=>window._added)===1);

  // #6 backup/restore re-uploads files
  await p.evaluate(async()=>{setTab('today');await put('docs',{id:'dd',name:'w.pdf',blob:new Blob(['WAIVER']),category:'Other',added:1})});await sync(p);
  const hadFile=FILES.has('alice/docs/dd');
  const backup=await p.evaluate(async()=>{let out;const d=window.download;window.download=(n,c)=>{out=c};await backupAll();window.download=d;return out});
  ok('#6 backup has no internal markers',hadFile&&!/"_fk"|"_u"/.test(backup));
  FILES.delete('alice/docs/dd');   // file gone from the cloud
  await p.evaluate(async(bk)=>{await restore(new File([bk],'b.json'))},backup);await sleep(2500);await sync(p);
  ok('#6 after restore the file is uploaded again',FILES.has('alice/docs/dd'));
  ok('#6 restored data intact',await p.evaluate(()=>D.students.length===2&&D.docs.length===1));

  // #8 csv
  const c=await p.evaluate(()=>csv([['=HYPERLINK("x")','+972 54-123 4567','@SUM(1)','-5','Noa']]));
  ok('#8 formulas neutralised, phones untouched',c.includes(`"'=HYPERLINK(""x"")"`)&&c.includes(',+972 54-123 4567,')&&c.includes("'@SUM(1)")&&c.includes(',-5,'),c);

  // locations icon
  await p.evaluate(()=>go({tab:'today',page:'more'}));await sleep(300);await p.screenshot({path:__dirname+'/t_more.png'});
  await b.close()})().catch(e=>{console.error(e);process.exit(1)});
