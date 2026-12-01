// Real Chromium checks using its DevTools protocol; no third-party packages.
import {spawn} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.UGV_QA_OUTPUT || path.join(root,'data','validation_fix_v2','browser');
await mkdir(output,{recursive:true});
const executable=process.env.UGV_QA_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const debugPort=Number(process.env.UGV_QA_DEBUG_PORT || 19322);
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
  // Only this disposable browser receives synthetic SSE and slow responses.
  // No capture endpoint is called and no physical UART is opened.
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.__qa={requests:0,completed:0,delay:0,charts:false,gap:false};
    const realFetch=window.fetch.bind(window);
    window.fetch=async (...args)=>{
      const analysis=String(args[0]).includes('/analysis');
      const request=analysis?++__qa.requests:0;
      const delay=__qa.delay;
      const response=await realFetch(...args);
      if(!analysis)return response;
      const body=await response.json();
      if(delay){await new Promise(r=>setTimeout(r,delay));body.overview.telemetry=10000+request;}
      if(__qa.charts){
        for(const node of Object.values(body.rssi)){node.raw=[];node.ema=[];}
        body.rssi['1'].raw=Array.from({length:187},(_,i)=>[i*7,-70,'RUN','BOOT',__qa.gap&&i>93?2:1]);
      }
      __qa.completed++;
      return new Response(JSON.stringify(body),{status:response.status,headers:response.headers});
    };
    window.EventSource=class extends EventTarget{
      constructor(){super();window.__qaEvents=this;}
      close(){}
    };
    window.__emit=()=>__qaEvents.dispatchEvent(new MessageEvent('update',{data:JSON.stringify(__qaUpdate)}));
  `});
  await call('Page.navigate',{url:process.env.UGV_QA_URL || 'http://127.0.0.1:8765/'});
  await until("document.querySelector('h1')?.textContent==='Ringkasan pengujian' && !!window.__qaEvents");
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const checks=[];
  await evaluate(`(async()=>{
    const sessions=await (await fetch('/api/sessions')).json();
    window.__qaUpdate={live:{active:false},sessions:sessions.map(s=>({id:s.id,revision:s.revision}))};
    window.__selected=new URLSearchParams(location.hash.split('?')[1]).get('session');
    window.__bump=()=>{__qaUpdate.sessions.find(s=>s.id===__selected).revision++;__emit();};
  })()`);

  // A completed archive should not be refetched for another session's updates.
  const baseline=await evaluate('__qa.requests');
  await evaluate("__qaUpdate.live={active:true,status:'recording',records:42,session_id:'OTHER'};__emit()");
  await pause(750);
  if(await evaluate('__qa.requests')!==baseline)throw Error('Archived analysis refetched for another live session');
  checks.push('archive refresh is scoped to selected revision');

  await evaluate("window.__input=document.querySelector('#time-from');__input.focus();__input.value='999.25';__input.dispatchEvent(new Event('input',{bubbles:true}));__input.blur();__bump()");
  await pause(900);
  if(!await evaluate("document.querySelector('#time-from').value==='999.25' && document.querySelector('#time-from')===__input"))throw Error('Draft filter or input identity was lost');
  checks.push('unapplied filter and control identity survive live refresh');

  // Responses slower than the event cadence must still reach the display.
  await evaluate("__qa.delay=1200;window.__updates=setInterval(__bump,500);__bump()");
  await until("Number(document.querySelector('.kpi-value').textContent.replace(/[^0-9]/g,''))>=10000");
  const slow=await evaluate("({requests:__qa.requests,completed:__qa.completed,kpi:document.querySelector('.kpi-value').textContent})");
  await evaluate("clearInterval(__updates);__qa.delay=0");
  await pause(1800);
  checks.push('slow responses remain visible during concurrent SSE updates');

  await evaluate("__qa.charts=true;__bump()");
  await pause(900);
  const chart=await evaluate("(()=>{const d=document.querySelector('.chart-line').getAttribute('d');return {moves:(d.match(/M/g)||[]).length,lines:(d.match(/L/g)||[]).length};})()");
  if(chart.moves!==1||chart.lines!==186)throw Error('Downsampled continuous chart fragmented: '+JSON.stringify(chart));
  await evaluate("__qa.gap=true;__bump()");
  await until("(document.querySelector('.chart-line').getAttribute('d').match(/M/g)||[]).length===2");
  const realGap=await evaluate("(document.querySelector('.chart-line').getAttribute('d').match(/M/g)||[]).length");
  if(realGap!==2)throw Error('Real source gap was connected');
  checks.push('downsampled chart remains continuous and source gaps stay disconnected');

  const brush=await evaluate("(()=>{window.__svg=document.querySelector('[data-brush]').ownerSVGElement;__svg.scrollIntoView({block:'center'});const r=document.querySelector('[data-brush]').getBoundingClientRect();return {x:r.x+40,y:r.y+r.height/2,end:r.x+r.width/2};})()");
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:brush.x,y:brush.y,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:brush.end,y:brush.y,buttons:1});
  await evaluate('__bump()');await pause(900);
  if(!await evaluate("__svg.isConnected && document.querySelector('[data-brush]').ownerSVGElement===__svg && __svg.querySelector('.chart-selection').getAttribute('visibility')==='visible'"))throw Error('Live render detached chart during selection');
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:brush.end,y:brush.y,button:'left',clickCount:1});
  await pause(900);
  if(!await evaluate("new URLSearchParams(location.hash.split('?')[1]).has('from') && document.querySelector('#time-to').value!==''"))throw Error('Chart range selection failed after live refresh');
  checks.push('chart brush survives live refresh and applies its selected range');
  await evaluate("document.querySelector('[data-action=reset-filter]').click()");await pause(900);
  if(!await evaluate("[document.querySelector('#time-from').value,document.querySelector('#time-to').value].every(v=>v==='')"))throw Error('Reset failed');

  await evaluate("__qaUpdate.live={active:false};__emit()");
  await until("!document.querySelector('[data-action=mp-options]').disabled");
  await evaluate("document.querySelector('[data-action=mp-options]').click()");
  await until("!document.querySelector('#mp-options-popover').hidden && !!document.querySelector('#capture-name')");
  await evaluate("window.__name=document.querySelector('#capture-name');__name.value='Retain capture draft';__name.dispatchEvent(new Event('input',{bubbles:true}));__bump()");
  await pause(900);
  if(!await evaluate("document.querySelector('#capture-name')===__name && __name.value==='Retain capture draft'"))throw Error('Capture form draft reset');
  checks.push('capture form draft survives updates without opening UART');
  if(errors.length)throw Error('Browser exceptions: '+errors.join('\n'));
  const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  await writeFile(path.join(output,'live.png'),Buffer.from(shot.data,'base64'));
  const result={checks,slow,chart,realGap,runtimeErrors:errors,physicalUartOpened:false};
  await writeFile(path.join(output,'regression-results.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
  await call('Browser.close').catch(()=>{});
}finally{socket?.close();child.kill();}
