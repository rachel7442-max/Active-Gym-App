// Hourly pay for teachers, hours by email, changing a day by hand, and "Class didn't happen"
const puppeteer=require('puppeteer-core');const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(n,c,x='')=>console.log((c?'PASS ':'FAIL ')+n+(x!==''?'  ['+x+']':''));
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const p=await b.newPage();await p.setViewport({width:360,height:800});const errs=[],dialogs=[];
await p.evaluateOnNewDocument(()=>{localStorage.setItem('ag_skipLogin','1');Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>{dialogs.push(d.message());d.accept()});
await p.goto('http://127.0.0.1:8766/index.html',{waitUntil:'networkidle0'});await sleep(900);
const close=()=>p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}});await close();

// ---- reading emails (sent Thursday 31 Dec 2026, 20:00)
const cases=[['5','31:5/0'],['5.5','31:5.5/0'],['5 hours','31:5/0'],['I worked 4 hours today','31:4/0'],['3 teaching, 2 assistant','31:3/2'],['3 hours teaching and 2 hours assistant','31:3/2'],['Teaching: 3\nAssistant: 2','31:3/2'],['Teaching 3 assistant 2','31:3/2'],
 ['Assistant:\n5','31:0/5'],['16:00-19:00','31:3/0'],['16:00 to 18:30 assistant','31:0/2.5'],['2:30 hours','31:2.5/0'],['2 hours 30 minutes','31:2.5/0'],['28/12: 4 hours','28:4/0'],['28/12/2026 4','28:4/0'],['28/12: 4\n29/12: 3 assistant','28:4/0 29:0/3'],['Dec 28: 4 hours','28:4/0'],['28 December 4 hours','28:4/0'],
 ['yesterday 3 hours','30:3/0'],['Monday 2 hours','28:2/0'],['3 שעות הוראה','31:3/0'],['3 שעות הוראה, 2 שעות עוזרת','31:3/2'],['5 שעות','31:5/0'],['אתמול 4 שעות','30:4/0'],['5\n\nDana Levi\n054-1234567','31:5/0'],['5 hours\n\nOn Thu, Dec 31, 2026 at 9:00 Esther wrote:\n> 8 hours','31:5/0'],['4 hours\n--\nOffice hours 9-5','31:4/0'],
 ['Hi, thanks!',''],['call me 054-1234567',''],['50 hours',''],['32/12: 4 hours',''],['20/01: 4 hours','']];
const res=await p.evaluate(cs=>cs.map(c=>parseHours(c,new Date(2026,11,31,20).getTime()).map(h=>h.date.slice(8)+':'+h.t+'/'+h.a).join(' ')),cases.map(c=>c[0]));
const wrong=cases.map((c,i)=>[c,res[i]]).filter(([c,x])=>c[1]!==x);ok(`${cases.length} ways of writing hours are read correctly`,!wrong.length,wrong.map(([c,x])=>JSON.stringify(c[0])+' → '+(x||'none')+' (wanted '+(c[1]||'none')+')').join(' · '));

// ---- set up: old pay per class until yesterday-3, hourly after that
const T=await p.evaluate(async()=>{const t=today(),d=n=>addDays(t,-n);
  await put('teachers',{id:'t1',name:'Dana Levi',email:'Dana@Mail.com',rate:'80'});await put('teachers',{id:'t2',name:'Rivka',email:''});
  await put('classes',{id:'c1',name:'Beginners',location:LOCS[0],day:parse(d(1)).getDay(),start:'16:00',end:'17:30',teacherId:'t1',since:d(300)});
  const att=(id,date,x={})=>put('att',{id:'c1|'+date,classId:'c1',date,present:[],teacherId:'t1',teacherCame:true,rate:'80',...x});
  await att(1,d(15));await att(2,d(8));return {t,d1:d(1),d2:d(2),d5:d(5),d8:d(8),d15:d(15)}});
const st=()=>p.evaluate(()=>{const s=teacherStats('t1');return {earned:s.earned,owed:s.owed,days:s.days.map(x=>({d:x.date,src:x.src,sum:x.sum,t:x.t,a:x.a,newer:x.newer}))}});
const day=async d=>(await st()).days.find(x=>x.d===d);
let s=await st();ok('before hourly pay: past pay is unchanged (2 classes × 80)',s.earned===160&&s.days.every(x=>x.src==='old'),s.earned);
await p.evaluate(()=>{setTab('people');editTeacher('t1')});await sleep(300);
await p.evaluate(d=>{$('#tHrT').value='100';$('#tHrA').value='50';$('#tFrom').value=d;return saveTeacher('t1')},T.d5);await sleep(400);
s=await st();ok('setting hourly pay does not change earlier pay',s.earned===160,s.earned);
await p.evaluate(d=>put('att',{id:'c1|'+d,classId:'c1',date:d,present:[],teacherId:'t1',teacherCame:true,rate:'80',hrs:1.5}),T.d1);
ok('no email: paid by the class that happened (1.5 h × 100)',(await day(T.d1)).sum===150&&(await day(T.d1)).src==='class');
await p.evaluate(async()=>{const c=cls('c1');c.end='20:00';await put('classes',c)});ok('changing a class time later does not change that pay',(await day(T.d1)).sum===150);

const mail=(id,text,d,from='dana@mail.com',h=20)=>p.evaluate(async(id,text,d,from,h)=>{const at=parse(d);at.setHours(h);await put('mail',{id,from,name:'',subject:'Gym hours',text,at:at.getTime()})},id,text,d,from,h);
await mail('m1','5',T.d1);let x=await day(T.d1);ok('her email: 5 hours × 100 = 500, and it replaces the class',x.sum===500&&x.src==='mail',x.sum);
await mail('m2','4',T.d1,'dana@mail.com',21);x=await day(T.d1);ok('a second email the same day replaces the first',x.sum===400,x.sum);await p.evaluate(()=>del('mail','m2'));
await p.evaluate(d=>editDay('t1',d),T.d1);await sleep(300);await p.evaluate(()=>dayRole('edT','edA'));
ok('changing her to assistant shows 5 × 50 = 250 before saving',await p.$eval('#edSum',e=>e.textContent)==='₪250');await p.screenshot({path:'t_day.png'});
await p.evaluate(d=>saveDay('t1',d,''),T.d1);await sleep(300);x=await day(T.d1);ok('saved: she is owed 250 for that day',x.sum===250&&x.src==='own',x.sum);
await p.screenshot({path:'t_teacher.png'});
await p.evaluate(async d=>{const at=Date.now()+5000;await put('mail',{id:'m3',from:'dana@mail.com',subject:'Gym hours',text:fmtDate(d).split(' ').slice(1).join(' ')+': 6 hours',at})},T.d1);x=await day(T.d1);ok('a later email does not override her change, but is pointed out',x.sum===250&&x.newer===true,JSON.stringify(x));
await p.evaluate(d=>resetDay('t1',d),T.d1);x=await day(T.d1);ok('"Undo my change" goes back to the email',x.src==='mail'&&x.sum===600,x.sum);await p.evaluate(()=>del('mail','m3'));
// raise
await p.evaluate(()=>editTeacher('t1'));await sleep(200);await p.evaluate(()=>{$('#tHrT').value='120';$('#tFrom').value=today();return saveTeacher('t1')});await sleep(400);
ok('a raise from today leaves yesterday at the old pay',(await day(T.d1)).sum===500);await mail('m4','2',T.t);ok('…and today at the new pay (2 × 120)',(await day(T.t)).sum===240);
await p.evaluate(()=>editDay('t1',''));await sleep(200);await p.evaluate(d=>{$('#edDate').value=d;$('#edT').value='1';$('#edRT').value='90';return saveDay('t1','','')},T.d2);ok('a day can be added by hand',(await day(T.d2)).sum===90);
s=await st();await close();await p.evaluate(()=>editTeacher('t1'));await sleep(200);await p.evaluate(()=>{$('#tpAmt').value='100';return payTeacher('t1')});ok('payments are taken off what is owed',(await st()).owed===s.owed-100);await close();

// problems
await mail('u1','3 hours',T.d5,'someone@x.com');await mail('u2','see you!',T.d5);
ok('unknown sender and unclear email are both listed to check',await p.evaluate(()=>D.mail.filter(mailProblem).map(mailProblem).sort().join())==='read,who');ok('…and in the reminders',await p.evaluate(()=>getReminders().some(r=>r.type==='hours')));
await p.evaluate(()=>go({tab:'today',page:'teacherpay'}));await sleep(200);await p.screenshot({path:'t_teacherpay.png'});
await p.evaluate(async()=>{openMail('u1');await new Promise(r=>setTimeout(r,200));await setMailTeacher('u1','t2')});ok('choosing the teacher is remembered for her next email',await p.evaluate(()=>mailTeacher({from:'SOMEONE@x.com'})?.id)==='t2');
await p.evaluate(async d=>{fillMail('u2');await new Promise(r=>setTimeout(r,200));$('#edT').value='2';await saveDay('t1',d,'u2')},T.d5);ok('unclear email: filled in by hand and off the list',await p.evaluate(()=>!D.mail.some(mailProblem))&&(await day(T.d5)).sum===200);await close();

// class didn't happen
await p.evaluate(async()=>{for(const m of [...D.mail])await del('mail',m.id)});await p.evaluate(d=>openAtt('c1',d),T.d1);await sleep(300);const e0=(await st()).earned;
await p.evaluate(()=>[...document.querySelectorAll('.switchrow')].find(b=>/didn't happen/.test(b.innerText)).click());await sleep(300);await p.screenshot({path:'t_off.png'});
ok('"Class didn\'t happen": not counted in her pay',(await st()).earned===e0-150&&!(await day(T.d1)),e0+' → '+(await st()).earned);
ok('…no attendance reminder for it',await p.evaluate(d=>!getReminders().some(r=>r.type==='att'&&r.act.includes(d)),T.d1));ok('…shown on the attendance sheet',await p.evaluate(async d=>{go({tab:'today',page:'bydate',date:d});await new Promise(r=>setTimeout(r,200));return document.querySelector('#main').innerText.includes("Class didn't happen")},T.d1));
await p.evaluate(d=>toggleOff('c1',d),T.d1);ok('switching it back counts it again',(await st()).earned===e0);
await p.evaluate(()=>{ui.peopleSub='teachers';setTab('people')});await sleep(200);await p.screenshot({path:'t_peopleteachers.png'});await p.evaluate(()=>[...document.querySelectorAll('#main .r')].find(b=>/Hours by email/.test(b.innerText)).click());await sleep(200);
ok('"Hours by email" opens from People → Teachers',await p.evaluate(()=>view.page==='mailsetup'&&view.tab==='people'));
for(const pg of ['teacherpay','mailsetup'])ok(pg+': nothing sticks out sideways',await p.evaluate(async pg=>{go({tab:'today',page:pg});await new Promise(r=>setTimeout(r,200));return document.documentElement.scrollWidth<=innerWidth},pg));
await p.evaluate(()=>{window.dl='';window.download=(n,d)=>{dl=d};exportTeachers();exportTeacherList()});
ok('without the phone app: explains to set it up on the phone',await p.evaluate(()=>{go({tab:'people',page:'mailsetup'});return /in the app on your phone/.test(document.querySelector('#main').innerText)}));
// ---- with the Android app: reading Yahoo
const q2=await b.newPage();await q2.setViewport({width:360,height:800});q2.on('pageerror',e=>errs.push(e.message));q2.on('dialog',d=>d.accept());
await q2.evaluateOnNewDocument(()=>{localStorage.setItem('ag_skipLogin','1');window.BOX={user:'',calls:[],mails:[],error:''};window.AGNative={mailUser:()=>BOX.user,mailSave:(u,p)=>{BOX.user=u;BOX.pw=p;return true},mailForget:()=>{BOX.user=''},mailCheck:(s,d)=>{BOX.calls.push([s,d]);setTimeout(()=>agMail(JSON.stringify(BOX.error?{error:BOX.error}:{mails:BOX.mails})),50)},dictAvailable:()=>false};
  Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
await p.close();await q2.goto('http://127.0.0.1:8766/index.html',{waitUntil:'networkidle0'});await sleep(1800);await q2.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}for(const m of [...D.mail])await del('mail',m.id)});
ok('not connected: the inbox is not touched',await q2.evaluate(()=>BOX.calls.length===0));await q2.evaluate(()=>go({tab:'people',page:'mailsetup'}));await sleep(200);await q2.screenshot({path:'t_yahoo.png'});
await q2.evaluate(()=>{BOX.mails=[{id:'yA',from:'dana@mail.com',name:'Dana',subject:'Gym hours',text:'5',at:Date.now()}];$('#ymUser').value='me@yahoo.com';$('#ymPass').value='abcd efgh ijkl mnop';saveMailbox()});await sleep(500);
ok('connect: spaces removed, 14 days read, email arrives',await q2.evaluate(()=>BOX.pw==='abcdefghijklmnop'&&BOX.calls[0].join()==='Gym hours,14'&&D.mail.length===1&&/Connected/.test(document.querySelector('#main').innerText)));
ok('her pay is worked out from it',await q2.evaluate(()=>teacherDays('t1').some(x=>x.date===today()&&x.src==='mail'&&x.t===5)));await q2.screenshot({path:'t_yahoo2.png'});
await q2.evaluate(()=>readMail(true));await sleep(300);ok('read again: no doubles',await q2.evaluate(()=>D.mail.length===1));
await q2.evaluate(()=>{mailState.ok=Date.now()-20*864e5;readMail(true)});await sleep(300);ok('phone off for 20 days: goes back further',await q2.evaluate(()=>BOX.calls.at(-1)[1]>=22));
await q2.evaluate(()=>delMail('yA'));await sleep(500);await q2.evaluate(()=>readMail(true));await sleep(300);ok('a deleted email does not come back',await q2.evaluate(()=>D.mail.length===0));
await q2.evaluate(async()=>{const at=new Date();at.setHours(0,5);await put('mail',{id:'zA',from:'dana@mail.com',name:'',subject:'Gym hours',text:'I came <b>late</b>\nsorry!',at:at.getTime()});await put('mail',{id:'zB',from:'new@x.com',name:'Nina',subject:'Gym hours',text:'3 hours',at:at.getTime()+1});await put('mail',{id:'zC',from:'dana@mail.com',name:'',subject:'Gym hours',text:'yesterday 4 hours',at:at.getTime()+2});setTab('today')});await sleep(300);
const na=await q2.$eval('#main',e=>e.innerText);ok('Needs attention shows each unreadable email with its text',/Couldn't read an hours email/.test(na)&&/I came <b>late<\/b> sorry!/.test(na)&&/Who sent this/.test(na)&&/3 hours/.test(na)&&!/yesterday 4/.test(na));
await q2.evaluate(()=>[...document.querySelectorAll('#main .r')].find(b=>/I came/.test(b.innerText)).scrollIntoView({block:'center'}));await q2.screenshot({path:'t_attention.png'});
await q2.evaluate(()=>[...document.querySelectorAll('#main .r')].find(b=>/I came/.test(b.innerText)).click());await sleep(300);ok('…and tapping it opens the email to fill in',await q2.$eval('#sheet-body',e=>/Fill in her hours/.test(e.innerText)));
await q2.evaluate(async()=>{closeSheet();await new Promise(r=>setTimeout(r,300));editTeacher('t1');document.querySelector('#mailList').scrollIntoView()});await sleep(200);await q2.screenshot({path:'t_teachermails.png'});
ok('her emails are at the bottom of her page, by arrival day',await q2.evaluate(()=>{const e=$('#mailList'),x=e.innerText;return e===$('#sheet-body').lastElementChild&&x.includes(fmtDate(today()))&&/4 h/.test(x)&&x.includes('For '+fmtDate(addDays(today(),-1)))&&/Not read/.test(x)&&!/Nina/.test(x)}));
await q2.evaluate(async()=>{closeSheet();await new Promise(r=>setTimeout(r,300));go({tab:'people',page:'mailsetup'})});await q2.evaluate(()=>{BOX.error='password';readMail(true)});await sleep(300);ok('a refused sign-in is explained',await q2.evaluate(()=>/Yahoo refused/.test(document.querySelector('#main').innerText)));
ok('no page errors',!errs.length,errs.join(' | '));await b.close()})().catch(e=>{console.error('FAIL crashed',e);process.exit(1)});
