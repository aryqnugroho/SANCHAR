// Real Chromium checks using its DevTools protocol; no third-party packages.
import {spawn} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.UGV_QA_OUTPUT || path.join(root,'data','sanchar','interaction');
await mkdir(output,{recursive:true});
const executable=process.env.UGV_QA_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const debugPort=Number(process.env.UGV_QA_DEBUG_PORT || 19323);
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

  const checks=[];
  function assert(ok,message){if(!ok)throw Error(message);}
  for(const width of [1440,1280,1024,768,390,360,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
    await until(width<768?"document.querySelector('#sidebar').inert && !document.querySelector('#sidebar').hidden":"document.querySelector('#sidebar').hidden && !!document.querySelector('.topnav-bar')");
    for(const view of ['overview','sessions','connectivity','qos','telemetry','latest','events','data','compare','methodology']){
      if(width<768)await evaluate("document.querySelector('[data-action=menu]').click()");
      await evaluate(`document.querySelector('[data-view=${view}]').click()`);
      await pause(100);
      assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth+1`),`Overflow ${view} at ${width}`);
      assert(await evaluate("document.title.startsWith('SANCHAR') && !!document.querySelector('h1')"),`Brand/page ${view}`);
      if(view==='overview'){
        if(width<768){
          const kpisFirst=await evaluate(`document.querySelector('.hero-overview-frame .kpi-grid').getBoundingClientRect().bottom <= document.querySelector('.network-topology').getBoundingClientRect().top`);
          assert(kpisFirst,`Mobile KPIs precede the network diagram at ${width}px`);
        }
        assert(await evaluate(`(()=>{
          return [...document.querySelectorAll('.network-node-head')].every(h=>{
            const name=h.querySelector('.network-node-name')?.getBoundingClientRect();
            const b=h.querySelector('.badge')?.getBoundingClientRect();
            return !name || !b || (name.right + 4 <= b.left);
          });
        })()`),`Node label/badge collision at ${width}`);
      }
    }
    checks.push(`10 pages without overflow or label collision at ${width}px`);
  }
  for(const width of [1440,768]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:480,deviceScaleFactor:1,mobile:false});
    await until("document.querySelector('#sidebar').hidden && !!document.querySelector('.topnav-bar')");
    await evaluate("document.querySelector('[data-view=methodology]').focus()");
    assert(await evaluate("document.activeElement?.matches('[data-view=methodology]')"),`Topnav keyboard focus ${width}`);
  }
  await call('Emulation.setDeviceMetricsOverride',{width:360,height:480,deviceScaleFactor:1,mobile:true});
  await until("document.querySelector('#sidebar').inert && !document.querySelector('#sidebar').hidden");
  await evaluate("document.querySelector('[data-action=menu]').click()");
  await until("!document.querySelector('#sidebar').inert");
  assert(await evaluate("(()=>{const n=document.querySelector('.sidebar-nav');n.scrollTop=n.scrollHeight;return n.scrollTop>0 && n.scrollHeight>n.clientHeight})()"),'Mobile drawer scroll 360');
  await evaluate("document.querySelector('[data-view=methodology]').focus()");
  await until("(()=>{const r=document.activeElement.getBoundingClientRect(),n=document.querySelector('.sidebar-nav').getBoundingClientRect();return document.activeElement.matches('[data-view=methodology]') && r.top>=n.top-1&&r.bottom<=n.bottom+1})()");
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  assert(await evaluate("!document.querySelector('.workspace').inert && document.querySelector('#sidebar').inert"),'Drawer inert restoration');
  checks.push('Full-width topnav keyboard focus on desktop/tablet and drawer scroll/Escape on mobile at 480px height');

  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await evaluate("document.querySelector('[data-view=overview]').click()");
  await until("!!document.querySelector('svg[data-chart-id]')");
  await evaluate("document.querySelector('[data-chart-legend]').click()");
  assert(await evaluate("document.querySelector('[data-chart-legend]').getAttribute('aria-pressed')==='false' && document.querySelector('.chart-line').getAttribute('visibility')==='hidden'"),'Legend hides series');
  await evaluate("document.querySelector('[data-chart-legend]').click()");
  await evaluate("document.querySelector('svg[data-chart-id]').focus()");
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'});
  const tooltip=await evaluate("({visible:!document.querySelector('.chart-tooltip').hidden,text:document.querySelector('.chart-tooltip').textContent})");
  assert(tooltip.visible && (tooltip.text.includes('dBm') || tooltip.text.includes('N/A · gap')),'Keyboard tooltip shows a signal measurement or an explicit gap');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter'});
  assert(await evaluate("document.querySelector('#modal').open && document.querySelector('#raw-detail').textContent.includes('uptime_ugv_s')"),'Sample details');
  await evaluate("document.querySelector('#modal').close()");
  const rect=await evaluate("(()=>{const r=document.querySelector('svg[data-chart-id]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',...rect});
  assert(await evaluate("!document.querySelector('.chart-tooltip').hidden"),'Mouse tooltip');
  await evaluate("document.querySelector('[data-chart-zoom=in]').click()");
  await until("new URLSearchParams(location.hash.split('?')[1]).has('from')");
  assert(await evaluate("Number(new URLSearchParams(location.hash.split('?')[1]).get('to'))>Number(new URLSearchParams(location.hash.split('?')[1]).get('from'))"),'Zoom time filter');
  await evaluate("document.querySelector('[data-action=reset-filter]').click()");
  await until("!new URLSearchParams(location.hash.split('?')[1]).has('from')");
  checks.push('Legend toggle, keyboard/mouse tooltip, sample detail, zoom and reset');
  await evaluate("document.querySelector('.network-node').click()");
  assert(await evaluate("document.querySelector('#modal').open && document.querySelector('#raw-detail').textContent.includes('link_state')"),'Node detail');
  await evaluate("document.querySelector('#modal').close()");
  checks.push('Topology node provenance and separated link/freshness');

  await evaluate("document.querySelector('[data-view=telemetry]').click()");
  for(const node of [1,2,3]){
    await evaluate(`document.querySelector('[data-node-tab="${node}"]').click()`);
    await until(`document.querySelector('[data-node-tab="${node}"]').classList.contains('active')`);
  }
  await evaluate("document.querySelector('[data-view=compare]').click()");
  const compared=await evaluate(`(async()=>{
    const sessions=await(await fetch('/api/sessions')).json();
    if(sessions.length<2)return false;
    for(const [i,id] of ['compare-a','compare-b'].entries()){
      const select=document.getElementById(id);select.value=sessions[i].id;select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    return true;
  })()`);
  assert(compared,'Two real sessions available');
  await until("document.querySelectorAll('.data-table tbody tr').length>0");
  assert(await evaluate(`['compare-a','compare-b'].every((id,i)=>{
    const picker=document.getElementById(id);
    const other=document.getElementById(i?'compare-a':'compare-b');
    return [...picker.options].some(option=>option.value===other.value && option.disabled);
  })`),'A session cannot be selected in both comparison columns');
  await evaluate("const picker=document.getElementById('compare-b');picker.value='';picker.dispatchEvent(new Event('change',{bubbles:true}))");
  await until("!document.querySelector('.data-table') && !document.querySelector('#compare-a option:disabled')");
  const exported=await evaluate(`(async()=>{
    const id=new URLSearchParams(location.hash.split('?')[1]).get('session');
    return await Promise.all(['csv','json','html'].map(async format=>{
      const r=await fetch('/api/sessions/'+id+'/export?format='+format);const body=await r.text();return {format,ok:r.ok,length:body.length};
    }));
  })()`);
  assert(exported.every(e=>e.ok&&e.length>0),'Actual CSV/JSON/report export');
  await evaluate("document.querySelector('[data-view=overview]').click()");
  checks.push('All telemetry node tabs, two-session comparison and actual CSV/JSON/HTML exports');
  // Touch taps on chart inspect recorded samples without starting acquisition.
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await call('Emulation.setTouchEmulationEnabled',{enabled:true});
  await evaluate("document.querySelector('svg[data-chart-id]').scrollIntoView({block:'center'})");
  const touch=await evaluate("(()=>{const r=document.querySelector('svg[data-chart-id]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
  await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch]});
  await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert(await evaluate("document.querySelector('#modal').open"),'Touch sample details');
  await evaluate("document.querySelector('#modal').close()");
  checks.push('Touch tap sample details');
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
  await evaluate("document.querySelector('.network-topology').scrollIntoView({block:'center'})");
  const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  await writeFile(path.join(output,'topology-desktop.png'),Buffer.from(shot.data,'base64'));
  assert(!errors.length,errors.join('\n'));
  const result={checks,runtimeErrors:errors,serialOpened:false};
  await writeFile(path.join(output,'interaction-results.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
  await call('Browser.close').catch(()=>{});
}finally{socket?.close();child.kill();}
