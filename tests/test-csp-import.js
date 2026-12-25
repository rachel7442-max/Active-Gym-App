const puppeteer=require('puppeteer-core');const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const p=await b.newPage();await p.setViewport({width:390,height:844});const errs=[];
await p.evaluateOnNewDocument(()=>{localStorage.setItem('ag_skipLogin','1');Object.defineProperty(navigator,'serviceWorker',{get:()=>({register:()=>Promise.reject(),ready:new Promise(()=>{}),addEventListener(){},getRegistration:()=>Promise.resolve(null)})})});
p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://127.0.0.1:8766/index.html',{waitUntil:'networkidle0'});await sleep(500);
await p.evaluate(async()=>{if(sheetOpen){closeSheet();await new Promise(r=>setTimeout(r,300))}});
const data=require('fs').readFileSync(__dirname+'/import_test.xlsx').toString('base64');
await p.evaluate(async d=>{const bin=Uint8Array.from(atob(d),c=>c.charCodeAt(0));await importFile(new File([bin],'girls.xlsx'));await new Promise(r=>setTimeout(r,500));await doImport()},data);await sleep(800);
console.log('imported girls:',await p.evaluate(()=>D.students.map(s=>s.name+' ('+classNames(s)+')').join(', ')));
// download excel + a blob doc link
await p.evaluate(async()=>{await put('docs',{id:'d1',name:'a.txt',blob:new Blob(['hi']),category:'Other',added:1});go({tab:'today',page:'docs'})});await sleep(300);
console.log('doc link:',await p.$eval('#main a[download]',a=>a.href.slice(0,5)));
console.log('errors/CSP:',errs.length?errs.join(' | '):'none');await b.close()})();
