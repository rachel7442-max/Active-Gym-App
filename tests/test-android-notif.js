// Checks the morning/afternoon notifications on a pretend phone (emulator), with the app closed.
// Needs the same setup as test-android.js, with notifications not yet allowed for the app.
const {execSync}=require('child_process');const WebSocket=require('ws');
const adb=c=>execSync('adb '+c,{encoding:'utf8',timeout:20000});const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fails=0;const ok=(n,c,x='')=>{console.log((c?'PASS ':'FAIL ')+n+(x?'  ['+x+']':''));if(!c)fails++};
const pad=n=>String(n).padStart(2,'0'),PKG='com.activegymnastics.app';
const shown=()=>{const t=adb('shell dumpsys notification --noredact');return t.split('NotificationRecord(').slice(1).filter(x=>x.includes('pkg='+PKG)).join('\n')};
(async()=>{
  const list=await (await fetch('http://localhost:9333/json')).json(),ws=new WebSocket(list.find(x=>x.type==='page'&&x.url.includes('localhost:8766')).webSocketDebuggerUrl);
  await new Promise(r=>ws.on('open',r));let id=0;const wait={};ws.on('message',m=>{const d=JSON.parse(m);wait[d.id]?.(d)});
  const ev=expr=>new Promise(r=>{const i=++id;wait[i]=d=>r(d.result?.exceptionDetails?'ERR '+d.result.exceptionDetails.exception?.description:d.result?.result?.value);ws.send(JSON.stringify({id:i,method:'Runtime.evaluate',params:{expression:expr,awaitPromise:true,returnByValue:true,userGesture:true}}))});
  let rdy;for(let i=0;i<15&&rdy!==true;i++){rdy=await ev('hasNotif&&!!db');if(rdy!==true)await sleep(1000)}
  ok('page sees the new notification bridge',rdy===true,rdy===true?'':String(rdy)+' '+await ev('location.href+" "+document.body.innerText.slice(0,80)'));if(rdy!==true)process.exit(1);
  await ev(`(async()=>{localStorage.setItem('ag_skipLogin','1');if(sheetOpen)closeSheet();const t=today();await put('classes',{id:'nt1',name:'Beginners',location:LOCS[0],day:parse(t).getDay(),start:'00:00',end:'23:59',teacherId:'',since:t});go({tab:'today',page:'notify'})})()`);await sleep(1000);
  ok('not allowed before asking',await ev('NATIVE.notifAllowed()')===false);
  await ev(`document.querySelector('#main .switchrow').click()`);await sleep(2500);
  adb('shell uiautomator dump /sdcard/ui.xml');const ui=adb('shell cat /sdcard/ui.xml'),m=ui.match(/permission_allow_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  ok('Android asks for permission',!!m);if(m)adb(`shell input tap ${(+m[1]+ +m[3])/2} ${(+m[2]+ +m[4])/2}`);await sleep(2000);
  ok('switch is on after Allow',await ev('notifCfg().on&&NATIVE.notifAllowed()')===true);
  await ev('NATIVE.notifTest()');await sleep(1000);ok('"Send me one now" shows one',/Beginners/.test(shown()));
  adb('shell service call notification 1');
  const [h,mi,s]=adb('shell date +%H:%M:%S').trim().split(':').map(Number),add=s>40?2:1,tot=(h*60+mi+add)%1440,at=pad(Math.floor(tot/60))+':'+pad(tot%60);
  await ev(`setNotif({m:'${at}',a:'${at}'})`);await sleep(500);
  const al=adb('shell dumpsys alarm');ok('both alarms are set',(al.match(/tag=\*walarm\*:com\.activegymnastics\.app\.REMIND/g)||[]).length>=2);
  ws.close();adb('shell input keyevent KEYCODE_HOME');await sleep(1000);try{adb(`shell run-as ${PKG} kill -9 ${adb('shell pidof '+PKG).trim()}`)}catch(e){}await sleep(1500);
  let pid='';try{pid=adb('shell pidof '+PKG).trim()}catch(e){}ok('app is closed',!pid,pid);
  ok('no notification yet',!shown());const before=Date.now();let got=false;
  while(Date.now()-before<(add*60+15)*1000){await sleep(2000);if(shown()){got=true;break}}
  await sleep(1500);const n=shown();ok(`notification at ${at} with the app closed`,got&&/Good (morning|afternoon)/.test(n)&&/Beginners/.test(n),(n.match(/android\.bigText=.*/)||[''])[0].slice(0,90));
  const al2=adb('shell dumpsys alarm');ok('tomorrow\'s are set',(al2.match(/tag=\*walarm\*:com\.activegymnastics\.app\.REMIND/g)||[]).length>=2);
  console.log(fails?fails+' FAILED':'ALL NOTIFICATION CHECKS PASSED');process.exit(fails?1:0)})().catch(e=>{console.error('CRASH',e);process.exit(2)});
