// Checks the Android app on a pretend phone (emulator).
// Needs: emulator running, debug app installed and opened with --es url http://localhost:8766/,
// adb reverse tcp:8766 tcp:8766, and adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>.

const { execSync } = require('child_process');
const adb = c => execSync('adb ' + c, { encoding: 'utf8' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, name, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + name + (extra ? '  [' + extra + ']' : '')); if (!c) fails++; };
const top = () => adb('shell dumpsys activity activities').match(/topResumedActivity=\S+ \S+ (\S+)/)?.[1] || '?';
const home = async () => { for (let i = 0; i < 4 && !top().startsWith('com.activegymnastics'); i++) { adb('shell am start -n com.activegymnastics.app/.MainActivity'); await sleep(3000); } };

// talks to the app's web page directly (the pretend phone's web engine is older than the test tool)
const WebSocket = require('ws');
async function attach() {
  const list = await (await fetch('http://localhost:9333/json')).json();
  const t = list.find(x => x.type === 'page' && x.url.includes('localhost:8766') && JSON.parse(x.description || '{}').attached) || list[0];
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.on('open', r));
  let id = 0; const wait = {}; const errs = [];
  ws.on('message', m => { const d = JSON.parse(m);
    if (d.id && wait[d.id]) { wait[d.id](d); delete wait[d.id]; }
    if (d.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; wait[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  const evaluate = async (fn, arg) => { const expr = '(' + fn.toString() + ')(' + (arg === undefined ? '' : JSON.stringify(arg)) + ')';
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval error'); return r.result?.result?.value; };
  return { evaluate, errs, close: () => ws.close() };
}

(async () => {
  const p = await attach(); const errs = p.errs;
  ok(await p.evaluate(() => !!window.AGNative && typeof NATIVE === 'object'), 'app sees the Android bridge');
  ok(/ActiveGymApp\//.test(await p.evaluate(() => navigator.userAgent)), 'app identifies itself');
  await sleep(2000);
  ok(await p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())), 'offline helper installed (opens without internet)');

  // use on this phone only, so we can get to the screens
  await p.evaluate(() => { const b = [...document.querySelectorAll('button,a')].find(x => /Not now/.test(x.textContent)); b && b.click(); });
  await sleep(2500);
  ok(await p.evaluate(() => !!document.querySelector('#main')), 'main screen opens');

  // saving a file (Excel export / backup)
  const name = 'agtest-' + Date.now() + '.csv';
  await p.evaluate(n => download(n, 'name,phone\nShira,050', 'text/csv'), name);
  await sleep(3000);
  const dl = adb('shell ls /sdcard/Download/');
  ok(dl.includes(name), 'export saves into the phone\'s Downloads folder', name);
  ok(adb('shell cat /sdcard/Download/' + name).includes('Shira,050'), '…and the file has the right contents');

  // opening a document
  await p.evaluate(() => nativeFile('openFile', 'note.txt', new Blob(['hello'], { type: 'text/plain' })));
  await sleep(4000);
  const t1 = top(); ok(!t1.startsWith('com.activegymnastics.app/.MainActivity'), 'opening a document hands it to another app', t1);
  await home();

  // printing
  await p.evaluate(() => doPrint());
  await sleep(6000);
  const t2 = top(); ok(/print/i.test(t2), 'print button opens Android printing', t2);
  await home();

  // phone call link
  await p.evaluate(() => { const a = document.createElement('a'); a.href = 'tel:0501234567'; document.body.appendChild(a); a.click(); a.remove(); });
  await sleep(4000);
  const t3 = top(); ok(/dialer|phone/i.test(t3), 'call button opens the phone dialer', t3);
  await home();

  // picking a file (Excel import / add documents)
  await p.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; document.body.appendChild(i); i.click(); });
  await sleep(5000);
  const t4 = top(); ok(!t4.startsWith('com.activegymnastics.app/.MainActivity'), 'file picker opens', t4);
  adb('shell input keyevent KEYCODE_BACK'); await sleep(3000); await home();
  ok(await p.evaluate(() => 1) === 1, 'app still fine after cancelling the picker');

  // microphone (voice notes)
  const mic = await p.evaluate(async () => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); return 'ok' } catch (e) { return e.name } });
  ok(mic === 'ok', 'microphone works for voice notes', mic);
  ok(await p.evaluate(() => !!window.MediaRecorder), 'voice recorder available');

  // speak-to-type
  const dict = await p.evaluate(() => NATIVE.dictAvailable());
  console.log('INFO speak-to-type service on this pretend phone: ' + (dict ? 'yes' : 'no (normal for the pretend phone – real Samsung phones have Google speech)'));

  // back button closes a pop-up instead of leaving the app
  await p.evaluate(() => openSheet('<div style="padding:30px">test sheet</div>'));
  await sleep(1500);
  const opened = await p.evaluate(() => !!document.querySelector('#sheet.open'));
  adb('shell input keyevent KEYCODE_BACK'); await sleep(2000);
  const still = top().startsWith('com.activegymnastics');
  const closed = await p.evaluate(() => !document.querySelector('#sheet.open'));
  ok(opened && still && closed, 'phone\'s back button closes a pop-up and stays in the app');

  ok(errs.length === 0, 'no page errors', errs.join(' | '));
  console.log(fails ? fails + ' FAILED' : 'ALL ANDROID CHECKS PASSED');
  p.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
