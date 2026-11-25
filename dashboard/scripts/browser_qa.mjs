// Real Chromium checks using its DevTools protocol; no third-party packages.
import {spawn} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.UGV_QA_OUTPUT || path.join(root,'data','qa');
await mkdir(output,{recursive:true});
const executable=process.env.UGV_QA_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const debugPort=Number(process.env.UGV_QA_DEBUG_PORT || 19321);
const child=spawn(executable,['--headless','--disable-gpu','--in-process-gpu','--no-sandbox','--disable-gpu-compositing','--no-first-run','--disable-extensions','--disable-background-networking',`--remote-debugging-port=${debugPort}`,`--user-data-dir=${path.join(output,'browser-profile')}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let socket;
try{
  let target;
  for(let i=0;i<60;i++){
    try{const list=await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();target=list.find(t=>t.type==='page');if(target)break;}catch{}
    await pause(200);
  }
  if(!target)throw new Error('Chromium DevTools is unavailable.');
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let counter=0;const waiting=new Map(),errors=[];
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const pending=waiting.get(message.id);if(pending){waiting.delete(message.id);message.error?pending.reject(Error(message.error.message)):pending.resolve(message.result);}}if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.text+' '+JSON.stringify(message.params.exceptionDetails.exception?.description));});
  const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++counter;waiting.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;};
  const until=async expression=>{for(let i=0;i<80;i++){if(await evaluate(expression))return;await pause(100);}throw Error('Browser condition timed out: '+expression);};
  await call('Page.enable');await call('Runtime.enable');
  await call('Page.navigate',{url:process.env.UGV_QA_URL || 'http://127.0.0.1:8765/'});
  await until("document.querySelector('h1')?.textContent === 'Ringkasan pengujian'");
  const results=[];
  for(const width of [1440,1280,1024,768,390,360]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
    await pause(150);
    const layout=await evaluate(`({width:innerWidth,scroll:document.documentElement.scrollWidth,heading:document.querySelector('h1')?.textContent,telemetry:document.querySelector('.kpi-value')?.textContent,themeButtons:[...document.querySelectorAll('button')].filter(b=>/dark mode|light mode/i.test(b.textContent)).length})`);
    if(layout.scroll>width+1)throw Error(`Page overflows at ${width}: ${layout.scroll}`);
    if(layout.themeButtons)throw Error('Unexpected theme toggle');
    const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await writeFile(path.join(output,`overview-${width}.png`),Buffer.from(shot.data,'base64'));
    results.push(layout);
  }
  await evaluate("document.querySelector('[data-action=mobile-filters]').click()");
  if(!await evaluate("document.querySelector('#modal').open && !!document.querySelector('#mobile-node')"))throw Error('Mobile filter sheet failed');
  await evaluate("document.querySelector('#modal').close()");
  await evaluate("document.querySelector('[data-action=mp-options]').click()");
  await until("!document.querySelector('#mp-options-popover').hidden");
  await evaluate("document.querySelector('#capture-name').value='Do not open UART during QA';document.querySelector('#capture-name').dispatchEvent(new Event('input',{bubbles:true}))");
  const captureControls=await evaluate("({ports:document.querySelector('#capture-port').options.length,form:!!document.querySelector('#capture-form'),recordingBrief:!!document.querySelector('#recording-brief'),start:document.querySelector('#capture-form [type=submit]').textContent.trim()})");
  await evaluate("document.querySelector('[data-action=mp-options-close]').click()");
  await evaluate("document.querySelector('[data-view=sessions]').click()");
  await until("document.querySelector('.session-card') !== null");
  await evaluate("document.querySelector('[data-session]').click()");
  await until("document.querySelector('h1')?.textContent === 'Ringkasan pengujian'");
  await evaluate("document.querySelector('[data-view=data]').click()");
  await until("document.querySelector('tr[data-record-index]') !== null");
  await evaluate("document.querySelector('tr[data-record-index]').click()");
  if(!await evaluate("document.querySelector('#modal').open && document.querySelector('#raw-detail').textContent.includes('record_type')"))throw Error('Record provenance dialog failed');
  await evaluate("document.querySelector('#modal').close()");
  for(const view of ['connectivity','qos','telemetry','latest','events','compare','methodology']){
    await evaluate(`document.querySelector('[data-view=${view}]').click()`);
    await pause(100);
    if(!await evaluate("document.querySelector('h1')?.textContent.length > 0"))throw Error('Missing view '+view);
  }
  await evaluate("document.querySelector('[data-view=overview]').click()");
  await pause(100);
  await evaluate("document.querySelector('#capture-name').value='';document.querySelector('#capture-name').dispatchEvent(new Event('input',{bubbles:true}))");
  const liveShot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  await writeFile(path.join(output,'overview-360.png'),Buffer.from(liveShot.data,'base64'));
  if(errors.length)throw Error('Browser runtime errors: '+errors.join('\n'));
  const result={viewports:results,captureControls,runtimeErrors:errors,serialOpened:false};
  await writeFile(path.join(output,'browser-results.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
  await call('Browser.close').catch(()=>{});
}finally{socket?.close();child.kill();}
