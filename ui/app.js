// free signals: https://194-242-56-10.sslip.io/m/gh
'use strict';
const $=s=>document.querySelector(s), main=$('#main');
const paths={market:'M5 3v18m-2-13h4v8H3zm9-7v18m-2-14h4v6h-4zm9 0v18m-2-11h4v7h-4z',strategy:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zm6 6h4v4h-4zm-6 6h4v4H7z',validation:'M12 2l9 4v6q0 6-9 10Q3 18 3 12V6zM8 12l3 3 5-6',trades:'M3 4h18v16H3zm0 5h18M3 14h18M10 9v11',history:'M3 5v6h6M3 11a9 9 0 1 1 2 7m7-11v6l4 2',agents:'M6 7h12a3 3 0 0 1 3 3v9H3v-9a3 3 0 0 1 3-3zm6-5v5m-4 5v2m8-2v2',live:'M3 12h4l2-7 4 14 2-5h6',options:'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',arrow:'M4 12h16m-6-6 6 6-6 6',left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',download:'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6',play:'M6 3v18l15-9z'};
const icon=(k,size=17)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const views={market:'Market',live:'Live',options:'Options',strategy:'Strategy',validation:'Validation',prop:'Prop firms',trades:'Trades',history:'History',agents:'Agent access'};
let stopped=false;let view='market',info,access,cfg,preview,report,day='2022-12-30',zoom=120,revision=0,timer,paint=null,ticket=0,connected=true,busy=false,focusTrade=null,liveTimer=null,liveBusyId=0,liveBookTimer=null,liveBookReq=0,optTimer=null,optGen=0;
const esc=x=>String(x).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const num=(v,n=2)=>v==null?'—':Number(v).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n});
const usd=v=>v==null?'—':(v<0?'−':'')+'$'+num(Math.abs(v)),tone=v=>v<0?'bad':v>0?'good':'';
const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3)),hh=v=>[Math.floor(v/60),v%60].map(x=>String(x).padStart(2,'0')).join(':');
const tag=x=>'<span class="tag">'+x+'</span>',kv=(a,b)=>'<div class="kv"><span>'+a+'</span><strong>'+b+'</strong></div>',stat=(a,b,c='')=>'<div class="stat"><span class="label">'+a+'</span><b class="'+c+'">'+b+'</b></div>';
const btn=(text,go,cl='')=>'<button type="button" data-go="'+go+'" class="'+cl+'">'+text+'</button>';
const titleHTML=a=>{const t=a.split(' ');let last=t.pop();return t.length?t.join(' ')+' <em>'+last+'</em>':a};
const top=(a,b,tools='')=>'<div class="top"><div><div class="kicker">0'+(Object.keys(views).indexOf(view)+1)+' / '+views[view]+'</div><h1>'+titleHTML(a)+'</h1><p>'+b+'</p></div><div class="actions">'+tools+'</div></div>';
const card=x=>'<section class="card pad">'+x+'</section>',grid=(a,b)=>'<div class="grid"><div class="stack">'+a+'</div><aside class="stack">'+b+'</aside></div>';
const heads=a=>'<div class="table"><table><thead><tr>'+a.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>';
const tail='</tbody></table></div>';
const row=a=>'<tr>'+a.map(x=>'<td>'+x+'</td>').join('')+'</tr>';
const message=s=>{clearTimeout(timer);$('#toast').textContent=s;timer=setTimeout(()=>$('#toast').textContent='',5400)};
function ask(title,s,yes){return new Promise(resolve=>{let el=$('#confirm');$('#question').textContent=title;$('#explain').textContent=s;$('#yes').textContent=yes;el.returnValue='';el.onclose=()=>resolve(el.returnValue==='yes');$('#cancel').onclick=()=>el.close('');$('#yes').onclick=()=>el.close('yes');el.showModal()})}
async function api(name,args={}){
 const r=await fetch('/panel',{method:'POST',headers:{'Content-Type':'application/json','X-Qbit':'local'},body:JSON.stringify({name,arguments:args})});
 if(!r.ok)throw Error('Engine unavailable. Reopen QBitEngine.exe.');
 const v=await r.json();if(v.error)throw Error(v.error);return v.result
}
function csv(name,rows){
 const text=rows.map(r=>r.map(x=>'"'+String(x??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function nav(){
 $('#nav').innerHTML=Object.entries(views).map(([k,v])=>btn(v,k,view===k?'active':'')).join('');
 $('#status').textContent=connected?((info.dataset.synthetic&&!['live','options'].includes(view)?'Synthetic demo · ':'')+(access.allow?'Agent runs enabled':'Local engine')):'Disconnected';
 $('#status').className='status '+(!connected?'bad':access.allow?'gold':'')
}
function show(v){if(!info||stopped)return;view=v;history.replaceState(null,'',v==='market'?'/':'/#'+v);nav();paint=null;ticket++;clearTimeout(liveTimer);liveTimer=null;liveBusyId=0;clearTimeout(liveBookTimer);liveBookTimer=null;liveBookReq++;clearTimeout(optTimer);optTimer=null;optGen++;window.scrollTo(0,0);
 ({market,live,options,strategy,validation,prop,trades,agents,history:historyView})[v]()}
document.addEventListener('click',e=>{const k=e.target.closest('[data-go]')?.dataset.go;if(k)show(k)});
window.addEventListener('resize',()=>paint?.());
window.addEventListener('unhandledrejection',e=>message(e.reason?.message||'Request failed.'));
const maxDay=()=>access.reserve?info.dataset.last:info.defaults.end;
function summary(c){
 const a=minute(c.range_start);
 return '<div class="between"><h2>Opening range</h2>'+tag('ORB')+'</div><div class="range"><span class="label blue">New York · '+c.range_minutes+' min</span><div class="big">'+c.range_start+' → '+hh(a+c.range_minutes)+'</div><small>'+(c.entry==='close'?'Close outside · next open':'First break · one tick beyond')+'</small></div>'+
 kv('Direction',({both:'Long & short',long:'Long only',short:'Short only'})[c.direction])+kv('Entries before',c.entry_cutoff+' ET')+kv('Stop',c.stop==='fixed'?c.stop_points+' pts':c.stop==='edge'?'Opposite edge':'Midpoint')+kv('Target',c.target_r?c.target_r+'R':'Disabled')+kv('Flatten',c.flatten+' ET')+kv('Trades per day','Up to 1')
}
async function market(){
 const id=ticket;let p;
 try{p=await api('preview_bars',{date:day,limit:390})}catch(e){
 if(id!==ticket)return;
 if(preview&&preview.date<=maxDay()&&preview.date!==day){day=preview.date;message(e.message);market();return}
 main.innerHTML=card('<h2>No preview</h2><p>'+esc(e.message)+'</p><br>'+btn('Return to latest session','market'));day=info.defaults.end;return}
 if(id!==ticket)return;preview=p;
 const prev='<button class="icon" id="prev" title="Previous session" aria-label="Previous session" '+(!p.previous?'disabled':'')+'>'+icon('left')+'</button>';
 const next='<button class="icon" id="next" title="Next session" aria-label="Next session" '+(!p.next||p.next>maxDay()?'disabled':'')+'>'+icon('right')+'</button>';
 const controls=prev+'<input aria-label="Trading date" id="date" type="date" value="'+day+'" min="'+info.dataset.first+'" max="'+maxDay()+'">'+next+'<button id="savebars">'+icon('download')+' CSV</button>';
 const a=minute(cfg.range_start),end=a+cfg.range_minutes,range=p.bars.filter(b=>minute(b[0])>=a&&minute(b[0])<end);
 const complete=range.length===cfg.range_minutes,high=complete?Math.max(...range.map(b=>b[2])):null,low=complete?Math.min(...range.map(b=>b[3])):null;
 const warning=(p.flagged?'<div class="callout warn">Databento flagged this date as degraded.</div>':'')+(p.missing.length?'<div class="callout warn">'+p.missing.length+' minutes absent from the daytime window. No bars were filled.</div>':'');
 const chart='<section class="card"><div class="between charthead"><div class="hero"><div class="symbol">NQ</div><div><h2>E-mini Nasdaq-100</h2><small>'+esc(p.contract)+' &nbsp; / &nbsp; 1-minute bars</small></div></div><div class="seg">'+[[60,'1h'],[120,'2h'],[390,'Session']].map(([n,v])=>'<button data-zoom="'+n+'" class="'+(zoom===n?'selected':'')+'">'+v+'</button>').join('')+'</div></div><div class="legend" id="legend"></div><canvas class="candles" id="bars" aria-label="NQ candlesticks and volume"></canvas><div class="between chartfoot"><span><i class="swatch"></i>Opening range &nbsp; '+cfg.range_start+' – '+hh(end)+'</span><span>Volume &nbsp; · &nbsp; New York (ET)</span></div></section>';
 let note=focusTrade&&focusTrade.date===day?'<div class="callout">'+esc(focusTrade.side)+' · '+focusTrade.entry_time+' at '+num(focusTrade.entry)+' → '+focusTrade.exit_time+' at '+num(focusTrade.exit)+' · '+focusTrade.reason+' &nbsp; '+usd(focusTrade.net)+'</div>':'';
 const stats='<div class="card stats">'+stat('Range high',num(high))+stat('Range low',num(low))+stat('Width',complete?num(high-low)+' pts':'—')+stat('Range volume',complete?num(range.reduce((v,b)=>v+b[5],0),0):'—')+'</div>';
 const side=card(summary(cfg)+'<br>'+btn('Edit strategy '+icon('arrow'),'strategy','wide primary'))+card('<div class="between"><h3>Source data</h3><span class="chip">SHA-256 verified</span></div><br>'+kv('NQ · 1 minute',num(info.dataset.rows,0)+' bars')+kv('Accessible through',maxDay())+kv('Agent runs',access.allow?'Enabled':'Off')+'<p class="sub">'+(info.dataset.synthetic?'Simulated prices · 10 sessions':'Local CSV · Unadjusted prices')+'</p>');
 main.innerHTML=top('Market preview',info.dataset.synthetic?'Simulated NQ data · 10 sessions for exploring the engine.':'Explore a session without running the strategy.',controls)+grid(warning+note+chart+stats,side);
 $('#prev').onclick=()=>goDate(p.previous);$('#next').onclick=()=>goDate(p.next);$('#date').onchange=e=>{if(e.target.value)goDate(e.target.value)};
 $('#savebars').onclick=()=>csv('NQ_'+day,[[ 'date', 'contract',...p.columns],...p.bars.map(b=>[day,p.contract,...b])]);
 document.querySelectorAll('[data-zoom]').forEach(el=>el.onclick=()=>{zoom=+el.dataset.zoom;show('market')});
 candles(p,a,end,high,low)
}
function goDate(d){focusTrade=null;day=d;show('market')}
function context(canvas){
 const r=devicePixelRatio||1,w=canvas.clientWidth,h=canvas.clientHeight;
 if(canvas.width!==Math.round(w*r)||canvas.height!==Math.round(h*r)){canvas.width=Math.round(w*r);canvas.height=Math.round(h*r)}
 const g=canvas.getContext('2d');g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);g.font='11px Consolas,monospace';g.textAlign='left';g.setLineDash([]);
 const line=(x,y,X,Y,color,dash=[])=>{g.strokeStyle=color;g.setLineDash(dash);g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke();g.setLineDash([])};
 return {w,h,g,line}
}
function candles(p,a,end,high,low){
 const el=$('#bars'),start=zoom===390?570:Math.max(570,Math.min(a,960-zoom));
 const series=p.bars.filter(b=>minute(b[0])>=start&&minute(b[0])<start+zoom);
 let xPos=null;
 paint=()=>{
 const {g,w,h,line}=context(el);
 if(!series.length){g.fillStyle='#ddd8ce';g.fillText('No bars here. Choose Session to see the full day.',18,40);return}
 const W=w-92,dx=W/zoom,x=i=>15+i*dx,top=22,H=h-118,base=h-33;
 const max=Math.max(...series.map(b=>b[2])),min=Math.min(...series.map(b=>b[3])),vol=Math.max(...series.map(b=>b[5]));
 const pad=Math.max(1,(max-min)*.06),ceil=max+pad,floor=min-pad,y=v=>top+(ceil-v)*H/(ceil-floor);
 for(let i=0;i<=5;i++){let price=ceil-(ceil-floor)*i/5,Y=y(price);line(15,Y,w-72,Y,'#2a2824');g.fillStyle='#99958c';g.fillText(num(price),w-65,Y+4)}
 for(let i=0;i<zoom;i+=zoom===390?(w<660?90:60):(w<600?30:15)){line(x(i),top,x(i),base,'#1f1e1b');g.fillStyle='#99958c';g.fillText(hh(start+i),x(i)-8,h-11)}
 const left=x(a-start),right=x(Math.min(zoom,end-start));g.fillStyle='#ff5a3617';g.fillRect(left,top,right-left,H);line(right,top,right,base,'#ff5a36',[4,5]);
 if(high!==null)for(let v of [high,low])if(v<=ceil&&v>=floor)line(left,y(v),w-78,y(v),'#e69075',[5,5]);
 for(const b of series){
 const X=x(minute(b[0])-start+.5),color=b[4]>=b[1]?'#dfdcd4':'#ff5a36',ww=Math.max(1,dx*.68);
 line(X,y(b[2]),X,y(b[3]),color);g.fillStyle=color;g.fillRect(X-ww/2,Math.min(y(b[1]),y(b[4])),ww,Math.max(1,Math.abs(y(b[1])-y(b[4]))));
 g.fillStyle=color+'80';g.fillRect(X-ww/2,base-60*b[5]/vol,ww,60*b[5]/vol)
 }
 const last=series.at(-1),closeY=y(last[4]);g.fillStyle=last[4]>=last[1]?'#dfdcd4':'#ff5a36';g.fillRect(w-75,closeY-9,75,18);g.fillStyle='#0a0a0a';g.fillText(num(last[4]),w-69,closeY+4);
 if(focusTrade?.date===day){for(const [t,px,label] of [[focusTrade.entry_time,focusTrade.entry,'IN'],[focusTrade.exit_time,focusTrade.exit,'OUT']]){const X=x(minute(t)-start+.5);if(X>14&&X<w-77){g.fillStyle='#fed88f';g.beginPath();g.arc(X,y(px),4,0,7);g.fill();g.fillText(label,X+5,y(px)-7)}}}
 const j=xPos==null?null:Math.floor((xPos-15)/dx),selected=series.find(b=>minute(b[0])===start+j&&j!==null);
 if(selected)line(x(j+.5),top,x(j+.5),base,'#d5cfc388',[3,3]);
 const b=selected||last;
 $('#legend').innerHTML='<span>'+b[0]+' ET</span>'+['O','H','L','C','Vol'].map((s,i)=>'<span class="'+(i===3?tone(b[4]-b[1]):'')+'"><i>'+s+'</i> '+num(b[i+1],i===4?0:2)+'</span>').join('')
 };
 el.onpointermove=e=>{xPos=e.offsetX;paint?.()};el.onpointerleave=()=>{xPos=null;paint?.()};paint()
}
const field=(k,name,kind='number',extra='')=>'<label>'+name+(Array.isArray(kind)?'<select name="'+k+'">'+kind.map(([key,v])=>'<option value="'+key+'" '+(cfg[k]===key?'selected':'')+'>'+v+'</option>').join('')+'</select>':'<input required name="'+k+'" type="'+kind+'" value="'+esc(cfg[k])+'" '+extra+'>')+'</label>';
function strategy(){
 const dateAttrs='min="'+info.dataset.first+'" max="'+maxDay()+'"';
 const form='<form id="config" class="stack">'+card('<div class="between"><h2>Opening range breakout</h2>'+tag('New York time')+'</div><div class="fields">'+
 field('range_start','Range starts','time')+field('range_minutes','Duration (min)','number','min="1" max="180"')+field('direction','Direction',[['both','Long & short'],['long','Long only'],['short','Short only']])+
 field('entry','Breakout trigger',[['close','Close → next open'],['touch','Break by one tick']])+field('entry_cutoff','Entries before','time')+field('flatten','Flatten at open','time')+'</div>')+
 card('<h2>Risk & execution</h2><div class="fields">'+field('stop','Stop placement',[['edge','Opposite edge'],['mid','Range midpoint'],['fixed','Fixed points']])+field('stop_points','Fixed distance (pts)','number','min=".25" max="5000" step=".25"')+field('target_r','Target (R) · 0 disables','number','min="0" max="20" step=".1"')+
 field('contracts','Contracts','number','min="1" max="100"')+field('fee_side','Fee per side ($ / contract)','number','min="0" max="1000" step=".01"')+field('slip_ticks','Slippage (ticks / side)','number','min="0" max="100"')+'</div><p class="sub">Targets use entry-to-stop distance before costs. Stop first if both levels are touched. Slippage is charged on each side.</p>')+
 card('<h2>Test period</h2><div class="fields">'+field('start','First date','date',dateAttrs)+field('split','Validation begins','date',dateAttrs)+field('end','Last date','date',dateAttrs)+'</div><br><label class="row"><input type="checkbox" name="exclude_flagged" '+(cfg.exclude_flagged?'checked':'')+'> Exclude source-flagged dates</label><p class="sub">Use the same settings before and after the split. Only observed daytime sessions are included.</p>')+'</form>';
 main.innerHTML=top('Strategy editor','Configure a single position per day. Changes stay in this tab until you run.', '<button id="reset">Restore preset</button>')+grid(form,'<section class="card pad" id="setup"></section>'+card('<h3>Execution assumptions</h3><p>Unadjusted NQ prices. One tick is 0.25 points or $5 per contract. Exits use stop, target or the flatten bar open.</p><p>Missing bars during a position make its outcome unresolved. Review exclusions before relying on results.</p>'));
 const el=$('#config');
 function refresh(){
 for(const f of el.elements){if(!f.name)continue;cfg[f.name]=f.type==='number'?f.valueAsNumber:f.type==='checkbox'?f.checked:f.value}
 el.elements.stop_points.disabled=cfg.stop!=='fixed';
 if(cfg.stop!=='fixed'&&!(cfg.stop_points>0)){cfg.stop_points=20;el.elements.stop_points.value=20}
 $('#setup').innerHTML=summary(cfg)+'<hr>'+kv('Round-trip cost',usd(2*cfg.contracts*(cfg.fee_side+cfg.slip_ticks*5)))+'<br><button type="button" id="run" class="primary wide">'+icon('play')+' Run backtest</button><br><br><button class="wide" id="dry">Check setup only</button><div id="checked"></div>';
 $('#dry').onclick=async()=>{if(!el.reportValidity())return;const q=await api('prepare_orb',{config:cfg});$('#checked').innerHTML='<p class="good">Valid · '+num(q.observed_days,0)+' observed days. No simulation run.</p>'};
 $('#run').onclick=async()=>{
 if(!el.reportValidity()||busy)return;
 const plan=await api('prepare_orb',{config:cfg});
 if(!await ask(info.dataset.synthetic?'Run on simulated prices?':'Run this historical simulation?',plan.config.start+' through '+plan.config.end+'. The run will be saved in History. Repeated validation on the same dates can bias your results.','Run backtest'))return;
 busy=true;try{report=await api('run_orb',{config:plan.config});show('validation')}finally{busy=false}
 };
 }
 el.oninput=refresh;el.onsubmit=e=>e.preventDefault();refresh();
 $('#reset').onclick=()=>{cfg={...info.defaults};show('strategy')}
}
function empty(title,desc){
 main.innerHTML=top(title,desc)+card('<div class="empty">'+icon(view,40)+'<h2>No run selected</h2><p>Set up an opening range breakout or open a saved result. Previews and parameter checks do not create trials.</p><div class="row" style="justify-content:center">'+btn('Open strategy','strategy','primary')+btn('View history','history')+'</div></div>')
}

/* Reporting and evaluations */
function trades(){
 if(!report)return empty('Trade ledger','Inspect entries, exits and costs for one selected trial.');
 const r=report,keys=['date','contract','side','signal','entry_time','entry','stop','target','exit_time','exit','reason','ambiguous','gross','costs','net','validation'];
 main.innerHTML=top('Trade ledger',r.trades.length+' trades · Trial '+r.trial.id+' · New York time','<button id="export">'+icon('download')+' Export trades</button>')+'<section class="card"><div class="row pad"><input id="filter" aria-label="Search date or side" placeholder="Filter date, side, exit…"><span id="matches" class="sub"></span></div><div id="ledger"></div></section>';
 $('#export').onclick=()=>csv('NQ_'+r.trial.id,[keys,...r.trades.map(t=>keys.map(k=>t[k]))]);
 function draw(){
 const q=$('#filter').value.toLowerCase();let count=0;
 $('#ledger').innerHTML=heads(['Date','Contract','Side','Entry ET','Entry','Stop','Target','Exit ET','Exit','Reason','Net','Period'])+r.trades.map((t,i)=>{
 if(![t.date,t.side,t.reason,t.contract].join(' ').toLowerCase().includes(q))return '';count++;
 return row(['<button data-trade="'+i+'">'+t.date+'</button>',t.contract,t.side,t.entry_time,num(t.entry),num(t.stop),num(t.target),t.exit_time,num(t.exit),t.reason+(t.ambiguous?' *':''),'<span class="'+tone(t.net)+'">'+usd(t.net)+'</span>',t.validation?'Validation':'Discovery'])
 }).join('')+tail;
 $('#matches').textContent=count+' rows · Select a date to inspect the session. * Ambiguous bar'
 }
 $('#ledger').onclick=e=>{const i=e.target.closest('[data-trade]')?.dataset.trade;if(i!==undefined){focusTrade=r.trades[+i];day=focusTrade.date;cfg={...r.trial.config};zoom=390;show('market')}};
 $('#filter').oninput=draw;draw()
}
async function loadRun(id){report=await api('read_run',{id});analysisTab='Evidence';segment='validation';show('validation')}
async function historyView(){
 const id=ticket;const {trials}=await api('list_runs');if(id!==ticket)return;
 main.innerHTML=top('Trial history',trials.length+' visible trials · Configuration recorded before evaluation.',btn('New setup','strategy','primary'))+
 (trials.length?'<section class="card">'+heads(['Created locally','Origin','Window','Range','Trades','Net','Report'])+trials.map(t=>row([new Date(+t.id).toLocaleString(),t.origin,t.config.start+' – '+t.config.end,t.config.range_minutes+'m',t.stats?.n??'—',usd(t.stats?.net),t.stats?'<button data-run="'+t.id+'">Inspect</button>':'Incomplete'])).join('')+tail+'</section>':card('<div class="empty">'+icon('history',40)+'<h2>No saved trials</h2><p>Simulations started here or by an authorized agent will appear in this register.</p></div>'));
 document.querySelectorAll('[data-run]').forEach(el=>el.onclick=()=>loadRun(el.dataset.run))
}
function agents(){
 const map=info.tools.map(t=>'<details><summary><code>'+t.name+'</code></summary><p>'+esc(t.description)+'</p><pre>'+esc(JSON.stringify(t.inputSchema,null,2))+'</pre></details>').join('');
 const a=card('<div class="between"><h2>Local agent bridge</h2><span class="chip">MCP · stdio</span></div><p>Connect a model through a local MCP client or the command line. Keep this app open. The model provider is chosen in your client.</p><hr><h3>1 &nbsp; Connect a client</h3><p>Use mcp.json in the QBitEngine folder or select QBitEngine.exe as the program with the argument <code>mcp</code>. Only connect trusted clients. A cloud model may receive the market data its client requests.</p><hr><h3>2 &nbsp; Preview data or stage this setup</h3><p>Paste a request like this into your connected agent.</p><pre id="prompt">Use QBitEngine preview_bars with date '+day+' and show=true. Inspect the data only. Do not run a simulation.</pre><div class="row"><button id="copy">Copy prompt</button><button id="copyConfig">Copy current ORB JSON</button></div>')+card('<h2>Tool map</h2><p>Expand a tool to inspect its exact inputs.</p><br>'+map);
 const b=card('<h2>Session permissions</h2><p>These switches apply to all local clients until the engine closes.</p><hr>'+kv('Preview & editor','Available')+kv('Agent simulations',access.allow?'Enabled':'Off')+'<button class="wide '+(access.allow?'':'primary')+'" id="allow">'+(access.allow?'Disable':'Enable')+' agent runs</button><hr><h3>Reserved dates</h3><p>January 2023 – April 2026</p><p>'+(access.exposed?'This period has been opened before. Treat it as research data.':'These dates are locked by default for independent evaluation.')+'</p><br><button class="wide" id="reserve">'+(access.reserve?'Lock reserved dates':'Open reserved dates')+'</button>')+card('<h3>Data connection</h3>'+kv('Data',info.dataset.synthetic?'Synthetic demo':'Local NQ file')+kv('Product','NQ · 1m')+kv('Time zone','New York')+kv('Server','127.0.0.1:38427')+'<p class="sub">Your engine has no broker connection. The CSV stays read-only.</p><br><button class="wide" id="stopServer">Stop local engine</button>');
 main.innerHTML=top('Agent access','Local tools, connection details and session permissions.')+grid(a,b);
 $('#stopServer').onclick=async()=>{if(!await ask('Stop the local engine?','All clients will disconnect. Reopen QBitEngine.exe to start a new session. Saved trials remain on disk.','Stop engine'))return;await api('shutdown');stopped=true;connected=false;nav();$('#nav').innerHTML='';main.innerHTML=card('<h2>Engine stopped</h2><p>Reopen QBitEngine.exe to start a new session.</p>')};
 $('#copy').onclick=async()=>{await navigator.clipboard.writeText($('#prompt').textContent);message('Prompt copied')};
 $('#copyConfig').onclick=async()=>{await navigator.clipboard.writeText(JSON.stringify({config:cfg,show:true},null,2));message('Setup copied')};
 for(const k of ['allow','reserve'])$('#'+k).onclick=async()=>{
 const next=!access[k];if(next&&!await ask(k==='allow'?'Enable agent runs?':'Expose reserved dates?',k==='allow'?'All local clients can launch simulations until disabled or the engine is closed. Results will be saved.':'All connected clients can preview these dates. Opening the period is recorded and cannot restore its independence.','Enable'))return;
 access=await api('permissions',{allow:access.allow,reserve:access.reserve,[k]:next});
 if(!access.reserve){if(day>maxDay()){day=maxDay();preview=null;focusTrade=null}if(cfg.end>maxDay())cfg={...info.defaults};if(report?.trial.config.end>maxDay())report=null}
 show('agents')
 }
}
async function poll(){
 try{
 const p=await api('poll',{view,date:day,config:cfg,id:report?.trial.id||null,active:!document.hidden});const changed=p.state.allow!==access.allow||p.state.reserve!==access.reserve;
 access=p.state;
 if(stopped)return;if(!connected){connected=true;nav()}
 if(changed){
 if(!access.reserve){if(day>maxDay()){day=maxDay();preview=null;focusTrade=null}if(cfg.end>maxDay())cfg={...info.defaults};if(report?.trial.config.end>maxDay())report=null}
 show(view)
 }
 if(p.event&&p.state.rev>revision){
 revision=p.state.rev;const e=p.event;
 if(e.id)await loadRun(e.id);else{if(e.config)cfg=e.config;if(e.date){day=e.date;focusTrade=null;zoom=390}show(e.view)}message('Workspace updated by local agent')
 }
 }catch{connected=false;nav()}finally{if(!stopped)setTimeout(poll,1800)}
}
async function start(){
 try{info=await api('describe_engine');access=info.access;cfg={...info.defaults};day=info.defaults.end;revision=0;show(Object.keys(views).includes(location.hash.slice(1))?location.hash.slice(1):'market');poll()}
 catch(e){$('#status').textContent='Unavailable';main.innerHTML=card('<h2>Engine unavailable</h2><p>'+esc(e.message)+'</p><br><button id="retry">Retry connection</button>');$('#retry').onclick=start}
}
start()

let capital=50000,segment='validation',analysisTab='Evidence',currentReview=null,reportList=[];
function fmt(v,t){
 if(v==null)return '—';
 if(t==='$')return usd(v);if(t==='int')return num(v,0);if(t==='%')return num(v)+'%';if(t==='p')return num(v,4);
 if(t==='r')return num(v)+'R';if(t==='min')return num(v,1)+' min';return num(v)
}
function outputFile(name,v){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(v,null,2)],{type:'application/json'}));a.download=name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
function trialOptions(){
 return '<select id="trialpick" aria-label="Saved trial">'+reportList.map(t=>'<option value="'+t.id+'" '+(report?.trial.id===t.id?'selected':'')+'>'+t.id.slice(-6)+' · '+t.config.range_minutes+'m / '+t.config.direction+' · '+new Date(+t.id).toLocaleDateString('en-GB')+'</option>').join('')+'</select>'
}
async function acquire(id){
 const records=(await api('list_runs')).trials.filter(t=>t.stats);
 if(id!==ticket)return false;reportList=records;
 if(!reportList.length){report=null;return true}
 if(!reportList.some(t=>t.id===report?.trial.id)){
 const r=await api('read_run',{id:reportList[0].id});if(id!==ticket)return false;report=r
 }
 return true
}
function wirePicker(){
 $('#trialpick').onchange=async e=>{const id=ticket;const r=await api('read_run',{id:e.target.value});if(ticket===id){report=r;show(view)}}
}
const riskGroups=[
 ['Risk-adjusted performance',[
 ['sharpe','Sharpe ratio'],['sortino','Sortino ratio'],['calmar','Calmar ratio'],['recovery','Recovery factor'],['vol_pct','Annualized volatility','%'],['annual_sigma','Annualized P&L volatility','$'],['downside','Annual downside deviation','$'],['day_sigma','Daily P&L standard deviation','$'],['skew','Daily skewness'],['excess','Excess kurtosis']]],
 ['Account & drawdown',[
 ['net','Net P&L','$'],['ending','Ending equity¹','$'],['min_balance','Minimum equity¹','$'],['account_return','Return on initial equity','%'],['cagr','Annualized growth','%'],['dd','Maximum drawdown','$'],['dd_pct','Maximum drawdown','%'],['current_dd','Ending drawdown','$'],['longest_dd','Longest underwater spell · days','int'],['underwater','Days underwater','%'],['ulcer','Ulcer index','%']]],
 ['Tail losses & stability',[
 ['var95','Daily VaR · 95%','$'],['es95','Expected shortfall · 95%','$'],['var99','Daily VaR · 99%','$'],['es99','Expected shortfall · 99%','$'],['best_63','Best rolling 63 sessions','$'],['worst_63','Worst rolling 63 sessions','$'],['positive_63','Positive 63-session windows','%'],['green','Positive months','%'],['best','Best trade','$'],['worst','Worst trade','$']]],
 ['Trade economics',[
 ['n','Trades','int'],['wins','Wins','int'],['losses','Losses','int'],['scratch','Break-even trades','int'],['win','Win rate','%'],['pf','Profit factor'],['payoff','Average win / average loss'],['mean','Expectancy per trade','$'],['daily','Mean per eligible day','$'],['median','Median trade','$'],['avg_r','Mean net R','r'],['median_r','Median net R','r'],['avg_win','Average winner','$'],['avg_loss','Average loser','$'],['win_streak','Longest winning streak','int'],['loss_streak','Longest losing streak','int'],['hold','Mean time between bars','min']]]
];
const comparison=(title,fields,r)=>'<section class="sheet"><h2>'+title+'</h2>'+heads(['Measure','Discovery','Validation','Full path'])+fields.map(([k,name,t])=>row([name,...['discovery','validation','all'].map(z=>'<span class="'+(z===segment?'chosen':'')+'">'+fmt(r[z][k],t)+'</span>')])).join('')+tail+'</section>';
const groups=(title,arr)=>'<section class="sheet"><h2>'+title+'</h2>'+heads(['Group','Trades','Win %','Net P&L','Avg trade','PF','Max DD'])+arr.map(({key,s})=>row([key,s.n,num(s.win,1),'<span class="'+tone(s.net)+'">'+usd(s.net)+'</span>',usd(s.mean),num(s.pf),usd(s.dd)])).join('')+tail+'</section>';
function metric(name,value,expl,cl=''){
 return '<div class="measure"><span>'+name+'</span><b class="'+cl+'">'+value+'</b><small>'+expl+'</small></div>'
}
function rationale(r,s){
 const block=s.block;
 const issues=s.exclusions['Unresolved position gap']||0;
 const context=segment==='validation'?'Validation':segment==='discovery'?'Discovery':'Full path';
 const title=!s.n?'No trades in this segment':s.zero?'Starting capital exhausted':!block?'Insufficient variation or history':block.high<0?'Negative mean in this sample':block.low<=0?'The interval includes zero':block.adjusted>=.05?'Evidence weakens after trial adjustment':'Positive estimate under the stated assumptions';
 const note=!s.n?'Change the segment or inspect the split date.':s.zero?'Equity reached zero or less on '+s.zero+'. Later results assume continued trading without a capital constraint.':!block?'At least 30 eligible sessions and nonzero daily variation are required.':context+' mean '+usd(s.daily)+' per session. The 95% block interval is '+usd(block.low)+' to '+usd(block.high)+'.';
 return '<div class="interpret"><div class="eyebrow">Evidence review</div><h2>'+title+'</h2><p>'+note+'</p><hr>'+kv('One-sided p',fmt(block?.p,'p'))+kv('Adjusted p · '+r.registered+' trials',fmt(block?.adjusted,'p'))+kv('Distinct setups',r.distinct)+kv('Unresolved positions',issues)+kv('Excluded sessions',s.invalid+' / '+s.observed)+'<p class="sub">Against zero net daily P&L. Reusing dates for selection can bias the result. A positive estimate alone cannot establish a repeatable edge.</p></div>'
}
function pathChart(s){
 const el=$('#riskplot'),path=s.path;let mx=null;
 if(!el||!path.length)return;
 paint=()=>{
 const {g,w,h,line}=context(el),W=w-99,H=h-66;
 const x=i=>12+W*i/path.length;
 const lo=Math.min(0,...path.map(p=>p[1])),hi=Math.max(0,...path.map(p=>p[1]));
 const y=v=>15+(hi-v)*H*.62/Math.max(hi-lo,1);
 const dd=v=>H*.73+20-v/Math.max(s.dd,1)*H*.26;
 const label=(v,x,y)=>{g.fillStyle='#aaa59a';g.fillText(v,x,y)};
 for(let i=0;i<=3;i++){const v=hi-i*(hi-lo)/3;line(12,y(v),W+12,y(v),'#292723');label('$'+num(v,0),W+19,y(v)+3)}
 line(12,y(0),W+12,y(0),'#756e62',[4,4]);line(12,dd(0),W+12,dd(0),'#39332c');
 label('Drawdown',W+19,dd(0)+5);label('−$'+num(s.dd,0),W+19,dd(-s.dd)+4);
 let last=0;
 for(const [i,v] of path.entries()){
 const X=x(i+1);line(x(i),y(last),X,y(v[1]),'#f2efe9');
 g.fillStyle='#ff5a3680';g.fillRect(x(i),dd(0),Math.max(1,W/path.length),dd(v[2])-dd(0));
 if(i&&v[0].slice(0,4)!==path[i-1][0].slice(0,4))line(X,15,X,h-35,'#ffffff18');
 last=v[1]
 }
 for(let j=0;j<=4;j++){const i=Math.floor(j*(path.length-1)/4);label(path[i][0].slice(0,7),x(i)-3,h-9)}
 const i=mx===null?path.length-1:Math.min(path.length-1,Math.max(0,Math.round((mx-12)/W*path.length)-1));
 if(mx!==null)line(x(i+1),12,x(i+1),h-30,'#ffb199',[3,3]);
 const b=path[i];$('#curveinfo').textContent=b[0]+'   /   Net '+usd(b[1])+'   /   DD '+usd(-b[2])+'   /   Day '+usd(b[3])
 };el.onpointermove=e=>{mx=e.offsetX;paint?.()};el.onpointerleave=()=>{mx=null;paint?.()};paint()
}
function heat(s){
 const keys=Object.keys(s.calendar),years=[...new Set(keys.map(k=>k.slice(0,4)))];const max=Math.max(1,...Object.values(s.calendar).map(Math.abs));
 return '<section class="sheet"><h2>Monthly net P&L <small>USD · partial periods included</small></h2>'+heads(['Year',...'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')])+years.map(y=>row([y,...Array.from({length:12},(_,i)=>{
 const v=s.calendar[y+'-'+String(i+1).padStart(2,'0')];return v==null?'—':'<span class="cell" title="'+usd(v)+'" style="background:rgba('+(v>=0?'139,188,131':'255,90,54')+','+(.07+.45*Math.abs(v)/max)+')">'+num(v,0)+'</span>'
 })])).join('')+tail+'</section>'
}
async function validation(){
 const id=ticket;main.innerHTML='<p class="kicker">Reading saved trial…</p>';
 if(!await acquire(id))return;
 if(!report)return empty('Validation report','Open a saved trial to review risk, uncertainty, stability and cost sensitivity.');
 const r=await api('validate_run',{id:report.trial.id,capital});if(id!==ticket)return;
 currentReview=r;if(!r[segment].days)segment='all';renderValidation(r)
}
function renderValidation(r){
 paint=null;
 const c=report.trial.config,s=r[segment],label={all:'Full path',discovery:'Discovery',validation:'Validation'};
 const tabs=['Evidence','All metrics','Stability','Stress tests','Data quality','Method'];
 let body='';
 const hero='<div class="measureGrid">'+metric('Sharpe ratio',num(s.sharpe),'Annualized · net')+metric('Sortino ratio',num(s.sortino),'Zero target')+metric('Calmar ratio',num(s.calmar),s.zero?'Capital exhausted':'Growth / max DD')+metric('Peak drawdown',fmt(s.dd_pct,'%'),usd(s.dd),'hot')+metric('Net P&L',usd(s.net),num(s.n,0)+' trades',tone(s.net))+metric('Expected shortfall',usd(s.es95),'Worst 5% of days')+'</div>';
 const warn=r.all.zero?'<div class="notice"><strong>Capital warning</strong> &nbsp; The full path crosses zero on '+r.all.zero+'. Each split starts independently at '+usd(capital)+'. Trades after depletion are hypothetical.</div>':'';
 if(analysisTab==='Evidence'){
 body='<div class="evidence"><div class="plot"><div class="between"><h2>Net P&L & drawdown</h2><small>'+s.days+' eligible sessions</small></div><div id="curveinfo" class="sub mono"></div><canvas id="riskplot" aria-label="Net equity path and underwater drawdowns"></canvas></div>'+rationale(r,s)+'</div>'+
 comparison('Discovery vs validation',[['mean','Trade expectancy','$'],['daily','Daily expectancy','$'],['sharpe','Sharpe'],['sortino','Sortino'],['win','Win rate','%'],['pf','Profit factor'],['dd_pct','Max drawdown','%'],['double_cost_net','Double costs','$'],['invalid','Excluded sessions','int']],r)
 }else if(analysisTab==='All metrics'){
 body=riskGroups.map(([t,f])=>comparison(t,f,r)).join('')+'<p>¹ The engine continues the fixed-size ledger through a capital breach to expose the full loss path. See Method for undefined ratios.</p>'
 }else if(analysisTab==='Stability'){
 body=heat(s)+groups('Calendar years',s.years)+groups('Direction',s.directions)+groups('Entry hour · New York',s.hours)+groups('Weekday',s.weekday)+groups('Exit reason',s.exits)+'<p>Each group uses its own chronological subset of closed trades. A small subgroup can be misleading. These are descriptive breakdowns, not independent tests.</p>'
 }else if(analysisTab==='Stress tests'){
 body=comparison('Costs & dependence on winners',[['gross','Before costs','$'],['cost','Total cost','$'],['cost_per_trade','Modeled round trip','$'],['breakeven_cost','Break-even cost per trade','$'],['net','Base net P&L','$'],['extra_tick','One more tick per side','$'],['double_cost_net','Double all costs','$'],['no_best5','Remove five best trades','$'],['no_best_month','Remove the best month','$'],['no_ambiguous','Remove ambiguous fills','$'],['worst_63','Worst 63 sessions','$']],r)+'<p>Scenarios change deductions or omit ledger rows. Orders and sizing stay fixed. Negative break-even cost means the gross result was already negative.</p>'
 }else if(analysisTab==='Data quality'){
 body=comparison('Coverage & execution',[['observed','Observed sessions','int'],['days','Eligible sessions','int'],['flat_days','Known no-trade days','int'],['invalid','Unknown or excluded','int'],['ambiguous','Ambiguous fills','int']],r)+
 '<div class="evidence">'+card('<h2>Exclusions · '+label[segment]+'</h2>'+Object.entries(s.exclusions).map(([k,v])=>kv(k,v)).join('')+'<br><button id="excluded">Download all skipped dates</button>')+
 card('<h2>Trial provenance</h2>'+kv('Original engine',report.trial.engine)+kv('Report engine',r.version)+kv('Trial',report.trial.id)+kv('Reserve opened',r.reserve_opened?'Yes':'No recorded exposure')+'<code>'+report.trial.dataset+'</code>')+'</div><p>Only dates with daytime bars are observed. Completely absent days are outside these counts. Six known gaps in 2014 cover June 12–13, September 23–25 and December 31. Unresolved positions can bias the results.</p>'
 }else{
 body='<div class="notes">'+[
 ['Risk-adjusted returns','Eligible daily net P&L divided by fixed starting capital. A no-trade session earns zero. Unknown outcomes are omitted. Sharpe uses sample deviation and Sortino uses the root mean square of negative returns over all eligible sessions. Both use √252 and zero as their hurdle. The ratios describe constant exposure, even if the account is depleted.'],
 ['Capital and drawdown','Each period restarts at the selected balance. Drawdown is measured at session close from the prior equity high including starting capital. The maximum dollar and percentage losses may occur on different dates. Ulcer index is RMS percentage drawdown. Calmar uses segment CAGR divided by maximum percentage drawdown. Growth needs a year and positive equity throughout.'],
 ['Evidence and search','2,000 seeded circular block resamples of five consecutive eligible sessions estimate a 95% interval for mean daily P&L. The one-sided p-value uses resampled means centered at zero under the null. Bonferroni multiplies by all visible registered attempts, including repeats. This is a sensitivity check. Adaptive searches, missing trades, regime changes and trials outside the register can still bias results.'],
 ['Tail risk and trade quality','Historical loss VaR is the least severe loss among the worst rounded-up 5% or 1% of sessions. Expected shortfall averages those losses. At least 20 or 100 observations are required. Net R divides trade P&L by initial stop risk. Hold time uses bar timestamps. Ratios with undefined denominators appear as a dash.'],
 ['Study design','The strategy is frozen across the configured split. Calendar years and overlapping 63-session windows measure stability. There is no rolling model fit. This analysis does not measure fill queues, intraday margin or market impact.']].map(([a,b])=>'<section><h2>'+a+'</h2><p>'+b+'</p></section>').join('')+'</div>'
 }
 main.innerHTML=top('Strategy validation','ORB '+c.range_minutes+'m · '+c.direction+' · '+c.entry+' entry · '+c.stop+' stop · '+(c.target_r?c.target_r+'R':'no target')+' · '+c.contracts+' NQ',trialOptions()+'<button id="exportStats">'+icon('download')+' JSON</button>'+btn('Trades →','trades','primary'))+
 '<div class="between settings"><div class="row"><div class="seg">'+Object.keys(label).map(k=>'<button data-scope="'+k+'" class="'+(k===segment?'selected':'')+'">'+label[k]+'</button>').join('')+'</div><small class="mono">'+(s.first?s.first+' → '+s.last:'No eligible dates')+'</small></div><form id="money" class="row"><label>Starting USD &nbsp; <input type="number" aria-label="Starting capital" id="balance" value="'+capital+'" min="1" max="10000000000" step=".01" required></label><button>Apply</button></form></div>'+
 hero+warn+'<div class="subnav">'+tabs.map(t=>'<button class="'+(analysisTab===t?'selected':'')+'" data-analysis="'+t+'">'+t+'</button>').join('')+'</div><div class="reportBody">'+body+'</div><details class="trialconfig"><summary>Saved configuration · trial '+r.id+'</summary><pre>'+esc(JSON.stringify(c,null,2))+'</pre><button id="toEdit">Load in strategy editor</button></details>';
 wirePicker();$('#toEdit').onclick=()=>{cfg={...c};show('strategy')};$('#money').onsubmit=e=>{e.preventDefault();capital=$('#balance').valueAsNumber;show('validation')};
 document.querySelectorAll('[data-analysis]').forEach(b=>b.onclick=()=>{analysisTab=b.dataset.analysis;renderValidation(r)});
 document.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{segment=b.dataset.scope;renderValidation(r)});
 $('#exportStats').onclick=()=>outputFile('validation_'+r.id,{trial:report.trial,analysis:r});
 if($('#excluded'))$('#excluded').onclick=()=>csv('exclusions_'+r.id,[['date','reason'],...report.skipped]);
 if(analysisTab==='Evidence')pathChart(s)
}


let choice=0,firmPlans=null,propSaved=null;
function planFields(p){
 const select=(k,t,options)=>'<label>'+t+'<select name="'+k+'">'+options.map(([id,txt])=>'<option value="'+id+'" '+(p[k]===id?'selected':'')+'>'+txt+'</option>').join('')+'</select></label>';
 const val=(k,t,min=0,max=10000000)=>'<label>'+t+'<input required name="'+k+'" type="number" min="'+min+'" max="'+max+'" value="'+p[k]+'"></label>';
 return val('balance','Starting balance ($)',1)+val('target','Profit target ($)',1)+val('drawdown','Maximum loss ($)',1)+
 select('mode','Floor enforcement',[['live','EOD · intraday'],['close','EOD · close'],['static','Static · live']])+val('lock','Lock above start ($) · −1 uncapped',-1)+val('consistency','Best day limit (%)',0,100)+
 val('daily','Daily loss ($)')+select('daily_mode','Daily loss action',[['off','Disabled'],['pause','Pause for day'],['hard','Fail attempt']])+val('cap','Daily profit cap ($)')+val('min_days','Minimum traded days',1,1000)+val('max_contracts','Maximum NQ contracts',0,1000)+val('deadline','Firm deadline (calendar days)',0,3650)
}
async function prop(){
 const id=ticket;
 if(!await acquire(id))return;
 if(!firmPlans)firmPlans=await api('prop_plans');
 if(id!==ticket)return;
 const p=firmPlans[choice],c=report?.trial.config;
 const saved=propSaved?.id===report?.trial.id&&propSaved?.choice===choice?propSaved:null;
 const d=saved?.request||{start:c&&c.split>=c.start&&c.split<=c.end?c.split:c?.start,end:c?.end,horizon:90,rolling:true};
 const trial=report?trialOptions():btn('New strategy','strategy');
 const ruleForm='<form id="challenge"><div class="between"><h2>'+p.firm+'</h2><button type="button" id="resetPlan">Reset rules</button></div><p>'+p.name+' · '+p.note+'</p><div class="fields">'+planFields(saved?.request.rules||p.rules)+'</div><p class="sub">Zero disables a cap, deadline or consistency limit. Lock 0 freezes the floor at starting balance once reached. Check your purchase terms before relying on any preset.</p><hr>'+
 (report?'<h2>Attempt sampling</h2><p>Saved trial '+report.trial.id+' · '+c.contracts+' NQ · '+c.start+' to '+c.end+'. Uses the original trades and costs.</p><div class="fields"><label>From<input type="date" required name="start" min="'+c.start+'" max="'+c.end+'" value="'+d.start+'"></label><label>Through<input type="date" required name="end" min="'+c.start+'" max="'+c.end+'" value="'+d.end+'"></label><label>Observe for (calendar days)<input required type="number" name="horizon" min="1" max="3650" value="'+d.horizon+'"></label></div><br><label class="row"><input type="checkbox" name="rolling" '+(d.rolling?'checked':'')+'> Start a fresh attempt every observed session</label><br><button class="primary wide" id="simulate">Simulate evaluation →</button>':'<p>Open a saved trial to simulate a challenge.</p>')+'</form>';
 main.innerHTML=top('Prop firms','Replay a saved trade ledger against evaluation rules. Funded and payout stages are excluded.',trial)+
 '<div class="firmGrid"><aside class="firmList"><div class="eyebrow">Evaluation plans / $50K</div>'+firmPlans.map((a,i)=>'<button data-firm="'+i+'" class="'+(choice===i?'selected':'')+'"><span>'+a.firm+'</span><small>'+a.name+'</small></button>').join('')+'</aside><div class="stack">'+card(ruleForm)+'</div><aside class="stack">'+
 card('<div class="eyebrow">Current thresholds</div><div id="limits"></div><hr><h3>Plan sources</h3><p class="sub">Checked December 15, 2026</p>'+p.links.map((l,i)=>'<a class="ref" href="'+l+'" rel="noreferrer" target="_blank">'+(i?'Additional rules':'Official plan')+' ↗</a>').join(''))+
 card('<h3>Model limits</h3><p>Uses saved fills and conservative minute extremes. Open risk includes round-trip costs. A daily pause assumes liquidation at the limit. The EOD floor updates after each day. Intraday enforcement checks open losses against that floor. Profit caps apply to settled P&L.</p><p>Overlapping attempts share trades. Results cannot certify a firm pass. News, activity, conduct, holiday and platform rules require separate checks.</p>')+'</aside></div><div id="outcome"></div>';
 if(report)wirePicker();
 document.querySelectorAll('[data-firm]').forEach(b=>b.onclick=()=>{choice=+b.dataset.firm;propSaved=null;show('prop')});
 $('#resetPlan').onclick=()=>{propSaved=null;show('prop')};
 const form=$('#challenge');
 function readRules(){return Object.fromEntries(Object.keys(p.rules).map(k=>[k,typeof p.rules[k]==='number'?form.elements[k].valueAsNumber:form.elements[k].value]))}
 function change(){const r=readRules();$('#limits').innerHTML='<h2>'+(JSON.stringify(r)===JSON.stringify(p.rules)?'Plan preset':'Custom scenario')+'</h2><br>'+kv('Target balance',usd(r.balance+r.target))+kv('Starting floor',usd(r.balance-r.drawdown))+kv('Best day',r.consistency?r.consistency+'%':'No cap')+kv('Size limit',r.max_contracts?r.max_contracts+' NQ':'Unchecked')+kv('Trading days¹',Math.max(r.min_days,r.consistency?Math.ceil(100/r.consistency):1))+'<small>¹ Effective minimum including consistency.</small>';
 $('#outcome').innerHTML=''}
 form.oninput=()=>{propSaved=null;change()};change();
 if(saved)renderAttempts(saved);
 form.onsubmit=async e=>{
 e.preventDefault();if(!report||busy)return;
 const request={id:report.trial.id,rules:readRules(),start:form.elements.start.value,end:form.elements.end.value,rolling:form.elements.rolling.checked,horizon:form.elements.horizon.valueAsNumber,limit:6000};
 if(!await ask('Simulate '+p.firm+'?', 'Apply these rules to saved trades without generating new orders. The output is an estimate.','Simulate'))return;
 busy=true;try{
 const result=await api('simulate_prop',request);if(id!==ticket)return;
 propSaved={request,result,id:request.id,choice};renderAttempts(propSaved);$('#outcome').scrollIntoView({behavior:'smooth'})
 }finally{busy=false}
 }
}
function renderAttempts(saved){
 const {result:r,request,choice}=saved,el=$('#outcome');
 const list=r.outcomes;
 el.innerHTML='<div class="between"><h2>Modeled outcomes</h2><button id="propdownload">Export JSON</button></div><div class="measureGrid">'+
 metric('Pass share',fmt(r.rate,'%'),r.decided+' decided')+metric('Pass',r.counts.Pass||0,r.total+' starts')+metric('Breach',r.counts.Breach||0,'Rule violations')+metric('Expired',r.counts.Expired||0,'Deadline')+metric('Uncertain',r.counts.Uncertain||0,'Missing or ambiguous')+metric('Incomplete',r.counts.Incomplete||0,'Window ended')+'</div>'+
 '<p>Median days to pass · '+num(r.median_days,1)+' &nbsp; / &nbsp; '+r.basis+'</p><div id="pathDetail"></div><section class="sheet"><h2>Attempt register</h2>'+heads(['Start','Through','Status','Reason','Days traded','Pauses','Net','Required'])+list.map((x,i)=>row(['<button data-attempt="'+i+'">'+x.start+'</button>',x.end,'<span class="'+(x.status==='Pass'?'good':x.status==='Breach'?'hot':'')+'">'+x.status+'</span>',x.reason,x.trading_days,x.pauses,usd(x.net),usd(x.needed)])).join('')+tail+'</section>';
 function trace(v){$('#pathDetail').innerHTML='<section class="sheet"><h2>Attempt · '+v.start+' <small>'+v.status+' / '+v.reason+'</small></h2>'+(!v.trace.length?'<p>No resolved trading days in this attempt.</p>':heads(['Date','Net','Balance','Floor today','Next floor','Target profit','Event'])+v.trace.map(x=>row([x[0],...x.slice(1,6).map(usd),x[6]])).join('')+tail)+'</section>'}
 if(list.length)trace(list[0]);
 $('#propdownload').onclick=()=>outputFile('evaluation_'+r.id,{plan:firmPlans[choice],request,result:r});
 el.onclick=async e=>{const i=e.target.closest('[data-attempt]')?.dataset.attempt;if(i===undefined)return;
 const result=await api('simulate_prop',{...request,start:list[+i].start,rolling:false});if(saved!==propSaved||view!=='prop')return;
 trace(result.outcomes[0]);$('#pathDetail').scrollIntoView({behavior:'smooth'})}
}

/* Live market — v0.4: Rithmic Paper quotes, multi-timeframe charts, multi-instance indicators, order book, pan/zoom */
const liveNames={'NQ':'E-mini Nasdaq-100','ES':'E-mini S&P 500','GC':'Gold','SI':'Silver','CL':'Crude Oil','6E':'Euro FX','6B':'British Pound','YM':'E-mini Dow','ZB':'30-Year T-Bond','ZC':'Corn','BTC':'Bitcoin'};
const liveExch={'NQ':'CME','ES':'CME','GC':'COMEX','SI':'COMEX','CL':'NYMEX','6E':'CME','6B':'CME','YM':'CBOT','ZB':'CBOT','ZC':'CBOT','BTC':'CME'};
const liveFallbackSystems=[{name:'Rithmic Paper Trading',gateways:['Europe','Chicago Area','Frankfurt'],default:'Europe'},{name:'Apex',gateways:['Chicago Area','Chicago Area Summary','Frankfurt'],default:''},{name:'Tradeify',gateways:['Europe'],default:'Europe'}];
const liveFallbackSymbols=[{symbol:'NQ',exchange:'CME',name:'E-mini Nasdaq-100',group:'Indices',decimals:2},{symbol:'ES',exchange:'CME',name:'E-mini S&P 500',group:'Indices',decimals:2},{symbol:'GC',exchange:'COMEX',name:'Gold',group:'Metals',decimals:2},{symbol:'SI',exchange:'COMEX',name:'Silver',group:'Metals',decimals:3},{symbol:'CL',exchange:'NYMEX',name:'Crude Oil',group:'Energy',decimals:2},{symbol:'6E',exchange:'CME',name:'Euro FX',group:'FX',decimals:5},{symbol:'6B',exchange:'CME',name:'British Pound',group:'FX',decimals:4}];
const LIVE_GROUP_ORDER=['Indices','Metals','Energy','FX','Rates','Ags','Crypto'];
const LIVE_TF_SEC={'15s':15,'1m':60,'5m':300};
const LIVE_TF_ORDER=['15s','1m','5m'];
const LIVE_TF_LABEL={'15s':'15-second','1m':'1-minute','5m':'5-minute'};
const LIVE_RANGE_LABEL={'60m':'60m','120m':'2h','390m':'390m','prev':'Prev day','1d':'1D','1w':'1W','1m':'1M'};
const LIVE_RANGE_ORDER=['60m','120m','390m','prev','1d','1w','1m'];
const LIVE_IND_TYPES=['bigTrades','vwap','volume','delta'];
const LIVE_IND_LABEL={bigTrades:'Big Trades',vwap:'VWAP',volume:'Volume',delta:'Delta + CVD'};
const LIVE_IND_COLORS=['#efbd81','#8fb7ff','#62e0b4','#ffb199','#c9a6ff','#f2efe9','#ffd166','#7fd1e0'];
const LIVE_IND_KEY='qbitengine.live.indicators.v2';
const liveStates={loading:{label:'Checking',cls:'warn'},unconfigured:{label:'Unconfigured',cls:'warn'},connecting:{label:'Connecting',cls:'warn'},connected:{label:'Connected',cls:'ok'},disconnected:{label:'Disconnected',cls:'off'},error:{label:'Error',cls:'bad'},offline:{label:'Bridge offline',cls:'bad'}};
let liveSymbol='NQ',liveTf='1m',liveRange='60m',liveReq=0,liveAgain=false,liveData=null,liveBars=[],liveStatus=null,liveHover=null,liveKey='',liveBarsErr='',liveLastUser='',liveLastSystem='',liveLastGateway='',liveConnecting=false,liveDisconnecting=false;
let liveDerived=null,liveTradeData={},liveTrReq=0,liveIndSeq=0;
let liveView={follow:true,initialized:false,start:0,end:0,span:0,pad:0,fit:0};
let liveDrag=null;
let liveBookData=null,liveBookErr='',liveBookBusy=false,liveBookFast=false,liveBookTickSize=0,liveBookCenterKey='';
let liveInd=null;

/* ---------- catalog / capabilities ---------- */
function liveCatalog(){
 const c=liveStatus&&liveStatus.catalog;
 const rawSys=c&&Array.isArray(c.systems)?c.systems:[];
 const systems=rawSys.map(s=>{const name=String(s&&s.name||'').trim();const gateways=Array.isArray(s&&s.gateways)?s.gateways.map(g=>String(g)).filter(Boolean):[];const def=s&&s.default?String(s.default):'';return {name,gateways,default:gateways.includes(def)?def:(gateways[0]||'')}}).filter(s=>s.name);
 const rawSym=c&&Array.isArray(c.symbols)?c.symbols:[];
 const symbols=rawSym.map(s=>{const symbol=String(s&&s.symbol||'').trim().toUpperCase();const dec=Number(s&&s.decimals);const tk=Number(s&&(s.tick!=null?s.tick:s.tick_size!=null?s.tick_size:s.tickSize));return {symbol,exchange:s&&s.exchange?String(s.exchange):'',name:s&&s.name?String(s.name):'',group:s&&s.group?String(s.group):'Other',decimals:Number.isInteger(dec)&&dec>=0&&dec<=6?dec:null,tick:Number.isFinite(tk)&&tk>0?tk:null}}).filter(s=>s.symbol);
 return {systems:systems.length?systems:liveFallbackSystems.map(s=>({name:s.name,gateways:s.gateways.slice(),default:s.default})),symbols:symbols.length?symbols:liveFallbackSymbols.map(s=>({...s,tick:null})),hasSystems:systems.length>0,hasSymbols:symbols.length>0};
}
function liveSystems(){return liveCatalog().systems}
function liveCatalogSymbols(){return liveCatalog().symbols}
function liveSymInfo(sym){
 const f=liveCatalogSymbols().find(s=>s.symbol===sym);
 if(f)return f;
 return {symbol:sym,exchange:liveExch[sym]||'',name:liveNames[sym]||sym,group:'',decimals:null,tick:null};
}
function liveSymbolsForSelect(){
 const list=liveCatalogSymbols().slice();
 if(!list.some(s=>s.symbol===liveSymbol))list.unshift(liveSymInfo(liveSymbol));
 return list;
}
function liveSymbolOptions(){
 const syms=liveSymbolsForSelect(),groups=new Map();
 for(const s of syms){const g=s.group||'Other';if(!groups.has(g))groups.set(g,[]);groups.get(g).push(s)}
 const order=[...LIVE_GROUP_ORDER.filter(g=>groups.has(g)),...[...groups.keys()].filter(g=>!LIVE_GROUP_ORDER.includes(g))];
 return order.map(g=>'<optgroup label="'+esc(g)+'">'+groups.get(g).map(s=>'<option value="'+esc(s.symbol)+'"'+(s.symbol===liveSymbol?' selected':'')+'>'+esc(s.symbol)+' · '+esc(s.name||s.symbol)+'</option>').join('')+'</optgroup>').join('');
}
function liveCaps(){
 const caps=liveStatus&&liveStatus.capabilities;
 const tfs=Array.isArray(caps&&caps.timeframes)?caps.timeframes.filter(t=>LIVE_TF_SEC[t]):[];
 const ranges=Array.isArray(caps&&caps.ranges)?caps.ranges.filter(r=>LIVE_RANGE_LABEL[r]):[];
 if(!tfs.includes(liveTf))tfs.push(liveTf);
 if(!ranges.includes(liveRange))ranges.push(liveRange);
 const sessions=Number(caps&&caps.trade_history_sessions);
 return {timeframes:tfs.length?tfs:LIVE_TF_ORDER.slice(),ranges:ranges.length?ranges:LIVE_RANGE_ORDER.slice(),tradeSessions:Number.isFinite(sessions)&&sessions>0?sessions:5};
}
const liveTfSec=()=>LIVE_TF_SEC[liveTf]||60;
const liveTfLabel=()=>LIVE_TF_LABEL[liveTf]||'1-minute';
const liveRangeLabel=r=>LIVE_RANGE_LABEL[r]||String(r);
function livePollDelay(){const s=liveStateNow();if(s==='offline')return 1500;if(s==='connecting')return 1000;if(liveRange==='1w'||liveRange==='1m')return 2500;if(liveRange==='prev'||liveRange==='1d')return 1500;return 1000}
function liveSymbolList(){return liveCatalogSymbols().map(s=>s.symbol)}
function liveHasCatalogSymbols(){const c=liveStatus&&liveStatus.catalog;return !!(c&&Array.isArray(c.symbols)&&c.symbols.length)}

/* ---------- indicator instance store (localStorage; never credentials) ---------- */
function liveIndDefaults(){return {open:false,instances:[
 {id:'bt1',type:'bigTrades',on:true,color:'#62e0b4',min:10,max:0,sd:false,sdMult:3,sdWindow:'session'},
 {id:'vw1',type:'vwap',on:true,color:'#efbd81',anchor:'session',bands:true,k1:1,k2:2},
 {id:'vol1',type:'volume',on:true,color:'#8fb7ff',ma:false,maPeriod:20}
]}}
function liveIndFresh(type,colorIdx){
 const id='ind'+(++liveIndSeq)+'_'+Date.now().toString(36).slice(-4);
 const color=LIVE_IND_COLORS[(colorIdx==null?liveIndSeq:colorIdx)%LIVE_IND_COLORS.length];
 if(type==='vwap')return {id,type:'vwap',on:true,color,anchor:'session',bands:true,k1:1,k2:2};
 if(type==='volume')return {id,type:'volume',on:true,color,ma:false,maPeriod:20};
 if(type==='delta')return {id,type:'delta',on:true,color};
 return {id,type:'bigTrades',on:true,color:'#62e0b4',min:10,max:0,sd:false,sdMult:3,sdWindow:'session'};
}
function liveIndClean(raw){
 if(!raw||typeof raw!=='object'||!Array.isArray(raw.instances))return liveIndDefaults();
 const out={open:!!raw.open,instances:[]},seen=new Set();
 const clamp=(v,def,min,max)=>{const x=Number(v);return Number.isFinite(x)?Math.min(max,Math.max(min,x)):def};
 const bool=(v,def)=>typeof v==='boolean'?v:def;
 raw.instances.forEach((r,idx)=>{
  if(!r||typeof r!=='object'||!LIVE_IND_TYPES.includes(r.type))return;
  let id=typeof r.id==='string'&&r.id&&!seen.has(r.id)?r.id:null;
  if(!id){do{id='ind'+(++liveIndSeq)+'_'+Date.now().toString(36).slice(-4)}while(seen.has(id))}
  seen.add(id);
  const color=typeof r.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(r.color)?r.color:LIVE_IND_COLORS[idx%LIVE_IND_COLORS.length];
  const on=bool(r.on,true);
  if(r.type==='bigTrades')out.instances.push({id,type:'bigTrades',on,color:'#62e0b4',min:Math.round(clamp(r.min,10,0,1e9)),max:Math.round(clamp(r.max,0,0,1e9)),sd:bool(r.sd,false),sdMult:clamp(r.sdMult,3,0,10),sdWindow:['session','weekly','monthly'].includes(r.sdWindow)?r.sdWindow:'session'});
  else if(r.type==='vwap')out.instances.push({id,type:'vwap',on,color,anchor:['session','weekly','monthly'].includes(r.anchor)?r.anchor:'session',bands:bool(r.bands,true),k1:clamp(r.k1,1,0,10),k2:clamp(r.k2,2,0,10)});
  else if(r.type==='volume')out.instances.push({id,type:'volume',on,color,ma:bool(r.ma,false),maPeriod:Math.round(clamp(r.maPeriod,20,1,500))});
  else out.instances.push({id,type:'delta',on,color});
 });
 return out;
}
function loadLiveInd(){let raw=null;try{raw=JSON.parse(localStorage.getItem(LIVE_IND_KEY)||'null')}catch{}return liveIndClean(raw)}
function saveLiveInd(){try{localStorage.setItem(LIVE_IND_KEY,JSON.stringify(liveInd))}catch{}}
liveInd=loadLiveInd();

function liveIndInstances(type,enabledOnly=true){return liveInd.instances.filter(i=>i.type===type&&(!enabledOnly||i.on))}
function liveTradeErrText(){for(const k in liveTradeData){const d=liveTradeData[k];if(d&&d.err&&!liveWarm(d.err))return d.err}return ''}
function liveUpdateTradeInfo(){
 const el=$('#liveTradeInfo');if(!el)return;
 const enabled=liveIndInstances('bigTrades');
 if(!enabled.length){el.textContent='Add Big Trades to load recent prints.';return}
 const errs=Object.values(liveTradeData).map(d=>d&&d.err).filter(Boolean);
 const hard=errs.filter(m=>!liveWarm(m));
 if(hard.length){el.textContent='Big Trades unavailable: '+hard[0];return}
 const metas=Object.values(liveTradeData).map(d=>d&&d.meta).filter(Boolean);
 let sessions=0;for(const m of metas){const n=Number(m.trade_history_sessions);if(Number.isFinite(n)&&n>sessions)sessions=n}
 if(!sessions)sessions=liveCaps().tradeSessions;
 const count=Object.values(liveTradeData).reduce((s,d)=>s+(d&&Array.isArray(d.trades)?d.trades.length:0),0);
 el.textContent='History: last '+sessions+' sessions · '+count+' print'+(count===1?'':'s')+' shown.';
}

/* ---------- ET helpers (offset derived from bar[0] ET label + bar[6] epoch) ---------- */
const livePad2=n=>String(n).padStart(2,'0');
function liveBarOffset(b){
 const epoch=Number(b[6]),etMin=minute(String(b[0]));
 if(!Number.isFinite(epoch)||!Number.isFinite(etMin))return -5*3600;
 const utcMin=Math.floor(epoch/60)%1440;
 let d=((etMin-utcMin+720)%1440+1440)%1440-720;
 return d*60;
}
function liveDayParts(day){const d=new Date(day*86400000);return {y:d.getUTCFullYear(),m:d.getUTCMonth()+1,d:d.getUTCDate(),wd:d.getUTCDay()}}
function liveNextWeekday(day){let d=day+1;for(let k=0;k<7;k++){const wd=new Date(d*86400000).getUTCDay();if(wd!==0&&wd!==6)return d;d++}return d}
function liveEtParts(epochSec,offsetSec){const s=Number(epochSec)+Number(offsetSec||0);const day=Math.floor(s/86400);const sec=((s%86400)+86400)%86400;const p=liveDayParts(day);return {day,y:p.y,m:p.m,d:p.d,wd:p.wd,h:Math.floor(sec/3600),mi:Math.floor((sec%3600)/60),s:Math.floor(sec%60)}}
function liveSessionDay(et){return et.h>=18?liveNextWeekday(et.day):et.day}
function liveWeekDay(day){const p=liveDayParts(day);return day-((p.wd+6)%7)}
function liveMonthKey(day){const p=liveDayParts(day);return p.y*100+p.m}
function liveMd(day){const p=liveDayParts(day);return livePad2(p.m)+'-'+livePad2(p.d)}
function liveEtOffsetAt(tSec,offs){
 const bars=liveBars;
 if(!offs||!offs.length||!bars.length)return -5*3600;
 let lo=0,hi=bars.length-1,idx=-1;
 while(lo<=hi){const mid=(lo+hi)>>1;if(Number(bars[mid][6])<=tSec){idx=mid;lo=mid+1}else hi=mid-1}
 return idx>=0?offs[idx]:offs[0];
}
function liveBarTimeLabel(b,off,tf){const et=liveEtParts(Number(b[6]),off);return liveMd(et.day)+' '+livePad2(et.h)+':'+livePad2(et.mi)+((tf===15||tf==='15s')?':'+livePad2(et.s):'')+' ET'}
function liveTradeTimeLabel(ms,off){const et=liveEtParts(Math.floor(Number(ms)/1000),off);return liveMd(et.day)+' '+livePad2(et.h)+':'+livePad2(et.mi)+':'+livePad2(et.s)+' ET'}

/* ---------- indicator panel ---------- */
function liveIndFieldsHTML(inst){
 const id=esc(inst.id);
 if(inst.type==='bigTrades')return '<label>Min vol<input type="number" data-ind-id="'+id+'" data-ind-field="min" min="0" step="1" value="'+inst.min+'"></label>'+
  '<label>Max vol<input type="number" data-ind-id="'+id+'" data-ind-field="max" min="0" step="1" value="'+inst.max+'" title="0 = no maximum"></label>'+
  '<label class="live-ind-check"><input type="checkbox" data-ind-id="'+id+'" data-ind-field="sd" '+(inst.sd?'checked':'')+'> σ autofilter</label>'+
  '<label>σ ×<input type="number" data-ind-id="'+id+'" data-ind-field="sdMult" min="0" max="10" step="0.1" value="'+inst.sdMult+'"></label>'+
  '<label>Window<select data-ind-id="'+id+'" data-ind-field="sdWindow">'+[['session','Session'],['weekly','Weekly'],['monthly','Monthly']].map(([v,t])=>'<option value="'+v+'"'+(inst.sdWindow===v?' selected':'')+'>'+t+'</option>').join('')+'</select></label>';
 if(inst.type==='vwap')return '<label>Anchor<select data-ind-id="'+id+'" data-ind-field="anchor">'+[['session','Session'],['weekly','Weekly'],['monthly','Monthly']].map(([v,t])=>'<option value="'+v+'"'+(inst.anchor===v?' selected':'')+'>'+t+'</option>').join('')+'</select></label>'+
  '<label class="live-ind-check"><input type="checkbox" data-ind-id="'+id+'" data-ind-field="bands" '+(inst.bands?'checked':'')+'> σ bands</label>'+
  '<label>k₁<input type="number" data-ind-id="'+id+'" data-ind-field="k1" min="0" max="10" step="0.1" value="'+inst.k1+'"></label>'+
  '<label>k₂<input type="number" data-ind-id="'+id+'" data-ind-field="k2" min="0" max="10" step="0.1" value="'+inst.k2+'"></label>';
 if(inst.type==='volume')return '<label class="live-ind-check"><input type="checkbox" data-ind-id="'+id+'" data-ind-field="ma" '+(inst.ma?'checked':'')+'> Volume MA</label>'+
  '<label>Period<input type="number" data-ind-id="'+id+'" data-ind-field="maPeriod" min="1" max="500" step="1" value="'+inst.maPeriod+'"></label>';
 return '<small class="sub">Delta histogram and cumulative volume delta from the first loaded bar. Hover the chart to read Delta and CVD.</small>';
}
function liveIndItemHTML(inst){
 const id=esc(inst.id),label=LIVE_IND_LABEL[inst.type]||inst.type;
 const dot=(inst.type==='vwap'||inst.type==='volume'||inst.type==='delta')?'<i class="live-ind-dot" style="background:'+esc(inst.color)+'"></i>':'';
 return '<div class="live-ind-item'+(inst.on?'':' off')+'" data-ind-id="'+id+'" data-ind-type="'+inst.type+'">'+
  '<div class="live-ind-top"><label class="live-ind-title"><input type="checkbox" data-ind-id="'+id+'" data-ind-field="on" '+(inst.on?'checked':'')+' aria-label="Enable '+esc(label)+'"> '+dot+esc(label)+'</label>'+
  '<button type="button" class="live-ind-remove" data-ind-remove="'+id+'" title="Remove '+esc(label)+'" aria-label="Remove '+esc(label)+'">×</button></div>'+
  '<div class="live-ind-fields">'+liveIndFieldsHTML(inst)+'</div></div>';
}
function liveIndBodyHTML(){
 const rows=liveInd.instances.map(liveIndItemHTML).join('');
 return (rows||'<p class="sub live-ind-none">No indicators. Use “Add indicator” to add Big Trades, VWAP, Volume or Delta + CVD.</p>')+
  '<p class="sub live-ind-hint">Settings are saved in this browser only. <span id="liveTradeInfo"></span></p>';
}
function liveIndPanelHTML(){
 const add='<select id="liveIndAdd" class="live-ind-add" aria-label="Add indicator"><option value="">+ Add indicator</option>'+LIVE_IND_TYPES.map(t=>'<option value="'+t+'">'+LIVE_IND_LABEL[t]+'</option>').join('')+'</select>';
 return '<div class="between live-ind-head"><div class="row"><h2>Indicators</h2><span class="sub" id="liveIndCount"></span></div><div class="row">'+add+'<button type="button" id="liveIndDefaults" class="live-small">Reset defaults</button></div></div>'+
  '<div id="liveIndBody" class="live-ind-body">'+liveIndBodyHTML()+'</div>';
}
function syncIndUI(){
 const panel=$('#liveIndPanel'),btn=$('#liveIndBtn');
 if(panel)panel.hidden=!liveInd.open;
 if(btn){btn.classList.toggle('on',liveInd.open);btn.setAttribute('aria-expanded',String(liveInd.open))}
 const count=$('#liveIndCount');if(count){const n=liveInd.instances.filter(i=>i.on).length;count.textContent=n+' enabled · '+liveInd.instances.length+' total'}
 for(const inst of liveInd.instances){
  const item=document.querySelector('.live-ind-item[data-ind-id="'+inst.id+'"]');
  if(!item)continue;
  item.classList.toggle('off',!inst.on);
  const dis=(field,flag)=>{const el=item.querySelector('[data-ind-field="'+field+'"]');if(el)el.disabled=!flag};
  if(inst.type==='bigTrades'){dis('sdMult',inst.sd);dis('sdWindow',inst.sd)}
  else if(inst.type==='vwap'){dis('k1',inst.bands);dis('k2',inst.bands)}
  else if(inst.type==='volume'){dis('maPeriod',inst.ma)}
 }
 liveUpdateTradeInfo();
}
function renderIndBody(){
 const body=$('#liveIndBody');if(!body)return;
 body.innerHTML=liveIndBodyHTML();syncIndUI();
}
function liveIndRefreshTrades(clearIds){
 liveTrReq++;
 if(clearIds){for(const id of clearIds)delete liveTradeData[id]}else liveTradeData={};
 const anyOn=liveIndInstances('bigTrades').length>0;
 liveAgain=anyOn;
 if(view==='live'&&liveStateNow()==='connected'&&!liveBusyId)liveSchedule(ticket,0);
 livePaint();
}
function liveIndFieldChanged(target){
 const id=target.dataset.indId,field=target.dataset.indField;
 if(!id||!field)return;
 const inst=liveInd.instances.find(i=>i.id===id);if(!inst)return;
 const clamp=(v,min,max,def)=>{const x=Number(v);return Number.isFinite(x)?Math.min(max,Math.max(min,x)):def};
 if(target.type==='checkbox')inst[field]=target.checked;
 else if(target.type==='number'){
  const x=target.valueAsNumber;if(!Number.isFinite(x))return;
  if(inst.type==='bigTrades'&&field==='min')inst.min=Math.round(clamp(x,0,1e9,10));
  else if(inst.type==='bigTrades'&&field==='max')inst.max=Math.round(clamp(x,0,1e9,0));
  else if(inst.type==='bigTrades'&&field==='sdMult')inst.sdMult=clamp(x,0,10,3);
  else if(inst.type==='vwap'&&field==='k1')inst.k1=clamp(x,0,10,1);
  else if(inst.type==='vwap'&&field==='k2')inst.k2=clamp(x,0,10,2);
  else if(inst.type==='volume'&&field==='maPeriod')inst.maPeriod=Math.round(clamp(x,1,500,20));
  else return;
 }else inst[field]=target.value;
 if(inst.type==='bigTrades'&&field==='sdWindow'&&!['session','weekly','monthly'].includes(inst.sdWindow))inst.sdWindow='session';
 if(inst.type==='bigTrades'&&field==='on')inst.on=!!inst.on;
 saveLiveInd();syncIndUI();
 if(inst.type==='vwap'||inst.type==='volume'){liveDerived=null}
 if(inst.type==='bigTrades'){liveIndRefreshTrades([inst.id])}
 else livePaint();
}
function liveIndAdd(type){
 if(!LIVE_IND_TYPES.includes(type))return;
 const inst=liveIndFresh(type);
 liveInd.instances.push(inst);saveLiveInd();renderIndBody();syncIndUI();
 liveDerived=null;
 if(type==='bigTrades')liveIndRefreshTrades(null);
 else livePaint();
}
function liveIndRemove(id){
 const idx=liveInd.instances.findIndex(i=>i.id===id);if(idx<0)return;
 const inst=liveInd.instances[idx];
 liveInd.instances.splice(idx,1);delete liveTradeData[id];saveLiveInd();renderIndBody();syncIndUI();
 liveDerived=null;
 if(inst.type==='bigTrades')liveIndRefreshTrades(null);
 else livePaint();
}
function liveIndReset(){
 const open=liveInd.open;liveInd=liveIndDefaults();liveInd.open=open;saveLiveInd();renderIndBody();syncIndUI();
 liveTradeData={};liveDerived=null;liveIndRefreshTrades(null);
}
function wireLiveInd(){
 const panel=$('#liveIndPanel');if(!panel)return;
 panel.addEventListener('input',e=>{const t=e.target;if(t&&t.dataset&&t.dataset.indField)liveIndFieldChanged(t)});
 panel.addEventListener('change',e=>{
  const t=e.target;if(!t)return;
  if(t.id==='liveIndAdd'){const v=t.value;t.value='';if(v)liveIndAdd(v);return}
  if(t.dataset&&t.dataset.indField&&t.type!=='number')liveIndFieldChanged(t);
 });
 panel.addEventListener('click',e=>{
  const rm=e.target.closest&&e.target.closest('[data-ind-remove]');
  if(rm){liveIndRemove(rm.dataset.indRemove);return}
  if(e.target&&e.target.id==='liveIndDefaults'){liveIndReset()}
 });
}

const LIVE_RANGE_TITLE={'60m':'Last 60 minutes','120m':'Last 2 hours','390m':'Last 390 minutes','prev':'Previous completed session','1d':'Last 24 hours','1w':'Last 7 days','1m':'Last 30 days'};

const liveStateNow=()=>{const s=liveStatus&&liveStatus.state;if(s&&liveStates[s])return s;if(!liveStatus)return 'loading';return liveStatus.available===false?'offline':'error'};
const liveNum=(v,n=2)=>{if(v==null||v==='')return '—';const x=Number(v);return Number.isFinite(x)?num(x,n):'—'};
const liveSigned=(v,n=2)=>{if(v==null||v==='')return '—';const x=Number(v);return Number.isFinite(x)?(x>0?'+':'')+num(x,n):'—'};
/* price display honors catalog.symbols[].decimals; falls back to 2 decimals when the catalog/decimals is missing */
const liveSymDec=(sym=liveSymbol)=>{const c=liveStatus&&liveStatus.catalog;const list=c&&Array.isArray(c.symbols)?c.symbols:[];const e=list.find(s=>String(s&&s.symbol||'').toUpperCase()===sym);const d=Number(e&&e.decimals);return Number.isInteger(d)&&d>=0&&d<=6?d:2};
const liveSymTick=(sym=liveSymbol)=>{const c=liveStatus&&liveStatus.catalog;const list=c&&Array.isArray(c.symbols)?c.symbols:[];const e=list.find(s=>String(s&&s.symbol||'').toUpperCase()===sym);for(const k of ['tick','tick_size','tickSize']){const t=Number(e&&e[k]);if(Number.isFinite(t)&&t>0)return t}return liveBookTickSize||0};
const livePx=(v,dec=liveSymDec())=>{if(v==null||v==='')return '—';const x=Number(v);return Number.isFinite(x)?num(x,dec):'—'};
const liveSignedPx=(v,dec=liveSymDec())=>{if(v==null||v==='')return '—';const x=Number(v);return Number.isFinite(x)?(x>0?'+':'')+num(x,dec):'—'};
const liveClock=v=>{
 if(v==null||v===''||(typeof v==='number'&&v<=0))return '';
 if(typeof v==='number'||/^\d{10,13}$/.test(String(v))){let ms=Number(v);if(ms<1e12)ms*=1000;const d=new Date(ms);if(Number.isNaN(d.getTime()))return '';try{return d.toLocaleTimeString('en-US',{hour12:false,timeZone:'America/New_York'})}catch{return ''}}
 const s=String(v);
 if(/^\d{1,2}:\d{2}(:\d{2})?$/.test(s))return s;
 if(/[T ]\d{2}:\d{2}/.test(s)&&!Number.isNaN(Date.parse(s))){const d=new Date(s);try{return d.toLocaleTimeString('en-US',{hour12:false,timeZone:'America/New_York'})}catch{return ''}}
 return '';
};
const liveWhen=v=>{
 if(v==null||v===''||(typeof v==='number'&&v<=0))return '';
 if(typeof v==='number'||/^\d{10,13}$/.test(String(v))){let ms=Number(v);if(ms<1e12)ms*=1000;const d=new Date(ms);if(Number.isNaN(d.getTime()))return '';try{return d.toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}catch{return ''}}
 return String(v);
};
const liveWarm=m=>/no data|no trades|not ready|not available|backfill|waiting|empty|yet|history|starting|not subscribed|subscrib|activat/i.test(String(m||''));

function live(){liveStatus=null;liveData=null;liveBars=[];liveBarsErr='';liveTradeData={};liveDerived=null;liveHover=null;liveKey='';liveAgain=false;liveView={follow:true,initialized:false,start:0,end:0,span:0,pad:0,fit:0};liveBookReq++;liveBookData=null;liveBookErr='';liveBookFast=true;liveBookTickSize=0;liveBookCenterKey='';liveRender();if(!liveBusyId)liveTick(ticket)}
function liveSchedule(id,delay){clearTimeout(liveTimer);liveTimer=null;if(view!=='live'||id!==ticket||stopped)return;liveTimer=setTimeout(()=>{liveTimer=null;liveTick(id)},delay)}
function liveClearData(){liveData=null;liveBars=[];liveBarsErr='';liveTradeData={};liveDerived=null;liveView={follow:true,initialized:false,start:0,end:0,span:0,pad:0,fit:0}}
const liveValidBar=b=>Array.isArray(b)&&b.length>=7&&Number.isFinite(minute(String(b[0])))&&Number.isFinite(Number(b[6]))&&[1,2,3,4].every(i=>Number.isFinite(Number(b[i])));
const liveValidTrade=t=>Array.isArray(t)&&t.length>=4&&Number.isFinite(Number(t[0]))&&Number.isFinite(Number(t[1]))&&Number.isFinite(Number(t[2]))&&Number(t[2])>0;
const liveTradeArgs=inst=>({symbol:liveSymbol,tf:liveTf,range:liveRange,min:Math.round(Number(inst.min)||0),max:Math.round(Number(inst.max)||0),sd:inst.sd?(Number(inst.sdMult)||0):0,sd_window:inst.sdWindow||'session'});

async function liveTick(id){
 if(view!=='live'||id!==ticket||stopped||liveBusyId)return;
 liveBusyId=id;const req=liveReq,treq=liveTrReq;
 try{
  let st=null,err=null;
  try{st=await api('live_status')}catch(e){err=e}
  if(view!=='live'||id!==ticket||stopped)return;
  if(req!==liveReq)return;
  if(!st){
   const m=(err&&err.message)||'Live status unavailable.';
   liveStatus={state:/bridge|offline|not running|unreachable|refused|ECONNREFUSED/i.test(m)?'offline':'error',available:false,message:m};
   liveClearData();
   liveRender();
   return;
  }
  liveStatus=st;
  const state=liveStateNow();
  if(state==='connected'){
   try{
    const d=await api('live_bars',{symbol:liveSymbol,tf:liveTf,range:liveRange});
    if(view!=='live'||id!==ticket||stopped)return;
    if(req!==liveReq)return;
    if(d&&d.state&&d.state!=='connected'&&liveStates[d.state]){
     liveStatus={...st,state:d.state,message:d.message||st.message||''};
     liveClearData();
    }else if(d){
     liveData=d;
     liveBars=(Array.isArray(d.bars)?d.bars:[]).filter(liveValidBar);
     liveBarsErr='';liveDerived=null;
     if(liveBars.length&&!liveView.initialized)liveResetView();
    }
   }catch(e){
    if(view!=='live'||id!==ticket||stopped)return;
    if(req===liveReq)liveBarsErr=(e&&e.message)||'Live bars unavailable.';
   }
   if(req===liveReq&&liveStateNow()==='connected'&&treq===liveTrReq){
    for(const inst of liveIndInstances('bigTrades')){
     if(treq!==liveTrReq||req!==liveReq)break;
     try{
      const t=await api('live_trades',liveTradeArgs(inst));
      if(view!=='live'||id!==ticket||stopped)return;
      if(treq!==liveTrReq||req!==liveReq)break;
      if(!liveInd.instances.some(i=>i.id===inst.id&&i.type==='bigTrades'&&i.on)){delete liveTradeData[inst.id];continue}
      const trades=(Array.isArray(t&&t.trades)?t.trades:[]).filter(liveValidTrade);
      liveTradeData[inst.id]={trades,meta:t,err:''};
     }catch(e){
      if(view!=='live'||id!==ticket||stopped)return;
      if(treq===liveTrReq&&req===liveReq){const prev=liveTradeData[inst.id];liveTradeData[inst.id]={trades:prev&&prev.trades?prev.trades:[],meta:prev?prev.meta:null,err:(e&&e.message)||'Big trades unavailable.'}}
     }
    }
   }
   for(const k of Object.keys(liveTradeData)){if(!liveInd.instances.some(i=>i.id===k&&i.type==='bigTrades'&&i.on))delete liveTradeData[k]}
  }else{
   liveClearData();
  }
  liveRender();
 }finally{
  if(liveBusyId===id)liveBusyId=0;
  if(view==='live'&&!stopped){const fast=liveAgain||id!==ticket;liveAgain=false;liveSchedule(ticket,fast?0:livePollDelay())}
 }
}
function liveRefresh(){
 liveReq++;liveTrReq++;liveAgain=true;
 liveData=null;liveBars=[];liveBarsErr='';liveTradeData={};liveDerived=null;liveHover=null;
 liveView={follow:true,initialized:false,start:0,end:0,span:0,pad:0,fit:0};
 liveKey='';
 liveBookReq++;liveBookData=null;liveBookErr='';liveBookFast=true;liveBookTickSize=0;liveBookCenterKey='';
 liveRender();if(!liveBusyId)liveSchedule(ticket,0);
}
function livePick(){
 if(liveStateNow()==='connected'){liveRefresh();return}
 const sel=$('#liveSymbol');if(sel)sel.value=liveSymbol;
 const tf=$('#liveTf');if(tf)tf.value=liveTf;
 document.querySelectorAll('[data-live-range]').forEach(b=>{const on=b.dataset.liveRange===liveRange;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on))});
}
function liveRender(){
 if(view!=='live')return;
 const state=liveStateNow();
 const key=state+'|'+(state==='connected'?liveSymbol+'|'+liveTf+'|'+liveRange:'');
 if(key!==liveKey){liveKey=key;liveShell();return}
 liveUpdate();
 if(state==='connected')livePaint();
}
function liveShell(){
 const state=liveStateNow();
 main.innerHTML=top('Live market','Rithmic Paper quotes, candles, depth and order-flow indicators streamed through the local bridge. Read-only — no orders are placed.',liveControlsHTML(state))+(state==='connected'?liveConnectedHTML():state==='connecting'||state==='loading'?liveStatusBody(state):liveConnectBody(state));
 wireLiveControls();wireLiveInd();
 if(state==='connected'){
  liveHover=null;paint=()=>livePaint();
  syncIndUI();liveUpdate();liveBookUpdate();livePaint();wireLiveChart();
  if(!liveBookBusy){liveBookFast=false;liveBookSchedule(ticket,0)}
 }else{
  paint=null;liveHover=null;liveBookStop();liveUpdate();
 }
}

/* ---------- header controls / connect form / info ---------- */
function liveControlsHTML(state){
 const meta=liveStates[state]||liveStates.loading,caps=liveCaps();
 const tfOpts=caps.timeframes.map(t=>'<option value="'+esc(t)+'"'+(t===liveTf?' selected':'')+'>'+esc(t)+'</option>').join('');
 const ranges=caps.ranges.map(r=>'<button type="button" data-live-range="'+esc(r)+'" title="'+esc(LIVE_RANGE_TITLE[r]||r)+'" aria-pressed="'+(liveRange===r)+'" class="'+(liveRange===r?'selected':'')+'">'+esc(liveRangeLabel(r))+'</button>').join('');
 return '<select id="liveSymbol" aria-label="Live symbol" title="Live symbol">'+liveSymbolOptions()+'</select>'+
  '<select id="liveTf" aria-label="Timeframe" title="Bar timeframe">'+tfOpts+'</select>'+
  '<div class="seg live-range" role="group" aria-label="Live range">'+ranges+'</div>'+
  (state==='connected'?'<button type="button" id="liveIndBtn" class="live-ind-btn'+(liveInd.open?' on':'')+'" aria-expanded="'+liveInd.open+'" aria-controls="liveIndPanel">Indicators</button>':'')+
  '<span class="live-chip '+meta.cls+'" id="liveChip">'+meta.label+'</span>'+
  (state==='connected'?'<button type="button" id="liveDisconnect" class="live-small">Disconnect</button>':'');
}
function liveChartHTML(){
 const info=liveSymInfo(liveSymbol),name=info.name||liveNames[liveSymbol]||liveSymbol,tfLabel=liveTfLabel();
 return '<section class="card live-chart"><div class="between charthead"><div class="hero"><div class="symbol">'+esc(liveSymbol)+'</div><div><h2 id="liveName">'+esc(name)+'</h2><small id="liveMeta">Rithmic Paper · '+esc(tfLabel)+' bars</small></div></div><div class="row live-chart-tools"><span class="tag" id="liveTfTag">'+esc(tfLabel)+' · ET</span><button type="button" class="live-small live-zoom" id="liveZoomOut" title="Zoom out" aria-label="Zoom out">−</button><button type="button" class="live-small live-zoom" id="liveZoomIn" title="Zoom in" aria-label="Zoom in">+</button><button type="button" class="live-small live-zoom" id="liveZoomReset" title="Reset chart view" aria-label="Reset chart view">Reset</button></div></div>'+
  '<div class="legend" id="liveLegend"></div>'+
  '<canvas class="candles" id="liveBars" aria-label="Live '+esc(liveSymbol)+' candlesticks, indicators and volume"></canvas>'+
  '<div class="between chartfoot"><span><i class="swatch"></i><span id="liveSource">Rithmic Paper · read-only</span></span><span id="liveUpdated">New York (ET)</span></div></section>';
}
function liveBookCardHTML(){
 return '<section class="card live-book" id="liveBook" aria-label="Order book"><div class="between live-book-head"><h2>Order book</h2><span class="tag" id="liveBookContract">'+esc(liveSymbol)+'</span></div>'+
  '<div class="live-book-summary"><span>Last <b id="lbLast">—</b></span><small class="sub" id="lbLastMeta"></small><span>Spread <b id="lbSpread">—</b></span><small class="sub" id="lbUpdated"></small></div>'+
  '<div class="live-book-stats"><span>Best bid <b id="lbBestBid" class="good">—</b></span><span>Best ask <b id="lbBestAsk" class="bad">—</b></span><span>Bid <b id="lbBidTotal" class="good">—</b> <small id="lbBidLevels"></small></span><span>Ask <b id="lbAskTotal" class="bad">—</b> <small id="lbAskLevels"></small></span></div>'+
  '<div class="live-book-note" id="lbNote" hidden></div>'+
  '<div class="live-book-cols"><span>Bid</span><span>Price</span><span>Ask</span></div>'+
  '<div class="live-book-ladder" id="liveBookLadder"><div class="live-book-empty"><h3>Order book</h3><p class="sub">Loading depth…</p></div></div></section>';
}
function liveConnectedHTML(){
 const cells=[['last','Last'],['bid','Bid'],['ask','Ask'],['spread','Spread'],['change','Change'],['open','Open'],['high','High'],['low','Low'],['volume','Volume']];
 return '<div class="callout warn live-warn" id="liveWarn" hidden></div>'+
  '<div class="card stats live-quotes" id="liveQuotes" aria-label="Live quote strip">'+cells.map(([k,l])=>'<div class="stat"><span class="label">'+l+'</span><b id="lq-'+k+'">—</b><small class="sub" id="lq-'+k+'-s"></small></div>').join('')+'</div>'+
  '<section class="card live-ind" id="liveIndPanel"'+(liveInd.open?'':' hidden')+'>'+liveIndPanelHTML()+'</section>'+
  '<div class="live-grid"><div class="stack">'+liveChartHTML()+'</div><aside class="stack">'+liveBookCardHTML()+'</aside></div>';
}
function liveStatusBody(state){
 const st=liveStatus||{},who=[st.user,st.system,st.gateway].filter(Boolean).join(' · '),connecting=state==='connecting';
 return grid(card('<div class="empty" role="status" aria-live="polite"><div class="spinner"></div><h2>'+(connecting?'Connecting to Rithmic Paper':'Checking the live bridge')+'</h2><p>'+esc(connecting?(st.message||'Waiting for the bridge to confirm the Rithmic Paper session…'):'Reading the Rithmic Paper connection state…')+'</p>'+(who?'<p class="sub">'+esc(who)+'</p>':'')+'<div class="row" style="justify-content:center"><button type="button" id="liveRetry">Check again</button></div></div>'),liveInfoHTML(state));
}
function liveFormState(){
 const st=liveStatus||{},systems=liveSystems();
 let sys='';
 if(st.system&&systems.some(s=>s.name===st.system))sys=st.system;
 else if(liveLastSystem&&systems.some(s=>s.name===liveLastSystem))sys=liveLastSystem;
 else sys=systems[0]?systems[0].name:'';
 const entry=systems.find(s=>s.name===sys)||systems[0]||{name:'Rithmic Paper Trading',gateways:['Europe'],default:'Europe'};
 const gws=(entry.gateways||[]).slice();
 let gw='';
 if(st.gateway&&gws.includes(st.gateway))gw=st.gateway;
 else if(liveLastGateway&&gws.includes(liveLastGateway))gw=liveLastGateway;
 else if(entry.default&&gws.includes(entry.default))gw=entry.default;
 else gw=gws[0]||'';
 return {systems,entry,gws,sys,gw,user:st.user||liveLastUser||''};
}
function liveFormHTML(){
 const f=liveFormState();
 const sysOpts=f.systems.map(s=>'<option value="'+esc(s.name)+'"'+(s.name===f.sys?' selected':'')+'>'+esc(s.name)+'</option>').join('');
 const gwOpts=f.gws.map(g=>'<option value="'+esc(g)+'"'+(g===f.gw?' selected':'')+'>'+esc(g)+'</option>').join('');
 return '<form id="liveForm" class="stack live-form" autocomplete="off">'+
  '<div class="fields live-fields">'+
  '<label>Rithmic user ID<input required type="text" name="user" id="liveUser" autocomplete="username" placeholder="you@example.com" value="'+esc(f.user)+'"></label>'+
  '<label>Password<input required type="password" name="pass" id="livePass" autocomplete="current-password" placeholder="Rithmic Paper password"></label>'+
  '<label>System<select name="system" id="liveSystem">'+sysOpts+'</select></label>'+
  '<label>Gateway<select name="gateway" id="liveGateway">'+gwOpts+'</select></label>'+
  '</div>'+
  '<p class="sub">Paper account only. Quotes, bars, depth and trades are read-only. The password is sent to the local bridge and never rendered back into this page.</p>'+
  '<div class="row"><button type="submit" class="primary" id="liveConnectBtn">Connect Rithmic Paper</button><button type="button" id="liveRetry">Refresh status</button></div>'+
  '<p class="sub" id="liveFormMsg" role="status" aria-live="polite"></p>'+
 '</form>';
}
function liveInfoHTML(state){
 const st=liveStatus||{},meta=liveStates[state]||liveStates.loading,systems=liveSystems();
 const sys=st.system||(systems[0]||{}).name||'Rithmic Paper Trading';
 const entry=systems.find(s=>s.name===sys)||systems[0]||{};
 const gw=st.gateway||entry.default||((entry.gateways||[])[0])||'Europe';
 const b=st.bridge;let bridge='';
 if(typeof b==='string')bridge=b;
 else if(b&&typeof b==='object')bridge=b.url||b.address||b.endpoint||(b.host&&b.port?b.host+':'+b.port:'');
 let rows=kv('State',esc(meta.label))+kv('Account',esc(st.user||liveLastUser||'Not signed in'))+kv('System',esc(sys))+kv('Gateway',esc(gw));
 if(bridge)rows+=kv('Bridge',esc(bridge));
 if(st.version)rows+=kv('Version',esc(String(st.version)));
 if(st.last_tick!=null&&st.last_tick!=='')rows+=kv('Last tick · ET',esc(liveWhen(st.last_tick)));
 if(st.since!=null&&st.since!=='')rows+=kv('Session since · ET',esc(liveWhen(st.since)));
 return '<section class="card pad"><div class="between"><h2>Live bridge</h2>'+tag('Read-only')+'</div><p class="sub">Rithmic Paper quotes, bars, depth and trade prints are streamed through the local bridge. The engine only reads market data — no orders are placed.</p><hr>'+rows+'<p class="sub">The adapter keeps the password in memory for the session. It does not write a credentials file.</p></section>';
}
function liveCopy(state){
 const raw=String((liveStatus&&liveStatus.message)||'');
 if(state==='offline'){
  if(/not installed/i.test(raw))return {title:'Live bridge not installed',desc:'The live bridge executable is missing. Place QBitEngineLive.exe in the live\\ folder next to QBitEngine.exe, then refresh status.'};
  if(/not responding|retry in a moment/i.test(raw))return {title:'Live bridge not responding',desc:'The local bridge is not answering yet. It may still be starting; this page keeps retrying automatically.'};
  if(/starting/i.test(raw))return {title:'Starting the live bridge',desc:'The engine is launching the local Rithmic bridge. This page keeps polling and opens the stream automatically when it responds.'};
  return {title:'Live bridge not running',desc:'The local Rithmic bridge is not responding. Start the bridge, then connect below.'};
 }
 if(state==='error')return {title:'Live connection error',desc:'The live bridge reported a problem. Review the message and try again.'};
 if(state==='disconnected')return {title:'Rithmic Paper disconnected',desc:'The stream stopped. Reconnect to resume the live chart, indicators and order book.'};
 return {title:'Connect Rithmic Paper',desc:'Enter your Rithmic Paper credentials to stream quotes, 1-minute or faster candles, depth and order-flow indicators.'};
}
function liveConnectBody(state){
 if(liveStatus?.options_only)return card('<h2>Options bridge connected</h2><p>'+esc(liveStatus.message)+'</p><br>'+btn('Open SPX heatmap','options','primary'));
 const st=liveStatus||{},copy=liveCopy(state);
 const msg=st.message||(state==='offline'?'Live bridge not running.':'');
 const cls=state==='unconfigured'?'callout':'callout warn';
 const extra=state==='offline'?'<p class="sub">The bridge runs locally on this machine and is started automatically when possible. Keep it running; this page keeps polling and opens the stream automatically once the bridge responds. Use Refresh status to check immediately.</p>':'';
 return grid(card('<div class="between"><h2 id="liveStateTitle">'+copy.title+'</h2>'+tag('Paper account')+'</div><div class="'+cls+'" id="liveStateMsgWrap"'+(msg?'':' hidden')+'><span id="liveStateMsg">'+esc(msg)+'</span></div><p id="liveStateDesc">'+copy.desc+'</p>'+extra+liveFormHTML()),liveInfoHTML(state));
}
function wireLiveSystem(){
 const sys=$('#liveSystem'),gw=$('#liveGateway');if(!sys||!gw)return;
 sys.addEventListener('change',()=>{
  liveLastSystem=sys.value;
  const systems=liveSystems(),entry=systems.find(s=>s.name===sys.value)||systems[0]||{gateways:[],default:''};
  const gws=(entry.gateways||[]).slice();
  let pref='';
  if(entry.default&&gws.includes(entry.default))pref=entry.default;
  else if(liveLastGateway&&gws.includes(liveLastGateway))pref=liveLastGateway;
  else pref=gws[0]||'';
  gw.innerHTML=gws.map(g=>'<option value="'+esc(g)+'">'+esc(g)+'</option>').join('');
  gw.value=pref;liveLastGateway=pref;
 });
 gw.addEventListener('change',()=>{liveLastGateway=gw.value});
}
function wireLiveControls(){
 const sel=$('#liveSymbol');if(sel)sel.addEventListener('change',()=>{liveSymbol=sel.value;livePick()});
 const tf=$('#liveTf');if(tf)tf.addEventListener('change',()=>{liveTf=tf.value;livePick()});
 document.querySelectorAll('[data-live-range]').forEach(b=>b.addEventListener('click',()=>{liveRange=b.dataset.liveRange||'60m';livePick()}));
 const retry=$('#liveRetry');if(retry)retry.addEventListener('click',()=>{liveAgain=true;if(!liveBusyId)liveSchedule(ticket,0)});
 const indBtn=$('#liveIndBtn');if(indBtn)indBtn.addEventListener('click',()=>{liveInd.open=!liveInd.open;saveLiveInd();syncIndUI()});
 const dis=$('#liveDisconnect');if(dis)dis.addEventListener('click',liveDisconnect);
 const form=$('#liveForm');
 if(form){form.addEventListener('submit',liveConnect);const u=$('#liveUser');if(u)u.addEventListener('input',()=>{liveLastUser=u.value});wireLiveSystem()}
}

/* ---------- in-place quote / meta / warning updates ---------- */
function liveUpdate(){
 const st=liveStatus||{},state=liveStateNow();
 const msgEl=$('#liveStateMsg'),wrap=$('#liveStateMsgWrap');
 if(msgEl&&wrap){const m=st.message||'';if(m){msgEl.textContent=m;wrap.hidden=false}else{msgEl.textContent='';wrap.hidden=true}}
 if(state!=='connected'){
  const titleEl=$('#liveStateTitle'),descEl=$('#liveStateDesc');
  if(titleEl&&descEl){const c=liveCopy(state);if(titleEl.textContent!==c.title)titleEl.textContent=c.title;if(descEl.textContent!==c.desc)descEl.textContent=c.desc}
  return;
 }
 const d=liveData||{},q=d.quote||{},bars=liveBars,dec=liveSymDec(),tick=liveSymTick();
 const set=(id,text,cls)=>{const el=$('#lq-'+id);if(el){el.textContent=text;el.className=cls||''}};
 const sub=(id,text)=>{const el=$('#lq-'+id+'-s');if(el)el.textContent=text||''};
 const bid=q.bid,ask=q.ask,chg=d.change,pct=d.change_pct;
 const spread=(bid!=null&&ask!=null&&Number.isFinite(Number(bid))&&Number.isFinite(Number(ask)))?Number(ask)-Number(bid):null;
 const lastTime=liveClock(q.last_time);
 set('last',livePx(q.last,dec));
 sub('last',[q.last_size!=null?'size '+num(q.last_size,0):'',lastTime?'@ '+lastTime+' ET':''].filter(Boolean).join(' '));
 set('bid',livePx(bid,dec));sub('bid',q.bid_size!=null?'size '+num(q.bid_size,0):'');
 set('ask',livePx(ask,dec));sub('ask',q.ask_size!=null?'size '+num(q.ask_size,0):'');
 set('spread',livePx(spread,dec));
 sub('spread',spread==null?'':(tick>0?(Math.round(spread/tick)+' tick'+(Math.round(spread/tick)===1?'':'s')):''));
 set('change',liveSignedPx(chg,dec),tone(chg));sub('change',pct==null?'':liveSigned(pct,2)+'%');
 const hi=d.high!=null?d.high:(bars.length?Math.max(...bars.map(b=>Number(b[2]))):null);
 const lo=d.low!=null?d.low:(bars.length?Math.min(...bars.map(b=>Number(b[3]))):null);
 const op=d.open!=null?d.open:(bars.length?bars[0][1]:null);
 const vol=d.volume!=null?d.volume:(bars.length?bars.reduce((s,b)=>s+(Number(b[5])||0),0):null);
 set('open',livePx(op,dec));set('high',livePx(hi,dec));set('low',livePx(lo,dec));set('volume',liveNum(vol,0));
 const meta=$('#liveMeta');
 if(meta){const parts=[d.contract,d.exchange,d.session_date?String(d.session_date)+' session':'',d.truncated?'truncated history':''].filter(Boolean);meta.textContent=parts.join(' · ')||'Rithmic Paper · '+liveTfLabel()+' bars'}
 const src=$('#liveSource');if(src)src.textContent=[d.source?String(d.source):'Rithmic Paper',st.user?String(st.user):'','read-only'].filter(Boolean).join(' · ');
 const upd=$('#liveUpdated');
 if(upd){const c=liveClock(d.updated_ms);upd.textContent=(c?'Updated '+c+' ET':'New York (ET)')+' · '+liveTfLabel()+' bars · '+liveRangeLabel(liveRange)}
 const warn=$('#liveWarn');
 if(warn){const m=(liveBarsErr&&!liveWarm(liveBarsErr)?liveBarsErr:'')||liveTradeErrText();warn.hidden=!m;if(m)warn.textContent=m}
 liveUpdateTradeInfo();
}

/* ---------- order book (polled ~700ms while connected) ---------- */
function liveBookSchedule(id,delay){clearTimeout(liveBookTimer);liveBookTimer=null;if(view!=='live'||id!==ticket||stopped)return;liveBookTimer=setTimeout(()=>{liveBookTimer=null;liveBookTick(id)},delay)}
function liveBookStop(){clearTimeout(liveBookTimer);liveBookTimer=null;liveBookReq++;liveBookData=null;liveBookErr='';liveBookFast=false;liveBookTickSize=0;liveBookCenterKey=''}
async function liveBookTick(id){
 if(view!=='live'||id!==ticket||stopped||liveBookBusy)return;
 if(liveStateNow()!=='connected')return;
 liveBookBusy=true;const req=liveBookReq;
 try{
  const b=await api('live_book',{symbol:liveSymbol});
  if(view!=='live'||id!==ticket||stopped)return;
  if(req!==liveBookReq)return;
  liveBookData=b;liveBookErr='';liveBookUpdate();
 }catch(e){
  if(view!=='live'||id!==ticket||stopped)return;
  if(req===liveBookReq){liveBookErr=(e&&e.message)||'Order book unavailable.';liveBookUpdate()}
 }finally{
  liveBookBusy=false;
  if(view==='live'&&!stopped&&liveStateNow()==='connected'){const fast=liveBookFast;liveBookFast=false;liveBookSchedule(ticket,fast?0:700)}
 }
}
function liveBookInferTick(bids,asks){
 const px=[];
 for(const x of bids)px.push(Number(x[0]));
 for(const x of asks)px.push(Number(x[0]));
 px.sort((a,b)=>a-b);
 let min=Infinity;
 for(let i=1;i<px.length;i++){const d=px[i]-px[i-1];if(d>1e-9&&d<min)min=d}
 return Number.isFinite(min)&&min>0?min:0;
}
function liveBookUpdate(){
 const el=$('#liveBook');if(!el)return;
 const contractEl=$('#liveBookContract'),lastEl=$('#lbLast'),lastMetaEl=$('#lbLastMeta'),spreadEl=$('#lbSpread'),updEl=$('#lbUpdated'),ladder=$('#liveBookLadder');
 const bestBidEl=$('#lbBestBid'),bestAskEl=$('#lbBestAsk'),bidTotalEl=$('#lbBidTotal'),askTotalEl=$('#lbAskTotal'),bidLevelsEl=$('#lbBidLevels'),askLevelsEl=$('#lbAskLevels'),noteEl=$('#lbNote');
 if(!contractEl||!ladder)return;
 const info=liveSymInfo(liveSymbol),b=liveBookData,err=liveBookErr,dec=liveSymDec();
 const px=v=>livePx(v,dec);
 const numOr=(v,def)=>{if(v==null||v==='')return def;const x=Number(v);return Number.isFinite(x)?x:def};
 const validLv=x=>Array.isArray(x)&&x.length>=2&&Number.isFinite(Number(x[0]))&&Number.isFinite(Number(x[1]))&&Number(x[0])>0&&Number(x[1])>0;
 const bids=(b&&Array.isArray(b.bids)?b.bids:[]).filter(validLv);
 const asks=(b&&Array.isArray(b.asks)?b.asks:[]).filter(validLv);
 contractEl.textContent=(b&&b.contract)?String(b.contract):(info.symbol||liveSymbol);
 const arrBid=bids.length?Number(bids[0][0]):null,arrAsk=asks.length?Number(asks[0][0]):null;
 const fBestBid=numOr(b&&b.best_bid,null),fBestAsk=numOr(b&&b.best_ask,null);
 const bestBid=(fBestBid!=null&&fBestBid>0)?fBestBid:arrBid;
 const bestAsk=(fBestAsk!=null&&fBestAsk>0)?fBestAsk:arrAsk;
 const fSpread=numOr(b&&b.spread,null);
 const spread=(fSpread!=null)?fSpread:((bestBid!=null&&bestAsk!=null&&bestAsk>bestBid)?bestAsk-bestBid:null);
 let last=null;
 if(b&&numOr(b.last,null)!=null&&Number(b.last)>0)last=Number(b.last);
 else {const q=(liveData&&liveData.quote)||{};const ql=numOr(q.last,null);if(ql!=null&&ql>0)last=ql}
 const lastSize=numOr(b&&b.last_size,null);
 const lastTime=b&&b.last_time?(liveClock(b.last_time)||String(b.last_time)):'';
 const l1=!!(b&&b.full_depth===false);
 if(lastEl)lastEl.textContent=px(last);
 if(lastMetaEl){const parts=[];if(lastSize!=null&&lastSize>0)parts.push('× '+num(lastSize,0));if(lastTime)parts.push('@ '+lastTime+' ET');lastMetaEl.textContent=parts.join(' ')}
 if(spreadEl)spreadEl.textContent=spread!=null?px(spread):'—';
 if(updEl){const c=b?liveClock(b.updated_ms):'';updEl.textContent=c?'Updated '+c+' ET':(liveStateNow()==='connected'?'Awaiting depth…':'')}
 if(noteEl){noteEl.hidden=!(l1&&(bids.length>0||asks.length>0));noteEl.textContent=l1?'L1 only (paper) — full depth not streamed':''}
 const emptyHtml=msg=>'<div class="live-book-empty"><h3>Order book not available</h3><p class="sub">'+esc(msg)+'</p></div>';
 if(err||!b||b.has_book===false||(!bids.length&&!asks.length)){
  liveBookTickSize=0;liveBookCenterKey='';
  if(bestBidEl)bestBidEl.textContent='—';if(bestAskEl)bestAskEl.textContent='—';
  if(bidTotalEl)bidTotalEl.textContent='—';if(askTotalEl)askTotalEl.textContent='—';
  if(bidLevelsEl)bidLevelsEl.textContent='';if(askLevelsEl)askLevelsEl.textContent='';
  const msg=err||((b&&b.has_book===false)?'The bridge reports no order book for this symbol.':'No bid/ask levels are available right now.');
  const html=emptyHtml(msg);
  if(ladder.dataset.sig!==html){ladder.innerHTML=html;ladder.dataset.sig=html}
  return;
 }
 const sortedBids=bids.slice().sort((a,c)=>Number(c[0])-Number(a[0])).slice(0,24);
 const sortedAsks=asks.slice().sort((a,c)=>Number(a[0])-Number(c[0])).slice(0,24);
 const fullDepth=!!(b.full_depth===true)||sortedBids.length>1||sortedAsks.length>1;
 const inferred=liveBookInferTick(sortedBids,sortedAsks);
 liveBookTickSize=(fullDepth&&inferred>0)?inferred:0;
 const tol=liveBookTickSize>0?liveBookTickSize*0.51:Math.pow(10,-dec)*0.51;
 let lastAskIdx=-1,lastBidIdx=-1;
 if(last!=null){
  for(let i=0;i<sortedAsks.length;i++){if(Math.abs(Number(sortedAsks[i][0])-last)<=tol){lastAskIdx=i;break}}
  if(lastAskIdx<0)for(let i=0;i<sortedBids.length;i++){if(Math.abs(Number(sortedBids[i][0])-last)<=tol){lastBidIdx=i;break}}
 }
 const bidTotal=numOr(b&&b.bid_total,sortedBids.reduce((s,x)=>s+Number(x[1]),0));
 const askTotal=numOr(b&&b.ask_total,sortedAsks.reduce((s,x)=>s+Number(x[1]),0));
 const bidLevels=numOr(b&&b.bid_levels,sortedBids.length);
 const askLevels=numOr(b&&b.ask_levels,sortedAsks.length);
 if(bestBidEl)bestBidEl.textContent=px(bestBid);
 if(bestAskEl)bestAskEl.textContent=px(bestAsk);
 if(bidTotalEl)bidTotalEl.textContent=num(bidTotal,0);
 if(askTotalEl)askTotalEl.textContent=num(askTotal,0);
 if(bidLevelsEl)bidLevelsEl.textContent=bidLevels>0?('· '+num(bidLevels,0)+' lvl'+(bidLevels===1?'':'s')):'';
 if(askLevelsEl)askLevelsEl.textContent=askLevels>0?('· '+num(askLevels,0)+' lvl'+(askLevels===1?'':'s')):'';
 const maxSize=Math.max(1,...sortedBids.map(x=>Number(x[1])),...sortedAsks.map(x=>Number(x[1])));
 const pct=size=>Math.max(4,Math.min(48,Math.round(4+44*Math.max(0,Math.min(1,Number(size)/maxSize)))));
 const askRow=(x,i)=>{const price=Number(x[0]),size=Number(x[1]);return '<div class="lb-row ask'+(i===lastAskIdx?' last':'')+'" data-side="ask" data-price="'+esc(String(price))+'"><i class="lb-depth ask" style="--p:'+pct(size)+'"></i><span class="lb-bid"></span><span class="lb-price">'+esc(px(price))+'</span><span class="lb-ask">'+esc(num(size,0))+'</span></div>'};
 const bidRow=(x,i)=>{const price=Number(x[0]),size=Number(x[1]);return '<div class="lb-row bid'+(i===lastBidIdx?' last':'')+'" data-side="bid" data-price="'+esc(String(price))+'"><i class="lb-depth bid" style="--p:'+pct(size)+'"></i><span class="lb-bid">'+esc(num(size,0))+'</span><span class="lb-price">'+esc(px(price))+'</span><span class="lb-ask"></span></div>'};
 const asksHtml=sortedAsks.map((x,i)=>askRow(x,i)).reverse().join('');
 const bidsHtml=sortedBids.map((x,i)=>bidRow(x,i)).join('');
 const lastTag=(last!=null&&lastAskIdx<0&&lastBidIdx<0)?'<span class="lb-last-tag" id="lbLastTag">Last '+esc(px(last))+'</span>':'';
 const divider='<div class="live-book-divider" id="liveBookDivider"><span>Spread <b>'+esc(spread!=null?px(spread):'—')+'</b></span>'+(lastTag||'<span></span>')+'</div>';
 const html=asksHtml+divider+bidsHtml;
 if(ladder.dataset.sig!==html){
  ladder.innerHTML=html;ladder.dataset.sig=html;
  const ck=liveSymbol+'|'+sortedAsks.length+'|'+sortedBids.length;
  if(liveBookCenterKey!==ck){
   liveBookCenterKey=ck;
   const dv=ladder.querySelector('.live-book-divider');
   if(dv){const target=dv.offsetTop+dv.offsetHeight/2-ladder.clientHeight/2;ladder.scrollTop=Math.max(0,Math.round(target))}
  }
 }
}

/* ---------- connect / disconnect ---------- */
async function liveConnect(e){
 e.preventDefault();
 const form=e.currentTarget;
 if(liveConnecting||!form)return;
 const id=ticket,fd=new FormData(form);
 const user=String(fd.get('user')||'').trim(),pass=String(fd.get('pass')||'');
 const systems=liveSystems();
 let system=String(fd.get('system')||'').trim();
 if(!system||!systems.some(s=>s.name===system))system=(systems[0]||{}).name||'Rithmic Paper Trading';
 const entry=systems.find(s=>s.name===system)||{gateways:[],default:''};
 let gateway=String(fd.get('gateway')||'').trim();
 if(!gateway||!(entry.gateways||[]).includes(gateway))gateway=entry.default||((entry.gateways||[])[0]||'Europe');
 const safe=s=>{const t=String(s==null?'':s);return pass?t.split(pass).join('••••'):t};
 const say=(t,cls)=>{const el=$('#liveFormMsg');if(el){el.textContent=t;el.className='sub '+(cls||'')}};
 if(!user||!pass){say('Enter your Rithmic user ID and password.','bad');return}
 if(!form.reportValidity())return;
 liveConnecting=true;liveLastUser=user;liveLastSystem=system;liveLastGateway=gateway;
 const btn=$('#liveConnectBtn');if(btn){btn.disabled=true;btn.textContent='Connecting…'}
 say('Contacting the live bridge…','');
 liveReq++;liveTrReq++;liveBookReq++;
 try{
  const args={user,pass,system,gateway};
  if(liveHasCatalogSymbols())args.symbols=liveSymbolList();
  const raw=await api('live_connect',args);
  if(view!=='live'||id!==ticket)return;
  const res=raw&&typeof raw==='object'?raw:{ok:true};
  const ok=res.ok!==false,state=res.state&&liveStates[res.state]?res.state:(ok?'connected':'error');
  liveReq++;liveTrReq++;liveBookReq++;
  liveStatus={...(liveStatus||{}),state,message:safe(res.message||''),available:true,user,system,gateway};
  liveData=null;liveBars=[];liveBarsErr='';liveTradeData={};liveDerived=null;liveHover=null;liveKey='';liveView={follow:true,initialized:false,start:0,end:0,span:0,pad:0,fit:0};liveBookData=null;liveBookErr='';liveBookFast=true;liveBookTickSize=0;liveBookCenterKey='';
  liveRender();
  if(!ok){const fm=$('#liveFormMsg');if(fm){fm.textContent=safe(res.message||'Connection failed.');fm.className='sub bad'}}
  else if(res.message&&(state==='connected'||state==='connecting'))message(safe(res.message));
  liveAgain=true;if(!liveBusyId)liveSchedule(ticket,0);
 }catch(err){
  if(view!=='live'||id!==ticket)return;
  liveReq++;
  const m=safe((err&&err.message)||'Connection failed.');
  liveStatus={...(liveStatus||{}),message:m};
  liveUpdate();
  const fm=$('#liveFormMsg');
  if(fm){fm.textContent=m;fm.className='sub bad'}else message(m);
  liveAgain=true;if(!liveBusyId)liveSchedule(ticket,0);
 }finally{
  liveConnecting=false;
  if(view==='live'&&id===ticket){const b=$('#liveConnectBtn');if(b){b.disabled=false;b.textContent='Connect Rithmic Paper'}}
 }
}
async function liveDisconnect(){
 if(liveDisconnecting)return;
 const id=ticket,btn=$('#liveDisconnect');
 liveDisconnecting=true;if(btn){btn.disabled=true;btn.textContent='Disconnecting…'}
 liveReq++;liveTrReq++;liveBookReq++;
 try{
  const raw=await api('live_disconnect');
  if(view!=='live'||id!==ticket)return;
  const res=raw&&typeof raw==='object'?raw:{ok:true};
  const state=res.state&&liveStates[res.state]?res.state:'disconnected';
  liveReq++;liveTrReq++;liveBookReq++;
  liveStatus={...(liveStatus||{}),state,message:res.message?String(res.message):'',available:true};
  liveData=null;liveBars=[];liveBarsErr='';liveTradeData={};liveDerived=null;liveHover=null;liveKey='';liveView={follow:true,initialized:false,start:0,end:0,span:0,pad:0,fit:0};liveBookData=null;liveBookErr='';liveBookFast=true;liveBookTickSize=0;liveBookCenterKey='';
  liveRender();
  if(res.message)message(String(res.message));
  liveAgain=true;if(!liveBusyId)liveSchedule(ticket,0);
 }catch(err){
  if(view!=='live'||id!==ticket)return;
  liveReq++;
  message((err&&err.message)||'Disconnect failed.');
  liveAgain=true;if(!liveBusyId)liveSchedule(ticket,0);
 }finally{
  liveDisconnecting=false;
  if(view==='live'&&id===ticket){const b=$('#liveDisconnect');if(b){b.disabled=false;b.textContent='Disconnect'}}
 }
}

/* ---------- chart view (pan / zoom) ---------- */
function liveResetView(){
 if(!liveBars.length){liveView={follow:true,initialized:false,start:0,end:0,span:0,pad:0,fit:0};return}
 const tf=liveTfSec(),first=Number(liveBars[0][6]),lastEnd=Number(liveBars[liveBars.length-1][6])+tf;
 const rawSpan=Math.max(tf*2,lastEnd-first);
 const pad=Math.max(tf,rawSpan*0.02);
 const span=rawSpan+2*pad;
 liveView={follow:true,initialized:true,start:first-pad,end:lastEnd+pad,span,pad,fit:span};
}
function liveEnsureView(){
 if(!liveBars.length||!liveView.initialized)return;
 if(liveView.follow){const tf=liveTfSec(),lastEnd=Number(liveBars[liveBars.length-1][6])+tf;liveView.end=lastEnd+liveView.pad;liveView.start=liveView.end-liveView.span}
}
function liveClampView(){
 const v=liveView;if(!v.initialized||!liveBars.length)return;
 const tf=liveTfSec(),first=Number(liveBars[0][6]),lastEnd=Number(liveBars[liveBars.length-1][6])+tf,span=v.span;
 const minS=first-span*0.6,maxE=lastEnd+span*0.4;
 if(v.start<minS){const d=minS-v.start;v.start+=d;v.end+=d}
 if(v.end>maxE){const d=v.end-maxE;v.start-=d;v.end-=d}
}
function liveZoomBy(factor,pxFrac){
 const v=liveView;if(!v.initialized||!liveBars.length)return;
 const tf=liveTfSec(),lastEnd=Number(liveBars[liveBars.length-1][6])+tf;
 const minSpan=Math.max(tf*6,30),maxSpan=Math.max(v.fit*2.5,tf*120);
 const newSpan=Math.min(maxSpan,Math.max(minSpan,v.span*factor));
 const frac=Math.min(1,Math.max(0,pxFrac));
 if(v.follow&&frac>=0.82){
  v.follow=true;v.span=newSpan;v.end=lastEnd+v.pad;v.start=v.end-newSpan;
 }else{
  const anchor=v.start+frac*v.span;
  v.follow=false;v.span=newSpan;v.end=anchor+(1-frac)*newSpan;v.start=v.end-newSpan;
 }
 liveClampView();livePaint();
}

/* ---------- derived indicator data (cached per data/settings change) ---------- */
function liveDerive(){
 if(liveDerived)return liveDerived;
 const bars=liveBars,N=bars.length,tf=liveTfSec();
 const offs=new Array(N),sDays=new Array(N),wDays=new Array(N),mKeys=new Array(N);
 for(let i=0;i<N;i++){
  const b=bars[i],off=liveBarOffset(b);
  offs[i]=off;
  const et=liveEtParts(Number(b[6]),off),sd=liveSessionDay(et);
  sDays[i]=sd;wDays[i]=liveWeekDay(sd);mKeys[i]=liveMonthKey(sd);
 }
 // CVD = cumulative sum of bar[7] from the first loaded bar (inclusive of the current bar)
 const cvd=new Array(N);let acc=0;
 for(let i=0;i<N;i++){const dv=Number(bars[i][7]);acc+=Number.isFinite(dv)?dv:0;cvd[i]=acc}
 const vwapMap={};
 for(const inst of liveIndInstances('vwap')){
  const keyOf=inst.anchor==='weekly'?i=>'w'+wDays[i]:inst.anchor==='monthly'?i=>'m'+mKeys[i]:i=>'s'+sDays[i];
  const sums=new Map(),vw=new Array(N).fill(null),u1=new Array(N).fill(null),l1=new Array(N).fill(null),u2=new Array(N).fill(null),l2=new Array(N).fill(null);
  const b1=!!inst.bands&&inst.k1>0,b2=!!inst.bands&&inst.k2>0;
  for(let i=0;i<N;i++){
   const b=bars[i],key=keyOf(i),vol=Number(b[5])||0;
   const tp=(Number(b[2])+Number(b[3])+Number(b[4]))/3;
   let s=sums.get(key);if(!s){s={w:0,wtp:0,wtp2:0,vwap:null,sigma:0};sums.set(key,s)}
   if(vol>0&&Number.isFinite(tp)){
    s.w+=vol;s.wtp+=vol*tp;s.wtp2+=vol*tp*tp;
    if(s.w>0){s.vwap=s.wtp/s.w;let variance=s.wtp2/s.w-s.vwap*s.vwap;if(variance<0)variance=0;s.sigma=Math.sqrt(variance)}
   }
   if(s.vwap!=null){
    vw[i]=s.vwap;
    if(b1){u1[i]=s.vwap+inst.k1*s.sigma;l1[i]=s.vwap-inst.k1*s.sigma}
    if(b2){u2[i]=s.vwap+inst.k2*s.sigma;l2[i]=s.vwap-inst.k2*s.sigma}
   }
  }
  vwapMap[inst.id]={vwap:vw,u1:b1?u1:null,l1:b1?l1:null,u2:b2?u2:null,l2:b2?l2:null};
 }
 const volMaMap={};
 for(const inst of liveIndInstances('volume')){
  if(!inst.ma)continue;
  const p=Math.max(1,Math.round(inst.maPeriod)||20),ma=new Array(N).fill(null);let sum=0;
  for(let i=0;i<N;i++){sum+=Number(bars[i][5])||0;if(i>=p)sum-=Number(bars[i-p][5])||0;if(i>=p-1)ma[i]=sum/p}
  volMaMap[inst.id]=ma;
 }
 liveDerived={offs,sDays,wDays,mKeys,cvd,vwapMap,volMaMap};
 return liveDerived;
}

/* ---------- canvas: price + VWAP/bands + Big Trades + volume pane(s) + delta/CVD pane(s) ---------- */
function livePaint(){
 if(view!=='live')return;
 const el=$('#liveBars');if(!el)return;
 const {g,w,h,line}=context(el);
 const legend=$('#liveLegend');
 const setLegend=html=>{if(legend&&legend.dataset.sig!==html){legend.innerHTML=html;legend.dataset.sig=html}};
 const debug=o=>{try{window.__qbitLive=o}catch{}};
 const bars=liveBars,err=liveBarsErr&&!liveWarm(liveBarsErr)?liveBarsErr:'';
 const dec=liveSymDec();
 if(!bars.length){
  g.fillStyle='#dfdcd4';
  g.fillText(err?'Live bars unavailable — retrying…':'Waiting for live bars…',18,40);
  setLegend('<span class="sub">'+(err?'Bars unavailable':'Waiting for live bars')+'</span>');
  debug({bars:0,view:liveView,ind:liveInd,ticks:[],bubbles:[],barData:bars,tradeData:liveTradeData});
  return;
 }
 liveEnsureView();
 const d=liveDerive(),tf=liveTfSec(),rangeSec=Math.max(1,liveView.end-liveView.start);
 const left=15,right=w-77,W=Math.max(1,right-left),top=12,axisH=24,gap=8;
 const xOf=t=>left+((t-liveView.start)/rangeSec)*W;
 const etOffAt=t=>liveEtOffsetAt(t,d.offs);
 const etOffMid=etOffAt((liveView.start+liveView.end)/2);
 const vols=liveIndInstances('volume'),deltas=liveIndInstances('delta'),vwapInsts=liveIndInstances('vwap'),btInsts=liveIndInstances('bigTrades');
 // pane layout
 const plotH=Math.max(120,h-axisH-top);
 const avail=plotH-gap*(vols.length+deltas.length);
 let volH=vols.length?Math.max(42,Math.min(84,avail*0.14)):0;
 let deltaH=deltas.length?Math.max(58,Math.min(104,avail*0.18)):0;
 let priceH=avail-vols.length*volH-deltas.length*deltaH;
 if(priceH<150){const sc=Math.max(.25,(avail-150)/Math.max(1,vols.length*volH+deltas.length*deltaH));volH*=sc;deltaH*=sc;priceH=avail-vols.length*volH-deltas.length*deltaH}
 const priceTop=top,priceBase=priceTop+priceH;
 let py=priceBase;
 const volPanes=vols.map(inst=>{const p={inst,top:py+gap,base:py+gap+volH};py=p.base;return p});
 const deltaPanes=deltas.map(inst=>{const p={inst,top:py+gap,base:py+gap+deltaH};py=p.base;return p});
 const lastPaneBottom=py;
 // visible bars
 const visIdx=[];
 for(let i=0;i<bars.length;i++){const e=Number(bars[i][6]);if(e+tf>liveView.start&&e<liveView.end)visIdx.push(i)}
 // price domain: visible bars + enabled VWAP/bands + live last price when latest is visible
 let hi=-Infinity,lo=Infinity;
 for(const i of visIdx){const b=bars[i],bh=Number(b[2]),bl=Number(b[3]);if(Number.isFinite(bh)&&bh>hi)hi=bh;if(Number.isFinite(bl)&&bl<lo)lo=bl}
 for(const inst of vwapInsts){
  const m=d.vwapMap[inst.id];if(!m)continue;
  for(const arr of [m.vwap,m.u1,m.l1,m.u2,m.l2]){
   if(!arr)continue;
   for(const i of visIdx){const v=arr[i];if(v!=null&&Number.isFinite(v)){if(v>hi)hi=v;if(v<lo)lo=v}}
  }
 }
 const lastBar=bars[bars.length-1],lastEpoch=Number(lastBar[6]);
 const latestVisible=visIdx.length>0&&visIdx[visIdx.length-1]===bars.length-1;
 const q=(liveData&&liveData.quote)||{};
 const qLast=Number(q.last),hasQ=Number.isFinite(qLast)&&qLast>0,lastPrice=hasQ?qLast:Number(lastBar[4]);
 if(latestVisible&&Number.isFinite(lastPrice)){if(lastPrice>hi)hi=lastPrice;if(lastPrice<lo)lo=lastPrice}
 if(!Number.isFinite(hi)||!Number.isFinite(lo)){hi=Number(lastBar[2])||1;lo=Number(lastBar[3])||0}
 const padP=Math.max((hi-lo)*.05,(liveSymTick()||0)*2,Math.abs(hi)*0.00002,1e-6),ceil=hi+padP,floor=lo-padP;
 const yOf=v=>priceTop+(ceil-v)*priceH/(ceil-floor);
 // ET-aligned time ticks
 const multiDay=rangeSec>20*3600;
 const steps=[1,2,5,10,15,30,60,120,300,600,900,1800,3600,7200,14400,21600,43200,86400,172800,259200,604800,1209600,2592000];
 let stepSec=steps[steps.length-1];
 for(const s of steps){if((s/rangeSec)*W>=72){stepSec=s;break}}
 const etStart=liveView.start+etOffMid;
 const firstTick=Math.ceil(etStart/stepSec)*stepSec;
 const ticks=[];
 for(let tt=firstTick;tt-etOffMid<liveView.end;tt+=stepSec){
  const t=tt-etOffMid;if(t<liveView.start-0.001)continue;
  const et=liveEtParts(t,etOffAt(t));
  const label=(multiDay&&et.h===0&&et.mi===0)?liveMd(et.day):(livePad2(et.h)+':'+livePad2(et.mi));
  ticks.push({t,x:xOf(t),label});
 }
 // hover: nearest bar by time
 const hx=liveHover?liveHover.x:null,hy=liveHover?liveHover.y:null;
 let selIdx=-1;
 if(hx!=null&&hx>=left-2&&hx<=right+2){
  const tSec=liveView.start+((Math.max(left,Math.min(right,hx))-left)/W)*rangeSec;
  let lo2=0,hi2=bars.length-1,idx=-1;
  while(lo2<=hi2){const mid=(lo2+hi2)>>1;if(Number(bars[mid][6])<=tSec){idx=mid;lo2=mid+1}else hi2=mid-1}
  let best=-1,bd=Infinity;
  for(const j of [idx-1,idx,idx+1]){if(j<0||j>=bars.length)continue;const c=Number(bars[j][6])+tf/2;const dd=Math.abs(c-tSec);if(dd<bd){bd=dd;best=j}}
  selIdx=best;
 }
 const hoverInside=hx!=null&&hx>=left&&hx<=right;
 const legendIdx=(hoverInside&&selIdx>=0)?selIdx:bars.length-1;
 // big trades: project, hover-hit, cap
 let hoverTrade=null;
 const bubbles=[];
 if(btInsts.length){
  const margin=tf*1.5;
  for(const inst of btInsts){
   const td=liveTradeData[inst.id];if(!td||!td.trades||!td.trades.length)continue;
   for(const tr of td.trades){
    const ms=Number(tr[0]),price=Number(tr[1]),size=Number(tr[2]),side=Number(tr[3])||0;
    if(!(size>0)||!(price>=floor&&price<=ceil))continue;
    const tSec=ms/1000;
    if(tSec<liveView.start-margin||tSec>liveView.end+margin)continue;
    const bx=xOf(tSec),by=yOf(price);
    if(bx<left-20||bx>right+20)continue;
    const r=Math.max(3,Math.min(18,Math.sqrt(size)*0.55));
    bubbles.push({x:bx,y:by,r,size,side,price,ms,tSec,inst:inst.id});
   }
  }
  if(bubbles.length>3000){bubbles.sort((a,b)=>b.size-a.size);bubbles.length=3000}
  if(hx!=null&&hy!=null&&hy>=priceTop&&hy<=priceBase){
   let best=null;
   for(const b of bubbles){const dx=b.x-hx,dy=b.y-hy,dd=Math.sqrt(dx*dx+dy*dy);if(dd<=b.r+5){const score=dd-b.r;if(!best||score<best.score)best={score,b}}}
   if(best)hoverTrade=best.b;
  }
 }
 // --- draw: grid / panes ---
 for(const tk of ticks)line(tk.x,priceTop,tk.x,lastPaneBottom,'#1f1e1b');
 for(const vp of volPanes)line(left,vp.top,right,vp.top,'#292721');
 for(const dp of deltaPanes)line(left,dp.top,right,dp.top,'#292721');
 const priceLabels=[];
 for(let k=0;k<=5;k++){const price=ceil-(ceil-floor)*k/5,Y=yOf(price);line(left,Y,right,Y,'#2a2824');g.fillStyle='#99958c';const lbl=num(price,dec);priceLabels.push(lbl);g.fillText(lbl,w-68,Y+4)}
 // --- candles ---
 const ww=Math.max(1,Math.min(20,(tf/rangeSec)*W*0.68));
 g.lineWidth=1;
 for(const i of visIdx){
  const b=bars[i],X=xOf(Number(b[6])+tf/2);
  const o=Number(b[1]),bh=Number(b[2]),bl=Number(b[3]),c=Number(b[4]);
  const color=c>=o?'#dfdcd4':'#ff5a36';
  line(X,yOf(bh),X,yOf(bl),color);
  g.fillStyle=color;g.fillRect(X-ww/2,Math.min(yOf(o),yOf(c)),ww,Math.max(1,Math.abs(yOf(o)-yOf(c))));
 }
 // --- VWAP + bands (clipped to price pane) ---
 if(vwapInsts.length&&visIdx.length){
  g.save();g.beginPath();g.rect(left,priceTop,W,priceH);g.clip();
  const drawSeries=(arr,color,width,dash)=>{
   if(!arr)return;
   g.strokeStyle=color;g.lineWidth=width;g.setLineDash(dash||[]);g.beginPath();
   let started=false,prev=-2;
   for(const i of visIdx){
    const v=arr[i];
    if(v==null||!Number.isFinite(v)){started=false;continue}
    const x=xOf(Number(bars[i][6])+tf/2),y=yOf(v);
    if(!started||i!==prev+1){g.moveTo(x,y);started=true}else g.lineTo(x,y);
    prev=i;
   }
   g.stroke();g.setLineDash([]);
  };
  for(const inst of vwapInsts){
   const m=d.vwapMap[inst.id];if(!m)continue;
   const c=inst.color||'#efbd81';
   drawSeries(m.u2,c+'66',1,[2,4]);drawSeries(m.l2,c+'66',1,[2,4]);
   drawSeries(m.u1,c+'aa',1,[3,3]);drawSeries(m.l1,c+'aa',1,[3,3]);
   drawSeries(m.vwap,c,1.6,[]);
  }
  g.restore();
 }
 // --- Big Trades bubbles (clipped to price pane) ---
 if(bubbles.length){
  g.save();g.beginPath();g.rect(left,priceTop,W,priceH);g.clip();
  for(const b of bubbles){
   const col=b.side===1?'#62e0b4':b.side===-1?'#ff5a36':'#cfc9bc';
   const hov=b===hoverTrade;
   g.globalAlpha=hov?0.34:0.2;g.fillStyle=col;g.beginPath();g.arc(b.x,b.y,b.r,0,Math.PI*2);g.fill();
   g.globalAlpha=1;g.strokeStyle=col;g.lineWidth=hov?2.6:1.3;g.beginPath();g.arc(b.x,b.y,b.r,0,Math.PI*2);g.stroke();
   if(hov){g.globalAlpha=.6;g.lineWidth=1;g.beginPath();g.arc(b.x,b.y,b.r+3.5,0,Math.PI*2);g.stroke();g.globalAlpha=1}
  }
  g.restore();
 }
 // --- last price line + tag (when newest bar is in view) ---
 if(latestVisible&&Number.isFinite(lastPrice)){
  const tagPrice=lastPrice,up=tagPrice>=Number(lastBar[1]),tagColor=up?'#dfdcd4':'#ff5a36';
  const tagY=Math.max(priceTop+9,Math.min(priceBase-9,yOf(tagPrice)));
  line(left,tagY,right,tagY,tagColor+'66',[4,4]);
  g.fillStyle=tagColor;g.fillRect(w-75,tagY-9,75,18);g.fillStyle='#0a0a0a';g.fillText(num(tagPrice,dec),w-69,tagY+4);
 }
 // --- volume pane(s) ---
 for(const vp of volPanes){
  const inst=vp.inst,pt=vp.top,pb=vp.base,ph=pb-pt;
  if(ph<4)continue;
  let vmax=1;
  for(const i of visIdx){const v=Number(bars[i][5])||0;if(v>vmax)vmax=v}
  const ma=d.volMaMap[inst.id];
  for(const i of visIdx){
   const b=bars[i],v=Number(b[5])||0;if(v<=0)continue;
   const X=xOf(Number(b[6])+tf/2),bh=Math.max(1,(v/vmax)*ph*0.86),up=Number(b[4])>=Number(b[1]);
   g.fillStyle=up?'#dfdcd44d':'#ff5a364d';g.fillRect(X-ww/2,pb-bh,ww,bh);
  }
  if(ma){
   g.strokeStyle=inst.color||'#8fb7ff';g.lineWidth=1.2;g.beginPath();
   let started=false,prev=-2;
   for(const i of visIdx){
    const v=ma[i];if(v==null||!Number.isFinite(v)){started=false;continue}
    const x=xOf(Number(bars[i][6])+tf/2),y=pb-(v/vmax)*ph*0.86;
    if(!started||i!==prev+1){g.moveTo(x,y);started=true}else g.lineTo(x,y);
    prev=i;
   }
   g.stroke();
  }
  g.fillStyle='#8f8b84';g.fillText('VOL'+(ma?' · MA '+Math.round(inst.maPeriod):''),left+2,pt+12);
  g.fillStyle='#99958c';g.fillText(num(vmax,0),w-65,pt+12);
 }
 // --- delta / CVD pane(s) ---
 for(const dp of deltaPanes){
  const inst=dp.inst,pt=dp.top,pb=dp.base,ph=pb-pt,mid=pt+ph/2;
  if(ph<10)continue;
  let dmax=0,cmin=Infinity,cmax=-Infinity;
  for(const i of visIdx){
   const dv=Number(bars[i][7])||0;if(Math.abs(dv)>dmax)dmax=Math.abs(dv);
   const cv=d.cvd[i];if(Number.isFinite(cv)){if(cv<cmin)cmin=cv;if(cv>cmax)cmax=cv}
  }
  if(dmax<=0)dmax=1;
  if(!Number.isFinite(cmin)||!Number.isFinite(cmax)){cmin=0;cmax=0}
  if(cmax-cmin<1){const c=(cmin+cmax)/2;cmin=c-1;cmax=c+1}
  const cpad=(cmax-cmin)*0.08,cLo=cmin-cpad,cHi=cmax+cpad,cH=(cHi-cLo)||1;
  const yC=v=>pt+(cHi-v)*ph/cH;
  line(left,pt,right,pt,'#1f1e1b');line(left,mid,right,mid,'#3a352e',[3,4]);line(left,pb,right,pb,'#1f1e1b');
  for(const i of visIdx){
   const b=bars[i],dv=Number(b[7])||0,X=xOf(Number(b[6])+tf/2);
   const bh=Math.abs(dv)/dmax*(ph/2*0.82),up=dv>=0,known=b[8]===1;
   g.fillStyle=(up?'#62e0b4':'#ff5a36')+(known?'cc':'88');
   g.fillRect(X-ww/2,up?mid-bh:mid,ww,Math.max(1,bh));
  }
  g.strokeStyle=inst.color||'#f2efe9';g.lineWidth=1.3;g.beginPath();
  let started=false,prev=-2;
  for(const i of visIdx){
   const cv=d.cvd[i];if(!Number.isFinite(cv)){started=false;continue}
   const x=xOf(Number(bars[i][6])+tf/2),y=yC(cv);
   if(!started||i!==prev+1){g.moveTo(x,y);started=true}else g.lineTo(x,y);
   prev=i;
  }
  g.stroke();
  const cLab=inst.color||'#f2efe9';
  g.fillStyle=cLab;g.fillText(num(cHi,0),w-65,pt+10);g.fillText(num((cHi+cLo)/2,0),w-65,mid+4);g.fillText(num(cLo,0),w-65,pb-2);
  g.fillStyle='#8f8b84';g.fillText('DELTA ±'+num(dmax,0)+' · CVD',left+2,pt+12);
 }
 // --- crosshair ---
 if(hoverInside&&hy!=null){
  line(Math.max(left,Math.min(right,hx)),priceTop,Math.max(left,Math.min(right,hx)),lastPaneBottom,'#d5cfc388',[3,3]);
  if(hy>=priceTop&&hy<=priceBase){
   const hp=ceil-((hy-priceTop)/priceH)*(ceil-floor);
   line(left,hy,right,hy,'#d5cfc355',[3,3]);
   g.fillStyle='#d5cfc3';g.fillRect(w-75,hy-9,75,18);g.fillStyle='#0a0a0a';g.fillText(num(hp,dec),w-69,hy+4);
  }
 }
 // --- time axis labels ---
 g.fillStyle='#99958c';
 for(const tk of ticks){const lx=Math.max(2,Math.min(w-40,tk.x-16));g.fillText(tk.label,lx,h-8)}
 // --- legend ---
 let html='';
 if(legendIdx>=0&&bars[legendIdx]){
  const b=bars[legendIdx];
  html+='<span class="live-leg-time">'+esc(liveBarTimeLabel(b,d.offs[legendIdx],tf))+'</span>';
  html+=['O','H','L','C','Vol'].map((s,i)=>'<span class="'+(i===3?tone(Number(b[4])-Number(b[1])):'')+'"><i>'+s+'</i> '+liveNum(b[i+1],i===4?0:dec)+'</span>').join('');
  if(deltas.length){
   const dv=Number(b[7])||0,known=b[8]===1;
   html+='<span><i>Delta</i> '+liveSigned(dv,0)+(known?'':'*')+'</span><span><i>CVD</i> '+liveSigned(d.cvd[legendIdx],0)+'</span>';
  }
 }
 if(hoverTrade){
  const et=liveEtParts(Math.floor(hoverTrade.ms/1000),etOffAt(hoverTrade.ms/1000));
  const tTime=liveMd(et.day)+' '+livePad2(et.h)+':'+livePad2(et.mi)+':'+livePad2(et.s)+' ET';
  const side=hoverTrade.side===1?'BUY':hoverTrade.side===-1?'SELL':'UNKNOWN';
  html+='<span class="live-leg-trade"><i>Big trade</i> '+side+' '+liveNum(hoverTrade.size,0)+' @ '+liveNum(hoverTrade.price,dec)+' · '+esc(tTime)+'</span>';
 }
 if(!html)html='<span class="sub">'+(visIdx.length?'':'No bars in this view — double-click to reset.')+'</span>';
 setLegend(html);
 // --- debug hook (no secrets; used by the UI test harness) ---
 debug({bars:bars.length,view:{start:liveView.start,end:liveView.end,span:liveView.span,fit:liveView.fit,pad:liveView.pad,follow:liveView.follow},ind:liveInd,derived:d,selected:legendIdx,dec,priceLabels,lastTag:latestVisible?livePx(lastPrice,dec):'',hover:hx!=null?{x:hx,y:hy}:null,hoverTrade:hoverTrade?{size:hoverTrade.size,side:hoverTrade.side,price:hoverTrade.price,ms:hoverTrade.ms,inst:hoverTrade.inst}:null,bubbles:bubbles.map(x=>({x:x.x,y:x.y,r:x.r,size:x.size,side:x.side,price:x.price,ms:x.ms,t:x.tSec,inst:x.inst})),ticks:ticks.map(x=>({x:x.x,label:x.label})),panes:{priceTop,priceBase,vol:volPanes.map(p=>({id:p.inst.id,top:p.top,base:p.base})),delta:deltaPanes.map(p=>({id:p.inst.id,top:p.top,base:p.base}))},barData:bars,tradeData:liveTradeData});
}

/* ---------- chart interaction: hover, bubble hit, drag pan, wheel zoom, double-click reset ---------- */
function wireLiveChart(){
 const cv=$('#liveBars');if(!cv)return;
 const at=e=>{const r=cv.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}};
 cv.addEventListener('pointermove',e=>{
  const p=at(e);
  if(liveDrag&&liveView.initialized){
   const dx=e.clientX-liveDrag.x,W=Math.max(1,cv.clientWidth-92),shift=-dx/W*liveDrag.span,v=liveView;
   v.follow=false;v.start=liveDrag.s+shift;v.end=liveDrag.e+shift;v.span=liveDrag.span;
   liveClampView();liveHover={x:p.x,y:p.y};livePaint();return;
  }
  liveHover={x:p.x,y:p.y};livePaint();
 });
 cv.addEventListener('pointerleave',()=>{if(liveDrag)return;liveHover=null;livePaint()});
 cv.addEventListener('pointerdown',e=>{
  if(e.button!==undefined&&e.button!==0)return;
  if(!liveView.initialized)return;
  const p=at(e);
  liveDrag={x:e.clientX,y:e.clientY,s:liveView.start,e:liveView.end,span:liveView.span};
  liveHover={x:p.x,y:p.y};
  try{cv.setPointerCapture(e.pointerId)}catch{}
  cv.classList.add('dragging');if(e.preventDefault)e.preventDefault();livePaint();
 });
 const stopDrag=e=>{
  if(!liveDrag)return;
  liveDrag=null;cv.classList.remove('dragging');
  try{if(e&&e.pointerId!=null)cv.releasePointerCapture(e.pointerId)}catch{}
  livePaint();
 };
 cv.addEventListener('pointerup',stopDrag);cv.addEventListener('pointercancel',stopDrag);
 cv.addEventListener('wheel',e=>{
  if(!liveView.initialized)return;
  if(e.preventDefault)e.preventDefault();
  const r=cv.getBoundingClientRect(),x=e.clientX-r.left,W=Math.max(1,cv.clientWidth-92);
  const frac=Math.min(1,Math.max(0,(x-15)/W));
  const f=Math.exp((e.deltaY||0)*0.0015);
  liveZoomBy(f,frac);
 },{passive:false});
 cv.addEventListener('dblclick',e=>{if(e.preventDefault)e.preventDefault();if(!liveBars.length)return;liveResetView();livePaint()});
 const zin=$('#liveZoomIn');if(zin)zin.addEventListener('click',()=>liveZoomBy(0.72,0.98));
 const zout=$('#liveZoomOut');if(zout)zout.addEventListener('click',()=>liveZoomBy(1.38,0.98));
 const zr=$('#liveZoomReset');if(zr)zr.addEventListener('click',()=>{if(!liveBars.length)return;liveResetView();livePaint()});
}

/* ---------- Options heatmap (SPX options exposure over live ES) ---------- */
let opt={exposure:'gamma',bucket:'0dte',scheme:'redlightgreen',brightness:60,contrast:55,range:'all',session:'',status:null,data:null,es:null,esPrev:null,esPrevDate:'',esPrevTry:'',esHistDate:'',esHistBars:[],esErr:'',err:'',hover:null,offset:0,matched:0,lastFrame:0,snap:null,metrics:null};
const optOffCache=new Map();
const optSchemes={
 redlightgreen:{p:[126,228,148],n:[255,104,104]},
 reddarkgreen:{p:[58,176,112],n:[228,72,72]},
 orangedarkgreen:{p:[72,180,122],n:[246,152,62]},
 pinkredgrayblue:{p:[104,164,240],n:[255,112,146]}
};
function optEtOffset(ms){
 const day=Math.floor(ms/86400000);
 let off=optOffCache.get(day);
 if(off===undefined){
  try{
   const s=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'shortOffset'}).format(new Date(ms));
   const m=/GMT([+-])(\d+)(?::(\d+))?/.exec(s);
   off=m?(m[1]==='-'?-1:1)*(Number(m[2])*3600+Number(m[3]||0)*60):-5*3600;
  }catch(e){off=-5*3600}
  optOffCache.set(day,off);
 }
 return off;
}
const optEt=ms=>liveEtParts(Math.floor(ms/1000),optEtOffset(ms));
const optHm=ms=>{const e=optEt(ms);return livePad2(e.h)+':'+livePad2(e.mi)};
const optDay=ms=>{const e=optEt(ms);return e.y+'-'+livePad2(e.m)+'-'+livePad2(e.d)};
const optFmt=(v,d=2)=>(v>0?'+':'')+Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});

function optErrorShell(msg){
 main.innerHTML=top('Options heatmap','SPX dealer exposure overlaid on live E-mini S&P 500 (ES).','<button id="optRetry" class="live-small">Retry</button>')+
  card('<div class="empty"><h2>Options feed unavailable</h2><p>'+esc(msg||'The options service did not answer.')+'</p><p class="sub">Open the Live tab and make sure the Rithmic Paper bridge is running, then retry.</p><div class="row" style="justify-content:center"><button type="button" data-go="live">Open Live</button><button type="button" id="optRetry2" class="primary">Retry</button></div></div>');
 for(const id of ['optRetry','optRetry2']){const b=$('#'+id);if(b)b.onclick=()=>options()}
}

function optShell(status){
 const exps=(status.exposures&&status.exposures.length?status.exposures:[{key:'gamma',label:'Gamma — dealers'},{key:'vanna',label:'Vanna — dealers'},{key:'charm',label:'Charm — dealers'},{key:'delta',label:'Delta — dealers'}]);
 const buckets=(status.buckets&&status.buckets.length?status.buckets:[{key:'all',label:'All expirations'},{key:'0dte',label:'0DTE (today)'},{key:'next_expiry',label:'Next expiration'},{key:'0_7dte',label:'0–7 DTE'},{key:'this_week',label:'This week'},{key:'week_rest',label:'Rest of week'},{key:'opex',label:'OPEX (monthly)'},{key:'eom',label:'End of month'},{key:'expiry_2',label:'2nd expiration'},{key:'expiry_3',label:'3rd expiration'},{key:'expiry_4',label:'4th expiration'}]);
 const exOpts=exps.map(e=>'<option value="'+esc(e.key)+'" '+(opt.exposure===e.key?'selected':'')+'>'+esc(e.label)+'</option>').join('');
 const bOpts=buckets.map(b=>'<option value="'+esc(b.key)+'" '+(opt.bucket===b.key?'selected':'')+'>'+esc(b.label)+'</option>').join('');
 const sessions=(status.sessions||[]).slice().reverse();
 const sessionOpts='<option value="" '+(opt.session===''?'selected':'')+'>Live · '+esc(status.session||'')+'</option>'+sessions.map(s=>'<option value="'+esc(s.session)+'" '+(opt.session===s.session?'selected':'')+'>'+esc(s.session)+'</option>').join('');
 const schemeOpts=[['redlightgreen','Red / light green'],['reddarkgreen','Red / dark green'],['orangedarkgreen','Orange / dark green'],['pinkredgrayblue','Pink-red / gray-blue']].map(([k,l])=>'<option value="'+k+'" '+(opt.scheme===k?'selected':'')+'>'+l+'</option>').join('');
 const rangeOpts=[['all','Full options session'],['rth','RTH 09:30–16:00'],['2h','Last 2 hours'],['1h','Last 1 hour']].map(([k,l])=>'<option value="'+k+'" '+(opt.range===k?'selected':'')+'>'+l+'</option>').join('');
 const controls='<div class="opt-controls">'+
  '<label>Exposure<select id="optExposure">'+exOpts+'</select></label>'+
  '<label>Expiration (DTE)<select id="optBucket">'+bOpts+'</select></label>'+
  '<label>Session<select id="optSession">'+sessionOpts+'</select></label>'+
  '<label>Color scheme<select id="optScheme">'+schemeOpts+'</select></label>'+
  '<label>Time window<select id="optRange">'+rangeOpts+'</select></label>'+
  '<label><span>Brightness <b id="optBrightnessV">'+opt.brightness+'</b></span><input type="range" id="optBrightness" min="10" max="100" step="5" value="'+opt.brightness+'"></label>'+
  '<label><span>Contrast <b id="optContrastV">'+opt.contrast+'</b></span><input type="range" id="optContrast" min="0" max="100" step="5" value="'+opt.contrast+'"></label>'+
 '</div>';
 main.innerHTML=top('Options heatmap','SPX dealer exposure from the open options feed, mapped onto live ES from Rithmic Paper.','<button id="optRefresh" class="live-small">Refresh</button>')+
  grid('<section class="card opt-chart"><div class="between charthead"><div class="hero"><div class="symbol">ES</div><div><h2>Options heatmap</h2><small id="optMeta">'+esc(status.session||'')+'</small></div></div><div class="row live-chart-tools"><span class="tag" id="optTag">SPX → ES</span></div></div>'+
   controls+'<div class="legend" id="optLegend"></div><canvas class="candles opt-canvas" id="optCanvas" aria-label="SPX options exposure heatmap over live ES price"></canvas>'+
   '<div class="between chartfoot"><span><i class="swatch opt-sw"></i><span id="optSource">Options: orderflowtrading.net · ES: Rithmic Paper · read-only</span></span><span id="optUpdated"></span></div></section>',
   '<section class="card pad" id="optSide"><div class="between"><h2>Feed</h2><span class="live-chip ok" id="optChip">Connecting</span></div><div id="optSideBody" class="opt-side"></div></section>'+
   card('<h3>How to read it</h3><p>Each cell is the net standing exposure at one SPX strike during one minute. Positive and negative values use opposite colours. Strikes are shifted by the live ES–SPX basis so the heatmap lines up with ES price.</p><p class="sub">Source: options-data.orderflowtrading.net (SPX only). Price: ES one-minute bars from Rithmic Paper. Read-only; no orders.</p>')+
   card('<h3>Expirations</h3><p>0DTE is today’s expiry. Next expiration, 0–7 DTE, this week, rest of week, OPEX, EOM and the 2nd–4th expirations follow the feed’s own buckets.</p><p class="sub">Use the session picker for the archived dates (about five months). The ES overlay uses the matching Rithmic session when available.</p>'));
 wireOptControls();wireOptChart();
}

function wireOptControls(){
 const on=(id,ev,fn)=>{const el=$('#'+id);if(el)el.addEventListener(ev,fn)};
 on('optExposure','change',e=>{opt.exposure=e.target.value;optReload()});
 on('optBucket','change',e=>{opt.bucket=e.target.value;optReload()});
 on('optSession','change',e=>{opt.session=e.target.value;opt.esPrev=null;opt.esPrevDate='';opt.esPrevTry='';opt.esHistDate='';opt.esHistBars=[];optReload()});
 on('optScheme','change',e=>{opt.scheme=e.target.value;optPaint()});
 on('optRange','change',e=>{opt.range=e.target.value;optPaint()});
 on('optBrightness','input',e=>{opt.brightness=+e.target.value;const v=$('#optBrightnessV');if(v)v.textContent=opt.brightness;optPaint()});
 on('optContrast','input',e=>{opt.contrast=+e.target.value;const v=$('#optContrastV');if(v)v.textContent=opt.contrast;optPaint()});
 on('optRefresh','click',()=>optReload());
}
function wireOptChart(){
 const cv=$('#optCanvas');if(!cv)return;
 cv.addEventListener('pointermove',e=>{opt.hover={x:e.offsetX,y:e.offsetY};optHoverLayer()});
 cv.addEventListener('pointerleave',()=>{opt.hover=null;optHoverLayer()});
}

function optNormalize(d){
 const axis=Array.isArray(d.strikes)?d.strikes:null;
 return (Array.isArray(d.frames)?d.frames:[]).map(f=>({t:Number(f.t),spot:Number(f.spot),s:Array.isArray(f.s)?f.s:axis,net:Array.isArray(f.net)?f.net:[]}))
  .filter(f=>Number.isFinite(f.t)&&Array.isArray(f.s)&&f.s.length&&Array.isArray(f.net)&&f.net.length);
}
async function options(){
 const id=++optGen;clearTimeout(optTimer);optTimer=null;
 opt.err='';opt.status=null;opt.data=null;opt.es=null;opt.esPrev=null;opt.esPrevDate='';opt.esPrevTry='';opt.esHistDate='';opt.esHistBars=[];opt.esErr='';opt.hover=null;opt.lastFrame=0;opt.snap=null;opt.metrics=null;
 paint=optPaint;
 main.innerHTML=top('Options heatmap','SPX dealer exposure overlaid on live E-mini S&P 500 (ES).','')+card('<div class="empty"><div class="spinner"></div><h2>Loading the options feed</h2><p>Checking the live session, the archive and the bridge…</p></div>');
 let status;
 try{status=await api('options_status')}catch(e){status={ok:false,available:false,error:(e&&e.message)||'Options feed unavailable.'}}
 if(id!==optGen||view!=='options')return;
 opt.status=status;
 if(!status.ok||!status.available){optErrorShell(status.error||status.message||'Options feed unavailable.');return}
 optShell(status);optPaint();optStatusUI();
 await optLoadFull(id,false);
 if(id!==optGen||view!=='options')return;
 await optFetchES(id);
 if(id!==optGen||view!=='options')return;
 optPaint();optStatusUI();optPoll(id);
}
function optReload(){
 const id=++optGen;clearTimeout(optTimer);optTimer=null;
 opt.data=null;opt.lastFrame=0;opt.err='';opt.hover=null;opt.snap=null;opt.metrics=null;
 optPaint();
 (async()=>{
  await optLoadFull(id,false);
  if(id!==optGen||view!=='options')return;
  await optFetchES(id);
  if(id!==optGen||view!=='options')return;
  optPaint();optStatusUI();optPoll(id);
 })();
}
async function optLoadFull(id,append){
 try{
  const args={exposure:opt.exposure,bucket:opt.bucket};
  if(opt.session)args.date=opt.session;
  if(append&&opt.lastFrame>0)args.since=opt.lastFrame;
  const d=await api('options_heatmap',args);
  if(id!==optGen||view!=='options')return;
  if(!d||d.ok===false){if(!append){opt.err=(d&&d.error)||'Options feed returned no data.';opt.data=null}opt.loading=false;optPaint();optStatusUI();return}
  const frames=optNormalize(d);
  if(!opt.data||!append||opt.data.session!==d.session){opt.data={...d,frames}}
  else{
   const seen=new Set(opt.data.frames.map(f=>f.t));
   const add=frames.filter(f=>!seen.has(f.t));
   if(add.length)opt.data.frames=opt.data.frames.concat(add).sort((a,b)=>a.t-b.t);
   opt.data.rev=d.rev;opt.data.completeThrough=d.completeThrough;opt.data.label=d.label;opt.data.bucketLabel=d.bucketLabel;opt.data.stream=d.stream;opt.data.session=d.session;opt.data.frameCount=opt.data.frames.length;
  }
  opt.err='';
  if(opt.data.frames.length)opt.lastFrame=opt.data.frames[opt.data.frames.length-1].t;
  if(opt.status){opt.status.session=opt.data.session;opt.status.rev=opt.data.rev;opt.status.completeThrough=opt.data.completeThrough}
 }catch(e){if(id===optGen&&(!append||!opt.data))opt.err=(e&&e.message)||'Options feed unavailable.'}
}
async function optFetchES(id){
 try{
  const r=await api('live_bars',{symbol:'ES',tf:'1m',range:'1d'});
  if(id!==optGen||view!=='options')return;
  if(!r||r.ok===false){opt.esErr=(r&&r.error)||'ES bars unavailable.';opt.es=null;return}
  let bars=(Array.isArray(r.bars)?r.bars:[]).filter(liveValidBar),sessionDate=r.session_date||'';
  const want=opt.session||(opt.status&&opt.status.session)||'';
  if(want&&sessionDate!==want){
   if(opt.esPrev&&opt.esPrevDate===want){bars=opt.esPrev;sessionDate=want}
   else if(opt.esPrevTry!==want){
    try{
     const p=await api('live_bars',{symbol:'ES',tf:'1m',range:'prev'});
     if(id!==optGen||view!=='options')return;
     opt.esPrevTry=want;
     if(p&&p.ok!==false){opt.esPrev=(Array.isArray(p.bars)?p.bars:[]).filter(liveValidBar);opt.esPrevDate=p.session_date||''}
     if(opt.esPrevDate===want){bars=opt.esPrev;sessionDate=want}
    }catch(e){opt.esPrevTry=want}
   }else if(opt.esPrevDate===want){bars=opt.esPrev;sessionDate=want}
   if(sessionDate!==want&&opt.session){
    if(opt.esHistDate!==want){
     try{
      const h=await api('live_bars',{symbol:'ES',tf:'1m',range:'1m'});
      if(id!==optGen||view!=='options')return;
      if(h&&h.ok!==false){
       opt.esHistBars=(Array.isArray(h.bars)?h.bars:[]).filter(liveValidBar).filter(b=>optDay(Number(b[6])*1000)===want);
       opt.esHistDate=want;
      }
     }catch(e){}
    }
    if(opt.esHistDate===want){bars=opt.esHistBars;sessionDate=want}
   }
  }
  opt.es={...r,bars,session_date:sessionDate};opt.esErr='';
 }catch(e){if(id===optGen)opt.esErr=(e&&e.message)||'ES bars unavailable.'}
}
function optPoll(id){
 clearTimeout(optTimer);
 optTimer=setTimeout(async()=>{
  optTimer=null;
  if(id!==optGen||view!=='options'||stopped)return;
  if(!document.hidden){
   await optFetchES(id);
   if(id===optGen&&view==='options')await optLoadFull(id,true);
   if(id===optGen&&view==='options'){optPaint();optStatusUI()}
  }
  if(id===optGen&&view==='options')optPoll(id);
 },5000);
}
function optVisibleFrames(){
 const all=opt.data&&Array.isArray(opt.data.frames)?opt.data.frames:[];
 if(!all.length)return[];
 const last=all[all.length-1].t;
 if(opt.range==='1h'||opt.range==='2h'){const w=(opt.range==='1h'?60:120)*60000;return all.filter(f=>f.t>=last-w)}
 if(opt.range==='rth')return all.filter(f=>{const e=optEt(f.t);const m=e.h*60+e.mi;return m>=570&&m<960});
 return all.slice();
}
function optNearestFrame(frames,t){
 let lo=0,hi=frames.length-1;
 while(lo<hi){const mid=(lo+hi)>>1;if(frames[mid].t<t)lo=mid+1;else hi=mid}
 if(lo>0&&Math.abs(frames[lo-1].t-t)<=Math.abs(frames[lo].t-t))lo--;
 return frames[lo];
}
function optStrikeIndex(s,x){
 let lo=0,hi=s.length-1;
 while(lo<hi){const mid=(lo+hi)>>1;if(s[mid]<x)lo=mid+1;else hi=mid}
 if(lo>0&&Math.abs(s[lo-1]-x)<=Math.abs(s[lo]-x))lo--;
 return lo;
}
function optOffset(frames){
 const bars=opt.es&&Array.isArray(opt.es.bars)?opt.es.bars:[];
 const map=new Map();
 for(const b of bars)map.set(Math.round(Number(b[6])*1000),b);
 const diffs=[];
 for(const f of frames){const b=map.get(f.t);if(b){const d=Number(b[4])-f.spot;if(Number.isFinite(d))diffs.push(d)}}
 if(diffs.length){diffs.sort((a,b)=>a-b);return{offset:diffs[Math.floor(diffs.length/2)],matched:diffs.length,bars}}
 const lastBar=bars.length?bars[bars.length-1]:null;
 const esLast=lastBar?Number(lastBar[4]):null;
 const lastSpot=frames.length?frames[frames.length-1].spot:null;
 return{offset:(esLast!=null&&lastSpot!=null)?esLast-lastSpot:0,matched:0,bars};
}
function optPaint(){
 const el=$('#optCanvas');if(!el)return;
 const {w,h,g,line}=context(el);
 const frames=optVisibleFrames();
 opt.metrics=null;opt.snap=null;
 if(!opt.data||!frames.length){
  const msg=opt.err||(!opt.data&&opt.status&&opt.status.ok?'Loading options exposure…':'No exposure frames for this selection.');
  g.fillStyle='#aaa59b';g.font='13px Consolas,monospace';g.fillText(msg,18,42);
  const legendEl=$('#optLegend');if(legendEl)legendEl.innerHTML='<span class="sub">'+esc(msg)+'</span>';
  return;
 }
 const left=10,top=18,right=w-74,bottom=h-28,W=Math.max(1,right-left),H=Math.max(1,bottom-top);
 const frameStart=frames[0].t,frameEnd=frames[frames.length-1].t+60000;
 const t0=frameStart,span=Math.max(60000,frameEnd-frameStart);
 const xOf=t=>left+((t-t0)/span)*W;
 const of=optOffset(frames);opt.offset=of.offset;opt.matched=of.matched;
 const bars=of.bars;
 const winBars=[];
 for(const b of bars){const e=Number(b[6])*1000;if(e>=frameStart-120000&&e<=frameEnd+120000)winBars.push(b)}
 let lo,hi;
 if(winBars.length){lo=Math.min(...winBars.map(b=>Number(b[3])));hi=Math.max(...winBars.map(b=>Number(b[2])))}
 else{
  let smin=Infinity,smax=-Infinity;
  for(const f of frames){if(f.spot<smin)smin=f.spot;if(f.spot>smax)smax=f.spot}
  lo=smin+of.offset;hi=smax+of.offset;
 }
 if(!Number.isFinite(lo)||!Number.isFinite(hi)){const c=(frames[frames.length-1].spot||0)+of.offset;lo=c-50;hi=c+50}
 if(hi-lo<20){const c=(hi+lo)/2;lo=c-12;hi=c+12}
 const pad=Math.max((hi-lo)*0.08,5);lo-=pad;hi+=pad;
 const floor=lo,ceil=hi;
 const yOf=p=>top+(ceil-p)*H/(ceil-floor);
 const priceAt=y=>floor+(1-(y-top)/H)*(ceil-floor);
 g.fillStyle='#0b0b0a';g.fillRect(left,top,W,H);
 // heatmap pixels
 const r=window.devicePixelRatio||1,ow=Math.max(1,Math.round(W*r)),oh=Math.max(1,Math.round(H*r));
 const off=document.createElement('canvas');off.width=ow;off.height=oh;
 const oc=off.getContext('2d');const img=oc.createImageData(ow,oh);const px=img.data;
 const colFrame=new Int32Array(ow);colFrame.fill(-1);
 let fi=-1;
 for(let j=0;j<ow;j++){
  const tt=t0+((j+0.5)/ow)*span;
  while(fi+1<frames.length&&frames[fi+1].t<=tt)fi++;
  if(fi>=0&&tt<frames[fi].t+60000)colFrame[j]=fi;
 }
 const loS=floor-of.offset,hiS=ceil-of.offset;
 let maxPos=0,maxNeg=0;
 for(const f of frames){const s=f.s,net=f.net;for(let k=0;k<s.length;k++){const st=s[k];if(st<loS||st>hiS)continue;const v=net[k];if(!Number.isFinite(v))continue;if(v>maxPos)maxPos=v;else if(-v>maxNeg)maxNeg=-v}}
 const sc=optSchemes[opt.scheme]||optSchemes.redlightgreen;
 const bright=0.35+0.65*opt.brightness/100;
 const thr=Math.max(0.01,opt.contrast/200);
 const invert=opt.exposure==='charm';
 if(maxPos>0||maxNeg>0){
  for(let i=0;i<oh;i++){
   const price=floor+(1-(i+0.5)/oh)*(ceil-floor),sx=price-of.offset;
   let o=i*ow*4;
   for(let j=0;j<ow;j++,o+=4){
    const idx=colFrame[j];if(idx<0)continue;
    const f=frames[idx],k=optStrikeIndex(f.s,sx),v=f.net[k];
    if(!v||!Number.isFinite(v))continue;
    const mag=v>0?maxPos:maxNeg;if(mag<=0)continue;
    const a=Math.abs(v)/mag;if(a<=thr)continue;
    const t=Math.min(1,(a-thr)/(1-thr));
    const alpha=Math.min(1,(0.12+0.88*t)*bright);
    const col=((invert?-v:v)>0)?sc.p:sc.n;
    px[o]=col[0];px[o+1]=col[1];px[o+2]=col[2];px[o+3]=Math.round(alpha*255);
   }
  }
  oc.putImageData(img,0,0);g.drawImage(off,left,top,W,H);
 }
 // grid + axes
 g.font='11px Consolas,monospace';g.textAlign='left';
 for(let i=0;i<=5;i++){
  const p=ceil-(ceil-floor)*i/5,Y=yOf(p);
  line(left,Y,right,Y,'#2a2824');g.fillStyle='#9d9991';g.fillText(num(p,2),right+7,Y+4);
 }
 const ticks=Math.max(4,Math.min(8,Math.floor(W/110)));
 for(let i=0;i<=ticks;i++){
  const tt=t0+(span*i)/ticks,X=xOf(tt);if(X<left-1||X>right+1)continue;
  if(i>0)line(X,top,X,bottom,'#23221e');
  const e=optEt(tt);if(X>left+18&&X<right-18){g.fillStyle='#8f8b84';g.fillText(livePad2(e.h)+':'+livePad2(e.mi),X-15,bottom+18)}
 }
 g.strokeStyle='#37342e';g.strokeRect(left,top,W,H);
 // ES candles
 if(winBars.length){
  const bw=Math.max(1,Math.min(7,W/Math.max(1,winBars.length)*0.7));
  g.save();g.globalAlpha=0.82;g.lineWidth=1;
  for(const b of winBars){
   const e=Number(b[6])*1000,X=xOf(e+30000),up=Number(b[4])>=Number(b[1]);
   const o=Number(b[1]),c=Number(b[4]),bh=Number(b[2]),bl=Number(b[3]);
   const col=up?'#e8e3d8':'#ff7b6b';g.strokeStyle=col;g.fillStyle=col;
   g.beginPath();g.moveTo(X,yOf(bh));g.lineTo(X,yOf(bl));g.stroke();
   const y1=yOf(Math.max(o,c)),y2=yOf(Math.min(o,c));g.fillRect(X-bw/2,y1,bw,Math.max(1,y2-y1));
  }
  g.restore();
 }else{
  // no matching Rithmic bars: plot the SPX spot axis shifted onto ES
  g.save();g.strokeStyle='#efbd81';g.lineWidth=1;g.setLineDash([4,4]);g.beginPath();let started=false;
  for(const f of frames){const Y=yOf(f.spot+of.offset);if(Y<top||Y>bottom)continue;const X=xOf(f.t+30000);if(!started){g.moveTo(X,Y);started=true}else g.lineTo(X,Y)}
  g.stroke();g.restore();
 }
 // last price line + tag
 const lastBar=bars.length?bars[bars.length-1]:null;
 const lastClose=lastBar?Number(lastBar[4]):null;
 const lastFrame=frames[frames.length-1];
 let lastPrice=winBars.length?Number(winBars[winBars.length-1][4]):(lastClose!=null&&lastClose>=floor&&lastClose<=ceil?lastClose:lastFrame.spot+of.offset);
 if(lastPrice>=floor&&lastPrice<=ceil){
  const Y=yOf(lastPrice);line(left,Y,right,Y,'#efbd8188',[4,4]);
  g.fillStyle='#efbd81';g.fillRect(right+2,Y-9,70,18);g.fillStyle='#0a0a0a';g.fillText(num(lastPrice,2),right+7,Y+4);
 }
 // cache static image for cheap hover redraws
 const snap=document.createElement('canvas');snap.width=el.width;snap.height=el.height;snap.getContext('2d').drawImage(el,0,0);
 opt.snap=snap;opt.metrics={left,top,right,bottom,W,H,t0,span,floor,ceil,offset:of.offset,frames,loS,hiS};
 optHoverLayer();
}
function optLegendLayer(){
 const legendEl=$('#optLegend');const m=opt.metrics;if(!legendEl)return;
 let html='';
 const hv=opt.hover;
 if(m&&hv&&hv.x>=m.left&&hv.x<=m.right&&hv.y>=m.top&&hv.y<=m.bottom){
  const tt=m.t0+((hv.x-m.left)/m.W)*m.span;
  const f=optNearestFrame(m.frames,tt);
  if(f){
   const price=m.floor+(1-(hv.y-m.top)/m.H)*(m.ceil-m.floor),sx=price-m.offset;
   const idx=optStrikeIndex(f.s,sx),v=f.net[idx]||0;
   const cls=v>0?'good':v<0?'bad':'';
   html='<span>'+esc(optHm(f.t))+' ET</span><span><i>ES</i> '+num(price,2)+'</span><span><i>Strike</i> '+num(f.s[idx],2)+'</span><span class="'+cls+'">'+esc((opt.data&&opt.data.label)||opt.exposure)+' '+optFmt(v)+'</span><span><i>Spot</i> '+num(f.spot,2)+'</span>';
  }
 }
 if(!html&&m){
  const last=m.frames[m.frames.length-1],topVals=[];
  for(let k=0;k<last.s.length;k++){const st=last.s[k];if(st<m.loS||st>m.hiS)continue;const v=last.net[k];if(Number.isFinite(v)&&v!==0)topVals.push([st,v])}
  topVals.sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
  const keys=topVals.slice(0,4).map(([st,v])=>'<span class="'+(v>=0?'good':'bad')+'">'+num(st,0)+' '+optFmt(v)+'</span>').join('');
  const pcol=optSchemes[opt.scheme]||optSchemes.redlightgreen;
  html='<span><span class="opt-sw" style="background:rgb('+pcol.n.join(',')+')"></span>Negative</span><span><span class="opt-sw" style="background:rgb('+pcol.p.join(',')+')"></span>Positive</span>'+(keys?'<span><i>Top strikes · '+esc(optHm(last.t))+' ET</i> '+keys+'</span>':'');
 }
 if(!html)html='<span class="sub">'+(opt.err?esc(opt.err):'No exposure frames for this selection.')+'</span>';
 legendEl.innerHTML=html;
}
function optHoverLayer(){
 const cv=$('#optCanvas');if(!cv||!opt.snap||!opt.metrics)return;
 const g=cv.getContext('2d');const m=opt.metrics;const hv=opt.hover;
 g.save();g.setTransform(1,0,0,1,0,0);g.drawImage(opt.snap,0,0);g.restore();
 if(hv&&hv.x>=m.left&&hv.x<=m.right&&hv.y>=m.top&&hv.y<=m.bottom){
  g.strokeStyle='#d5cfc388';g.setLineDash([3,3]);
  g.beginPath();g.moveTo(hv.x,m.top);g.lineTo(hv.x,m.bottom);g.stroke();
  g.beginPath();g.moveTo(m.left,hv.y);g.lineTo(m.right,hv.y);g.stroke();g.setLineDash([]);
 }
 optLegendLayer();
}
function optStatusHTML(){
 const d=opt.data,st=opt.status||{},rows=[];
 if(opt.err)rows.push('<div class="callout warn">'+esc(opt.err)+'</div>');
 if(opt.esErr)rows.push('<div class="callout warn">'+esc(opt.esErr)+'</div>');
 if(d){
  rows.push(kv('Options session',esc(d.session)+' · rev '+esc(d.rev)));
  rows.push(kv('Complete through',d.completeThrough?esc(optDay(d.completeThrough)+' '+optHm(d.completeThrough)+' ET'):'—'));
  rows.push(kv('Exposure',esc(d.label||opt.exposure)));
  rows.push(kv('Expiration',esc(d.bucketLabel||opt.bucket)));
  rows.push(kv('Stream','<code>'+esc(d.stream||'')+'</code>'));
  rows.push(kv('Frames',num(d.frames.length,0)+(d.frames.length?' · last '+esc(optHm(d.frames[d.frames.length-1].t))+' ET':'')));
  rows.push(kv('SPX → ES',opt.matched?((opt.offset>=0?'+':'')+num(opt.offset,2)+' pts · '+num(opt.matched,0)+' matched'):('fallback '+num(opt.offset,2)+' pts')));
  const bars=opt.es&&Array.isArray(opt.es.bars)?opt.es.bars:[];
  const lb=bars.length?bars[bars.length-1]:null;
  rows.push(kv('ES bars',esc((opt.es&&opt.es.session_date)||'—')+' · '+num(bars.length,0)+(lb?' · last '+num(lb[4],2):'')));
 }
 rows.push(kv('Archive',esc((st.firstSession||'?')+' → '+(st.lastSession||'?')+' · '+num(st.sessionCount||0,0)+' sessions')));
 rows.push('<p class="sub">The heatmap is read-only. The session picker opens archived dates; the ES overlay matches the Rithmic session when its history covers that date.</p>');
 return rows.join('');
}
function optStatusUI(){
 if(view!=='options')return;
 const d=opt.data;
 const meta=$('#optMeta');
 if(meta&&d)meta.textContent=(d.label||opt.exposure)+' · '+(d.bucketLabel||opt.bucket)+' · '+d.session+' rev '+d.rev;
 const side=$('#optSideBody');if(side)side.innerHTML=optStatusHTML();
 const chip=$('#optChip');
 if(chip){
  const ok=!!(d&&!opt.err);
  chip.textContent=opt.err?'Feed error':d?'Streaming':'Connecting';
  chip.className='live-chip '+(!ok?'warn':opt.status&&opt.status.ok?'ok':'warn');
 }
 const upd=$('#optUpdated');
 if(upd){const f=d&&d.frames&&d.frames.length?d.frames[d.frames.length-1]:null;upd.textContent=f?('Last frame '+optHm(f.t)+' ET'):(opt.err?'Retrying…':'Loading…')}
}
