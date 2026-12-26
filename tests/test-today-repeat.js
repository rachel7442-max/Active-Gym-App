const puppeteer=require('puppeteer-core');const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(n,c,x='')=>console.log((c?'PASS ':'FAIL ')+n+(x?'  ['+x+']':''));
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const p=await b.newPage();await p.setViewport({width:390,height:844});
await p.evaluateOnNewDocument(()=>{localStorage.setItem('ag_skipLogin','1');Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
await p.setRequestInterception(true);p.on('request',r=>r.url().includes('supabase')?r.abort():r.continue());
p.on('pageerror',e=>console.log('PAGE ERROR',e.message));p.on('dialog',d=>d.accept());
await p.goto('http://127.0.0.1:8766/index.html',{waitUntil:'networkidle0'});await sleep(500);
await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}
  const t=today(),dow=parse(t).getDay();
  await put('classes',{id:'c1',name:'Morning Tumblers',location:LOCS[0],day:dow,start:'00:00',end:'00:01',teacherId:'',since:t});
  await put('classes',{id:'c2',name:'Evening Advanced',location:LOCS[0],day:dow,start:'23:00',end:'23:59',teacherId:'',since:t});
  await put('todos',{id:'a',text:'Call the mats supplier',due:t,done:false,created:1});
  await put('todos',{id:'b',text:'Late thing',due:addDays(t,-2),done:false,created:2});
  await put('todos',{id:'c',text:'Anytime idea',due:'',done:false,created:3});
  await put('todos',{id:'d',text:'Future thing',due:addDays(t,5),done:false,created:4});
  initLocs();setTab('today')});await sleep(300);
const secs=await p.evaluate(()=>[...document.querySelectorAll('#main h2, #main .sh, #main .sec-t')].map(e=>e.textContent));
const txt=await p.$eval('#main',e=>e.innerText);
const part=(from,to)=>{const i=txt.indexOf(from),j=to?txt.indexOf(to,i+1):txt.length;return i<0?'':txt.slice(i,j<0?txt.length:j)};
const todayList=part("Today's list",'To-do · anytime');
ok("Today's list has attendance for the class that ended",/Take attendance – Morning Tumblers/.test(todayList));
ok("…and to-dos due today and late",/Call the mats supplier/.test(todayList)&&/Late thing/.test(todayList));
ok("…and says when the later class will show up",/Evening Advanced[\s\S]*after 23:59/.test(todayList));
ok("…but not anytime or future to-dos",!/Anytime idea|Future thing/.test(todayList));
ok("anytime to-dos in their own section",/Anytime idea/.test(part('To-do · anytime')));
await p.screenshot({path:__dirname+'/t_today.png'});
// clear today's list
await p.evaluate(async()=>{for(const id of ['a','b'])await toggleTodo(id);const t=today();await put('att',{id:'c1|'+t,classId:'c1',date:t,present:[],teacherId:'',teacherCame:false,rate:''});setTab('today')});await sleep(300);
ok("cleared list shows 'Today's list is clear!'",/Today's list is clear!/.test(await p.$eval('#main',e=>e.innerText)));
// repeating: preset
await p.evaluate(()=>setTab('todo'));await sleep(200);
await p.evaluate(()=>openRepeat('new'));await sleep(300);await p.screenshot({path:__dirname+'/t_repeat.png'});
await p.evaluate(()=>rpPreset());await sleep(500);
ok('example fills in "Pay teachers"',await p.$eval('#todoText',e=>e.value)==='Pay teachers'&&/Every month on the 1st/.test(await p.$eval('.composer',e=>e.innerText)));
await p.evaluate(()=>addTodo());await sleep(300);
const pt=await p.evaluate(()=>D.todos.find(x=>x.text==='Pay teachers'));
ok('Pay teachers saved, next date is the 1st',pt&&pt.repeat.every==='month'&&pt.repeat.md===1&&pt.due.endsWith('-01'),pt&&pt.due);
// tick a daily repeating reminder
await p.evaluate(async()=>{await put('todos',{id:'r',text:'Check the mats',due:today(),repeat:{every:'day'},done:false,created:9})});
await p.evaluate(()=>{setTab('today')});await sleep(200);
await p.evaluate(async()=>toggleTodo('r'));await sleep(300);
const r1=await p.evaluate(()=>{const x=D.todos.find(t=>t.id==='r');return [x.due,x.done,addDays(today(),1)]});
ok('ticking a repeating reminder moves it to the next time',r1[0]===r1[2]&&r1[1]===false,r1.join(' '));
ok('…and it leaves today\'s list',!/Check the mats/.test(await p.$eval('#main',e=>e.innerText)));
await p.$eval('.toast.undo button',b=>b.click());await sleep(400);
ok('Undo puts it back on today',await p.evaluate(()=>D.todos.find(t=>t.id==='r').due===today()));
// month-end rule and weekly
const calc=await p.evaluate(()=>[nextOcc({every:'month',md:31},'2027-01-31'),nextOcc({every:'month',md:1},'2026-12-26'),nextOcc({every:'week',wd:0},'2026-12-26'),nextOcc({every:'year',m:2,md:29},'2027-01-01')]);
ok('dates: 31st in February → 28th, 1st, Sundays, 29 Feb in a normal year',calc.join(',')==='2027-02-28,2027-01-01,2026-12-27,2027-02-28',calc.join(','));
// edit sheet repeat
await p.evaluate(()=>{editTodo('c')});await sleep(300);
await p.evaluate(()=>openRepeat('c'));await sleep(200);
await p.evaluate(async()=>{pick(document.querySelector('#rpKind [data-v="week"]'));rpShow();$('#rpWd').value='1';await saveRepeat('c')});await sleep(300);
const c=await p.evaluate(()=>D.todos.find(t=>t.id==='c'));
ok('repeat set from the edit sheet (every Monday)',c.repeat.every==='week'&&parseInt(c.repeat.wd)===1&&new Date(c.due).getDay()===1,c.due);
await b.close()})().catch(e=>{console.error(e);process.exit(1)});
