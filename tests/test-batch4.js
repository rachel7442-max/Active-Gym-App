// "Didn't come", Excel files with a wrong name, cleaning unreadable entries, and the texts for the Android notifications
const puppeteer=require('puppeteer-core');const fs=require('fs');const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(n,c,x='')=>console.log((c?'PASS ':'FAIL ')+n+(x?'  ['+x+']':''));
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const p=await b.newPage();await p.setViewport({width:360,height:780});const errs=[],dialogs=[];
await p.evaluateOnNewDocument(()=>{localStorage.setItem('ag_skipLogin','1');window.SENT=[];window.ALLOWED=false;
  window.AGNative={notifSet:j=>SENT.push(JSON.parse(j)),notifAllowed:()=>ALLOWED,notifAsk:()=>{ALLOWED=true;agNotif(true)},notifTest(){},dictAvailable:()=>false,version:()=>'1.1'};
  Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>{dialogs.push(d.message());d.accept()});
await p.goto('http://127.0.0.1:8766/index.html',{waitUntil:'networkidle0'});await sleep(900);
const close=()=>p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}});await close();
const d=await p.evaluate(async()=>{const t=today();await put('classes',{id:'c1',name:'Beginners',location:PAY_LOCS[0]||LOCS[0],day:parse(t).getDay(),start:'16:00',end:'17:00',teacherId:'',since:t});
  for(const [id,n] of [['g1','Noa'],['g2','Maya Rosenberg-Cohen'],['g3','Lia']]){const s={id,name:n};setClasses(s,['c1']);await put('students',s)}openAtt('c1',t);return t});await sleep(300);
const st=()=>p.evaluate(t=>({pres:(attOf('c1',t)?.present||[]).join(),abs:absentOf(attOf('c1',t)).join(),txt:document.querySelector('#main').innerText}),d);
const tap=i=>p.evaluate(i=>document.querySelectorAll('.nocame')[i].click(),i),row=i=>p.evaluate(i=>document.querySelectorAll('.att')[i].click(),i);
await tap(1);await sleep(100);let s=await st();ok('"Didn\'t come" marks only that girl',s.abs==='g3'||s.abs==='g2',s.abs);const who=s.abs;
ok('count is shown',/1 didn't come/i.test(s.txt));
await row(1);await sleep(100);s=await st();ok('tapping the girl changes her to came',s.pres===who&&s.abs==='');
await tap(1);await sleep(100);s=await st();ok('and back to didn\'t come',s.pres===''&&s.abs===who);
ok('two phones: didn\'t come survives merging',await p.evaluate((t,w)=>{const a=attOf('c1',t),m=mergeAtt({marks:{[w]:[1,1]}},a);return absentOf(m).join()===w&&!m.present.length},d,who));
await row(0);await sleep(200);await p.screenshot({path:'t_didntcome.png'});
ok('nothing sticks out sideways',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.att')].every(r=>r.scrollWidth<=r.clientWidth+1)));
ok('a long name doesn\'t run into the button or the payment',await p.evaluate(()=>[...document.querySelectorAll('.att')].every(r=>{const g=document.createRange();g.selectNodeContents(r.querySelector('.t'));const n=g.getBoundingClientRect(),b=r.querySelector('.nocame').getBoundingClientRect(),x=r.lastElementChild.getBoundingClientRect();return n.bottom<=b.top+1&&n.right<=x.left+1})));
await tap(1);await sleep(100);s=await st();ok('tapping again clears the mark',s.abs==='');

const xl=fs.readFileSync(__dirname+'/import_test.xlsx').toString('base64');
const imp=(name,b64)=>p.evaluate(async(n,x)=>{pendingImport=null;await importFile(new File([Uint8Array.from(atob(x),c=>c.charCodeAt(0))],n));await new Promise(r=>setTimeout(r,300));return pendingImport?pendingImport.girls.map(g=>g.name):null},name,b64);
const good=await imp('girls.xlsx',xl);await close();
for(const n of ['girls','girls.xls','girls.csv','document:1234']){const g=await imp(n,xl);await close();ok(`Excel file named "${n}" is read properly`,!!g&&g.join()===good.join(),String(g).slice(0,60))}
let g=await imp('h.csv',Buffer.from([0xF9,0xED,0x0A,0xF0,0xE5,0xF2,0xE4]).toString('base64'));await close();ok('Hebrew CSV from older Excel',!!g&&g[0]==='נועה',String(g));
g=await imp('u.csv',Buffer.from('name\nנועה').toString('base64'));await close();ok('normal CSV still works',!!g&&g[0]==='נועה');
for(const [n,x] of [['a.xls',[0xD0,0xCF,0x11,0xE0,1,2]],['a.pdf',[...Buffer.from('%PDF-1.4 x')]],['a.jpg',[0xFF,0xD8,0xFF,0xE0,0,1]]]){dialogs.length=0;g=await imp(n,Buffer.from(x).toString('base64'));ok(n+' is refused with a message',g===null&&/Could not read/.test(dialogs[0]||''),(dialogs[0]||'').split('\n')[0])}

await p.evaluate(async()=>{for(const [i,n] of ['\uFFFDn\uFFFD','K9\uFFFD'].entries())await put('students',{id:'bad'+i,name:n,classIds:[]});await put('students',{id:'real',name:'Tamar',classIds:[]});ui.peopleSub='inactive';setTab('people');render()});await sleep(200);
await p.screenshot({path:'t_unreadable.png'});await p.evaluate(()=>delUnreadable());await sleep(300);
ok('clean-up deletes only the unreadable entries',await p.evaluate(()=>!stu('bad0')&&!stu('bad1')&&!!stu('real')&&!!stu('g1')));
await p.$eval('.toast.undo button',x=>x.click());await sleep(400);ok('clean-up can be undone',await p.evaluate(()=>!!stu('bad0')&&!!stu('bad1')));

await p.evaluate(()=>go({tab:'today',page:'notify'}));await sleep(200);ok('off until she turns it on',await p.evaluate(()=>SENT.length>0&&SENT.every(x=>!x.on)));
await p.click('#main .switchrow');await sleep(200);await p.screenshot({path:'t_notify.png'});
const last=()=>p.evaluate(()=>SENT[SENT.length-1]);let c=await last();
ok('turned on: 14 days are handed to the phone',c.on&&Object.keys(c.plan).length===14&&c.m==='08:00'&&c.a==='15:00');
ok('morning text lists the class',/16:00 Beginners/.test(c.plan[d].m.body),c.plan[d].m.body);ok('afternoon text lists the class still to come',/16:00 Beginners/.test(c.plan[d].a.body));
await p.evaluate(()=>setNotif({a:'18:00'}));await p.evaluate(async t=>{await del('att','c1|'+t)},d);await sleep(1100);c=await last();ok('after class: attendance not taken',/Take attendance: Beginners/.test(c.plan[d].a.body),c.plan[d].a.body);
await p.evaluate(async t=>{await toggleAbsent('c1',t,'g1')},d);await sleep(1100);c=await last();ok('attendance taken: text updates by itself',c.plan[d].a.title.includes('All done'),c.plan[d].a.title);
ok('no page errors',!errs.length,errs.join(' | '));await b.close()})().catch(e=>{console.error('FAIL crashed',e);process.exit(1)});
