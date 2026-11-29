/* Paper-only EV Calibration Desk. No broker connectivity or live order routing. */
(() => {
"use strict";
const KEY="alharithi.evdesk.v1", $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const sd=a=>a.length>1?Math.sqrt(avg(a.map(x=>(x-avg(a))**2))):null;
const qtile=(a,q)=>a.length?[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*q)]:null;
const n=(x,d=2)=>Number.isFinite(Number(x))?Number(x).toFixed(d):"—";
const defaults={lab:"Alharithi EV Lab",markets:"SPX,NDX,NVDA,SPY,QQQ",timezone:"Asia/Riyadh",bankroll:"",risk:1,daily:3,drawdown:15,leverage:1,maxTrades:3,fees:2,slippage:5,strategy:"trend",experience:"beginner",morning:"08:00",evening:"20:00"};
let state={config:{...defaults},runs:[],trades:[],killed:[],equity:0,peak:0,halted:false};
try{const x=JSON.parse(localStorage.getItem(KEY)||"null");if(x)state={...state,...x,config:{...defaults,...x.config}};}catch{}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(state));}catch{}};
const sma=(a,p,i)=>i+1<p?null:avg(a.slice(i-p+1,i+1));
const rsi=(a,i,p=14)=>{if(i<p)return null;let g=0,l=0;for(let j=i-p+1;j<=i;j++){let d=a[j]-a[j-1];if(d>0)g+=d;else l-=d;}return l===0?100:100-100/(1+g/l);};
function drawdown(rs){let e=1,peak=1,m=0;rs.forEach(r=>{e*=1+r;peak=Math.max(peak,e);m=Math.max(m,(peak-e)/peak);});return m;}
function signal(rows,i,strategy,symbol){let c=rows.map(x=>x.c),f=sma(c,20,i),s=sma(c,50,i),pf=sma(c,20,i-1),ps=sma(c,50,i-1),rv=rsi(c,i);if(strategy==="vix")return symbol==="SPX"&&Number.isFinite(rows[i].vix)?(rows[i].vix>=30?1:rows[i].vix<15?-1:0):0;if(strategy==="rsi")return rv!==null&&rv<30?1:rv!==null&&rv>55?-1:0;return f!==null&&s!==null&&pf!==null&&ps!==null&&pf<=ps&&f>s?1:f!==null&&s!==null&&f<s?-1:0;}
function test(rows,strategy,symbol,fee,slip,start){let pos=null,ts=[],eq=1;for(let i=Math.max(51,start||51);i<rows.length-1;i++){let sig=signal(rows,i,strategy,symbol),next=rows[i+1];if(pos&&(sig===-1||next.l<=pos.stop)){let exit=next.l<=pos.stop?Math.min(pos.stop,next.o):next.o,ret=(exit-pos.entry)/pos.entry-2*(fee+slip)/10000;eq*=1+ret;ts.push({ret,R:ret/.02});pos=null;}if(!pos&&sig===1)pos={entry:next.o,stop:next.o*.98};}if(pos){let ret=(rows.at(-1).c-pos.entry)/pos.entry-2*(fee+slip)/10000;eq*=1+ret;ts.push({ret,R:ret/.02});}let rs=ts.map(t=>t.ret),wins=rs.filter(x=>x>0).length;return{trades:ts,returns:rs,count:rs.length,win:rs.length?wins/rs.length:null,avgR:avg(ts.map(t=>t.R)),ret:eq-1,dd:drawdown(rs),sharpe:sd(rs)?avg(rs)/sd(rs)*Math.sqrt(rs.length):null};}
async function history(sym){let r=await fetch("/.netlify/functions/market?action=history&symbol="+sym+"&range=5y&interval=1d"),j=await r.json();if(!r.ok||j.ok===false||!j.data?.rows?.length)throw Error(j.error||"Historical data unavailable: "+sym);return j.data;}
function render(){let c=state.config,root=$("pdRoot");if(!root)return;root.innerHTML=
'<div class="notice"><b>PAPER ONLY:</b> لا اتصال بوسيط ولا أوامر حقيقية. التطبيق لا يعمل في الخلفية عند إغلاقه، والبيانات قد تكون متأخرة أو غير مؤكدة.</div>'+
'<div class="grid"><div class="card"><div class="label">Paper equity</div><div class="value">$'+n(state.equity)+'</div></div><div class="card"><div class="label">Research runs</div><div class="value">'+state.runs.length+'</div></div><div class="card"><div class="label">Paper tickets</div><div class="value">'+state.trades.length+'</div></div><div class="card"><div class="label">Kill switch</div><div class="value">'+(state.halted?"HALTED":"ARMED")+'</div></div></div>'+
'<div class="section"><h2>1 · Mandate & setup questions</h2><div class="fields">'+field("pdLab","Lab name",c.lab)+field("pdMarkets","Markets",c.markets)+field("pdTz","Time zone",c.timezone)+field("pdBank","Paper bankroll ($)",c.bankroll,"number")+field("pdRisk","Risk per trade % (max 1)",c.risk,"number")+field("pdDaily","Daily loss limit % (max 3)",c.daily,"number")+field("pdDD","Kill drawdown % (max 15)",c.drawdown,"number")+field("pdLev","Max leverage (max 2x)",c.leverage,"number")+field("pdTrades","Max trades/day",c.maxTrades,"number")+field("pdFees","Fees bps/side",c.fees,"number")+field("pdSlip","Slippage bps/side",c.slippage,"number")+field("pdMorning","Morning scan local",c.morning,"time")+field("pdEvening","Evening scan local",c.evening,"time")+
'<div class="field"><label>Strategy</label><select id="pdStrategy"><option value="vix">VIX threshold: SPX paper</option><option value="trend">SMA 20/50 cross</option><option value="rsi">RSI mean reversion</option></select></div><div class="field"><label>Experience</label><select id="pdExperience"><option>beginner</option><option>intermediate</option><option>advanced</option></select></div></div><button id="pdSave">Save mandate</button></div>'+
'<div class="section"><h2>2 · Scan, quantify & seven gates</h2><p class="small">الاستراتيجية الافتراضية تعليمية. تُستخدم الشموع اليومية المغلقة، مع تنفيذ افتراضي على افتتاح الشمعة التالية لتجنب النظر للمستقبل. لا توجد أرقام مخمّنة.</p><button id="pdScan">Run scan + backtest + skeptic</button><div id="pdStatus" class="status">لم يبدأ الفحص.</div><div id="pdResult" class="result"></div></div>'+
'<div class="section"><h2>3 · Paper order & safety</h2><p class="small">حدود ثابتة: مخاطرة الصفقة ≤1%، خسارة يومية ≤3%، إيقاف عند تراجع الحساب 15%، رافعة ≤2x. لا Martingale ولا averaging down. كل تذكرة تحتاج وقفاً.</p>'+field("pdEntry","Paper entry", "", "number")+field("pdStop","Paper stop", "", "number")+field("pdTarget","Paper target (optional)","","number")+'<button id="pdTicket">Record paper ticket</button><button id="pdHalt" style="background:#8b313a">Activate kill switch</button><div id="pdTicketMsg" class="result"></div><div id="pdTradeLedger" class="result"></div></div>'+
'<div class="section"><h2>4 · Calibration, memory & reports</h2><div id="pdCal">'+calibration()+'</div><button id="pdReport" class="secondary">Weekly calibration report</button><button id="pdExport" class="secondary">Export trades.csv</button><button id="pdKilled" class="secondary">Killed ideas / graveyard</button><div id="pdReportOut" class="result"></div></div>'+
'<div class="section"><h2>5 · Operating rhythm & event playbook</h2><div class="row"><span>Morning</span><b>Brief + approved paper setups</b></div><div class="row"><span>Hourly</span><b>Manual heartbeat / reconcile</b></div><div class="row"><span>Afternoon</span><b>Compare fills with backtest</b></div><div class="row"><span>Evening / night</span><b>Research, backtest, skeptic review</b></div><div class="row"><span>Before dawn</span><b>Rank survivors and write brief</b></div><p class="small">لا يوجد تقويم CPI/FOMC مربوط حالياً؛ أدخل المواعيد من BLS/Federal Reserve بعد التحقق. لا تداول افتراضي حول الحدث ضمن ±30 دقيقة، وانتظر 15 دقيقة بعده مع تأكيد مصدرين. لا تعمل المراقبة عند إغلاق التطبيق.</p></div>'+
'<div class="section"><h2>6 · Folder structure</h2><pre class="small">playbook.md · calendar.md · scan.md · ideas.md · killed.md · shortlist.md · strategies/ · backtests/ · trades.csv · learning.md · data/ · bot/</pre><p class="small">تُحفظ الحالة محلياً في هذا المتصفح. لا توجد مزامنة سحابية أو ملفات خلفية في هذه المرحلة.</p></div>';
$("pdStrategy").value=c.strategy;$("pdExperience").value=c.experience;
$("pdSave").onclick=()=>{let v=id=>$(id).value,nn=id=>Number(v(id));let x={lab:v("pdLab"),markets:v("pdMarkets"),timezone:v("pdTz"),bankroll:nn("pdBank"),risk:nn("pdRisk"),daily:nn("pdDaily"),drawdown:nn("pdDD"),leverage:nn("pdLev"),maxTrades:nn("pdTrades"),fees:nn("pdFees"),slippage:nn("pdSlip"),morning:v("pdMorning"),evening:v("pdEvening"),strategy:v("pdStrategy"),experience:v("pdExperience")};if(!(x.bankroll>=100&&x.risk>0&&x.risk<=1&&x.daily>0&&x.daily<=3&&x.drawdown>0&&x.drawdown<=15&&x.leverage>=1&&x.leverage<=2&&x.maxTrades>=1)){alert("تجاوزت حدود الحماية. لم يتم الحفظ.");return;}state.config=x;if(state.equity===0)state.equity=x.bankroll;state.peak=Math.max(state.peak,state.equity);save();render();};
$("pdScan").onclick=scan;$("pdTicket").onclick=ticket;$("pdHalt").onclick=()=>{state.halted=true;save();render();};
$("pdReport").onclick=()=>{$("pdReportOut").innerHTML=weekly();};$("pdKilled").onclick=()=>{$("pdReportOut").innerHTML=state.killed.length?state.killed.map(x=>'<div class="row"><span>'+esc(x.idea)+'</span><b>'+esc(x.reason)+'</b></div>').join(""):"No killed ideas yet.";};
$("pdExport").onclick=exportCsv;refreshLedger();
}
function field(id,label,value,type){return '<div class="field"><label>'+label+'</label><input id="'+id+'" type="'+(type||"text")+'" value="'+esc(value)+'"></div>';}
function calibration(){let a=state.trades.filter(t=>t.status==="CLOSED"&&Number.isFinite(t.pnl)),wr=a.length?a.filter(t=>t.pnl>0).length/a.length:null,b=a.length?avg(a.map(t=>(.5-(t.pnl>0?1:0))**2)):null;return '<div class="row"><span>Closed trades</span><b>'+a.length+'</b></div><div class="row"><span>Observed win rate</span><b>'+(wr===null?"—":n(wr*100)+'%')+'</b></div><div class="row"><span>Brier score</span><b>'+n(b,3)+'</b></div><p class="small">لا يصدر حكم قبل 30 صفقة مغلقة. Brier أقل أفضل.</p>';}
async function scan(){
let status=$("pdStatus"),out=$("pdResult");
if(state.halted){status.textContent="Kill switch active; scan blocked.";return;}
status.textContent="Fetching history for selected assets…";out.textContent="";
try{
let c=state.config,assets=[...new Set(c.markets.split(",").map(x=>x.trim().toUpperCase()).filter(x=>["SPX","NDX","SPY","QQQ","NVDA"].includes(x)))];
if(c.strategy==="vix")assets=assets.includes("SPX")?["SPX"]:[];
if(!assets.length)throw Error(c.strategy==="vix"?"VIX threshold strategy requires SPX; choose SPX in Markets.":"Choose at least one supported asset: SPX, NDX, SPY, QQQ, NVDA.");
let vixMap=null;
if(c.strategy==="vix"){let vh=await history("VIX");vixMap=new Map(vh.rows.map(x=>[new Date(x.t).toISOString().slice(0,10),x.c]));}
let results=[];
for(const sym of assets){
try{
let h=await history(sym),rows=h.rows;
if(rows.length<260)throw Error("Insufficient daily candles");
if(vixMap)rows.forEach(x=>x.vix=vixMap.get(new Date(x.t).toISOString().slice(0,10))??null);
let split=Math.max(51,rows.findIndex(x=>x.t>=Date.now()-365*86400000));
let all=test(rows,c.strategy,sym,c.fees,c.slippage,51),oos=test(rows,c.strategy,sym,c.fees,c.slippage,split),cost=test(rows,c.strategy,sym,c.fees*2,c.slippage*2,split),mc=[];
for(let z=0;z<500;z++){let ar=[...all.returns];for(let i=ar.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[ar[i],ar[j]]=[ar[j],ar[i]];}mc.push(sd(ar)?avg(ar)/sd(ar)*Math.sqrt(ar.length):0);}
let base=rows.at(-1).c/rows[split].c-1,windows=[];
for(let k=0;k<3;k++){let st=Math.floor(split+(rows.length-split)*k/3),en=Math.floor(split+(rows.length-split)*(k+1)/3);if(en-st>30)windows.push(test(rows.slice(0,en),c.strategy,sym,c.fees,c.slippage,st).ret);}
let gates=[true,cost.ret>0,windows.length===3&&windows.every(x=>x>0),all.count>0&&all.avgR>0,qtile(mc,.05)>0,oos.ret>base,all.count>=100],score=gates.filter(Boolean).length*10/7,pass=gates.every(Boolean)&&all.avgR!==null&&all.avgR>=.15&&score>=8;
results.push({sym,source:h.source||"unknown",count:all.count,win:all.win,ev:all.avgR,all,oos,cost,base,mc05:qtile(mc,.05),gates,score,pass});
}catch(e){results.push({sym,error:e.message,pass:false});}
}
results.forEach(x=>{let run={...x,at:new Date().toISOString(),strategy:c.strategy};state.runs.unshift(run);if(!x.pass)state.killed.unshift({idea:c.strategy+" / "+x.sym,reason:x.error||"Gate failure / insufficient EV or sample"});});
state.runs=state.runs.slice(0,100);save();
out.innerHTML=results.map(x=>x.error?'<div class="card"><h3>'+esc(x.sym)+' · unavailable</h3><p>'+esc(x.error)+'</p></div>':'<div class="card"><h3>'+esc(x.sym)+' · '+(x.pass?"Eligible for PAPER review":"NO TRADE — gates failed")+'</h3><div class="row"><span>Score</span><b>'+n(x.score)+'/10</b></div><div class="row"><span>EV</span><b>'+n(x.ev,3)+' R</b></div><div class="row"><span>Trades / win rate</span><b>'+x.count+' / '+(x.win===null?"—":n(x.win*100)+'%')+'</b></div><div class="row"><span>OOS return / buy & hold</span><b>'+n(x.oos.ret*100)+'% / '+n(x.base*100)+'%</b></div><div class="row"><span>Monte Carlo 5th percentile Sharpe</span><b>'+n(x.mc05,3)+'</b></div><ol>'+["Reason","Costs ×2","Out-of-sample walk-forward","Robustness","Monte Carlo luck","Baseline","Sample ≥100"].map((g,i)=>'<li>'+g+': <b>'+(x.gates[i]?"PASS":"FAIL")+'</b></li>').join("")+'</ol><p class="small">Source: '+esc(x.source)+' · delayed/unknown feed unless verified. Fees/slippage are assumptions.</p></div>').join("");
status.textContent="Scan complete: "+results.filter(x=>x.pass).length+" of "+results.length+" assets eligible for manual paper review. No orders sent.";
}catch(e){status.textContent="Safe failure: "+e.message;out.textContent="No invented data; no ticket created.";}
}
function localDay(iso){return new Date(iso).toLocaleDateString("en-CA",{timeZone:state.config.timezone||"Asia/Riyadh"});}
function riskCheck(){
const today=localDay(new Date().toISOString()),closedToday=state.trades.filter(t=>t.status==="CLOSED"&&t.closedAt&&localDay(t.closedAt)===today),dailyPnl=closedToday.reduce((v,t)=>v+(t.pnl||0),0),limit=Number(state.config.bankroll||0)*Number(state.config.daily||3)/100;
if(state.peak>0&&(state.peak-state.equity)/state.peak>=Number(state.config.drawdown||15)/100){state.halted=true;return "Drawdown kill switch activated.";}
if(limit>0&&dailyPnl<=-limit){state.halted=true;return "Daily realized-loss limit reached.";}
return "";
}
function refreshLedger(){
const root=$("pdTradeLedger");if(!root)return;
const open=state.trades.filter(t=>t.status==="OPEN"),closed=state.trades.filter(t=>t.status==="CLOSED");
root.innerHTML='<h3>Paper trade ledger</h3><p class="small">Open tickets: '+open.length+' · Closed tickets: '+closed.length+' · Realized P&L: 
function weekly(){let a=state.trades.filter(t=>t.status==="CLOSED"&&Number.isFinite(t.pnl));return '<h3>Weekly paper review</h3><div class="row"><span>Research runs</span><b>'+state.runs.length+'</b></div><div class="row"><span>Closed trades</span><b>'+a.length+'</b></div><div class="row"><span>Net paper P&L</span><b>$'+n(a.reduce((s,t)=>s+t.pnl,0))+'</b></div><p class="small">Report costs before results. One lucky trade does not count. No performance verdict under 30 closed trades.</p>'+calibration();}
function exportCsv(){let rows=[["trade_id","symbol","entry","stop","target","size","status","pnl","opened_at","mode"],...state.trades.map(t=>[t.id,t.symbol,t.entry,t.stop,t.target||"",t.size,t.status,t.pnl??"",t.openedAt,t.mode])],csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n"),a=document.createElement("a"),u=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.href=u;a.download="trades.csv";a.click();URL.revokeObjectURL(u);}
function add(){let nav=$("nav"),main=document.querySelector("main");if(!main)return;if(nav&&!nav.querySelector('[data-tab="paperdesk"]')){let b=document.createElement("button");b.dataset.tab="paperdesk";b.textContent="EV Lab · Paper";nav.appendChild(b);}if(!$("paperdesk")){let s=document.createElement("section");s.id="paperdesk";s.className="tab hidden";s.innerHTML='<div class="section"><h2>Grok Bot + EV Calibration Desk</h2><div id="pdRoot"></div></div>';main.insertBefore(s,main.querySelector("footer"));}render();}
document.addEventListener("DOMContentLoaded",add);if(document.readyState!=="loading")add();
})();+n(closed.reduce((v,t)=>v+(t.pnl||0),0))+'</p>'+
(open.length?open.map(t=>'<div class="card"><b>'+esc(t.symbol)+' · '+esc(t.id)+'</b><div class="row"><span>Entry / stop</span><b>'+n(t.entry)+' / '+n(t.stop)+'</b></div><div class="row"><span>Size / planned risk</span><b>'+t.size+' / 
function weekly(){let a=state.trades.filter(t=>Number.isFinite(t.pnl));return '<h3>Weekly paper review</h3><div class="row"><span>Research runs</span><b>'+state.runs.length+'</b></div><div class="row"><span>Closed trades</span><b>'+a.length+'</b></div><div class="row"><span>Net paper P&L</span><b>$'+n(a.reduce((s,t)=>s+t.pnl,0))+'</b></div><p class="small">Report costs before results. One lucky trade does not count. No performance verdict under 30 closed trades.</p>'+calibration();}
function exportCsv(){let rows=[["trade_id","symbol","entry","stop","target","size","status","pnl","opened_at","mode"],...state.trades.map(t=>[t.id,t.symbol,t.entry,t.stop,t.target||"",t.size,t.status,t.pnl??"",t.openedAt,t.mode])],csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n"),a=document.createElement("a"),u=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.href=u;a.download="trades.csv";a.click();URL.revokeObjectURL(u);}
function add(){let nav=$("nav"),main=document.querySelector("main");if(!main)return;if(nav&&!nav.querySelector('[data-tab="paperdesk"]')){let b=document.createElement("button");b.dataset.tab="paperdesk";b.textContent="EV Lab · Paper";nav.appendChild(b);}if(!$("paperdesk")){let s=document.createElement("section");s.id="paperdesk";s.className="tab hidden";s.innerHTML='<div class="section"><h2>Grok Bot + EV Calibration Desk</h2><div id="pdRoot"></div></div>';main.insertBefore(s,main.querySelector("footer"));}render();}
document.addEventListener("DOMContentLoaded",add);if(document.readyState!=="loading")add();
})();+n(t.riskCash)+'</b></div><div class="fields"><div class="field"><label>Manual exit price</label><input id="exit-'+esc(t.id)+'" type="number" step="0.01" placeholder="Enter observed price"></div></div><button data-close="'+esc(t.id)+'">Close paper trade</button></div>').join(""):'<p class="small">No open paper trades.</p>')+
(closed.length?'<h3>Recent closed trades</h3>'+closed.slice(0,10).map(t=>'<div class="row"><span>'+esc(t.symbol)+' · '+new Date(t.closedAt).toLocaleDateString()+'</span><b style="color:'+(t.pnl>=0?'#48d5a2':'#ff7d86')+'">
function weekly(){let a=state.trades.filter(t=>Number.isFinite(t.pnl));return '<h3>Weekly paper review</h3><div class="row"><span>Research runs</span><b>'+state.runs.length+'</b></div><div class="row"><span>Closed trades</span><b>'+a.length+'</b></div><div class="row"><span>Net paper P&L</span><b>$'+n(a.reduce((s,t)=>s+t.pnl,0))+'</b></div><p class="small">Report costs before results. One lucky trade does not count. No performance verdict under 30 closed trades.</p>'+calibration();}
function exportCsv(){let rows=[["trade_id","symbol","entry","stop","target","size","status","pnl","opened_at","mode"],...state.trades.map(t=>[t.id,t.symbol,t.entry,t.stop,t.target||"",t.size,t.status,t.pnl??"",t.openedAt,t.mode])],csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n"),a=document.createElement("a"),u=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.href=u;a.download="trades.csv";a.click();URL.revokeObjectURL(u);}
function add(){let nav=$("nav"),main=document.querySelector("main");if(!main)return;if(nav&&!nav.querySelector('[data-tab="paperdesk"]')){let b=document.createElement("button");b.dataset.tab="paperdesk";b.textContent="EV Lab · Paper";nav.appendChild(b);}if(!$("paperdesk")){let s=document.createElement("section");s.id="paperdesk";s.className="tab hidden";s.innerHTML='<div class="section"><h2>Grok Bot + EV Calibration Desk</h2><div id="pdRoot"></div></div>';main.insertBefore(s,main.querySelector("footer"));}render();}
document.addEventListener("DOMContentLoaded",add);if(document.readyState!=="loading")add();
})();+n(t.pnl)+'</b></div>').join(""):'');
root.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>closeTrade(b.dataset.close));
}
function closeTrade(id){
const t=state.trades.find(x=>x.id===id&&x.status==="OPEN"),input=$("exit-"+id),exit=Number(input?.value);
if(!t||!(exit>0)){alert("أدخل سعر خروج صالحاً من بيانات السوق التي تحققت منها.");return;}
const costs=(Number(state.config.fees||0)+Number(state.config.slippage||0))/10000*(t.entry+exit)*t.size;
t.exit=exit;t.pnl=(exit-t.entry)*t.size-costs;t.costs=costs;t.status="CLOSED";t.closedAt=new Date().toISOString();
state.equity+=t.pnl;state.peak=Math.max(state.peak,state.equity);
const halt=riskCheck();save();refreshLedger();$("pdCal").innerHTML=calibration();
$("pdTicketMsg").textContent="Closed paper trade "+id+". Realized P&L after estimated costs: $"+n(t.pnl)+". "+(halt||"No real order was sent.");
}
function ticket(){
if(!(state.config.bankroll>0)){$("pdTicketMsg").textContent="احفظ رأس المال الافتراضي أولاً. لا يوجد حساب ورقي مضبوط.";return;}
let last=state.runs.find(x=>x.pass),entry=Number($("pdEntry").value),stop=Number($("pdStop").value),target=Number($("pdTarget").value);
if(state.halted||!last?.pass){$("pdTicketMsg").textContent="No eligible research run or kill switch active. No ticket.";return;}
if(!(entry>0&&stop>0&&stop<entry)){ $("pdTicketMsg").textContent="Entry and mandatory stop below entry are required.";return;}
if(Number.isFinite(target)&&target>0&&target<=entry){$("pdTicketMsg").textContent="For a long paper ticket, target must be above entry.";return;}
const today=localDay(new Date().toISOString()),openedToday=state.trades.filter(t=>localDay(t.openedAt)===today).length;
if(openedToday>=Number(state.config.maxTrades||3)){$("pdTicketMsg").textContent="Daily paper-trade limit reached.";return;}
const bankroll=Number(state.config.bankroll),riskBase=Math.min(bankroll,Math.max(0,state.equity)),cash=riskBase*Number(state.config.risk)/100,unitRisk=entry-stop;
const riskSize=Math.floor(cash/unitRisk),leverageSize=Math.floor((riskBase*Number(state.config.leverage||1))/entry),size=Math.min(riskSize,leverageSize);
if(size<1){$("pdTicketMsg").textContent="Calculated size is zero under risk and leverage caps. No ticket.";return;}
const trade={id:"P"+Date.now(),symbol:last.sym,entry,stop,target:Number.isFinite(target)&&target>entry?target:null,size,riskCash:size*unitRisk,openedAt:new Date().toISOString(),status:"OPEN",mode:"PAPER",estimatedCosts:(Number(state.config.fees||0)+Number(state.config.slippage||0))*2*entry*size/10000};
state.trades.unshift(trade);save();$("pdTicketMsg").textContent="Paper ticket recorded locally. Size "+size+"; planned stop risk $"+n(trade.riskCash)+". No broker order was sent.";renderLedger();
}
function weekly(){let a=state.trades.filter(t=>Number.isFinite(t.pnl));return '<h3>Weekly paper review</h3><div class="row"><span>Research runs</span><b>'+state.runs.length+'</b></div><div class="row"><span>Closed trades</span><b>'+a.length+'</b></div><div class="row"><span>Net paper P&L</span><b>$'+n(a.reduce((s,t)=>s+t.pnl,0))+'</b></div><p class="small">Report costs before results. One lucky trade does not count. No performance verdict under 30 closed trades.</p>'+calibration();}
function exportCsv(){let rows=[["trade_id","symbol","entry","stop","target","size","status","pnl","opened_at","mode"],...state.trades.map(t=>[t.id,t.symbol,t.entry,t.stop,t.target||"",t.size,t.status,t.pnl??"",t.openedAt,t.mode])],csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n"),a=document.createElement("a"),u=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.href=u;a.download="trades.csv";a.click();URL.revokeObjectURL(u);}
function add(){let nav=$("nav"),main=document.querySelector("main");if(!main)return;if(nav&&!nav.querySelector('[data-tab="paperdesk"]')){let b=document.createElement("button");b.dataset.tab="paperdesk";b.textContent="EV Lab · Paper";nav.appendChild(b);}if(!$("paperdesk")){let s=document.createElement("section");s.id="paperdesk";s.className="tab hidden";s.innerHTML='<div class="section"><h2>Grok Bot + EV Calibration Desk</h2><div id="pdRoot"></div></div>';main.insertBefore(s,main.querySelector("footer"));}render();}
document.addEventListener("DOMContentLoaded",add);if(document.readyState!=="loading")add();
})();