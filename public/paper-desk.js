/* EV Calibration Paper Desk — paper-only, no broker or order-routing integration. */
(() => {
"use strict";
const KEY="alharithi.evdesk.v2";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const sd=a=>a.length>1?Math.sqrt(avg(a.map(x=>(x-avg(a))**2))):null;
const quantile=(a,q)=>a.length?[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*q)]:null;
const fmt=(x,d=2)=>Number.isFinite(Number(x))?Number(x).toFixed(d):"—";
const defaults={lab:"Alharithi EV Lab",markets:"SPX,NDX,NVDA,SPY,QQQ",timezone:"Asia/Riyadh",bankroll:"",risk:1,daily:3,drawdown:15,leverage:1,maxTrades:3,fees:2,slippage:5,strategy:"trend",hypothesis:"",whoLoses:"",experience:"beginner",morning:"08:00",evening:"20:00"};
let state={config:{...defaults},runs:[],trades:[],killed:[],events:[],equity:0,peak:0,halted:false};
try{const saved=JSON.parse(localStorage.getItem(KEY)||"null");if(saved)state={...state,...saved,config:{...defaults,...saved.config}};}catch{}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(state));}catch{}};
const sma=(a,p,i)=>i+1<p?null:avg(a.slice(i-p+1,i+1));
const rsi=(a,i,p=14)=>{if(i<p)return null;let g=0,l=0;for(let j=i-p+1;j<=i;j++){const d=a[j]-a[j-1];if(d>0)g+=d;else l-=d;}return l===0?100:100-100/(1+g/l);};
function signal(rows,i,strategy,symbol){
 const closes=rows.map(x=>x.c),fast=sma(closes,20,i),slow=sma(closes,50,i),prevFast=sma(closes,20,i-1),prevSlow=sma(closes,50,i-1),momentum=rsi(closes,i);
 if(strategy==="vix")return symbol==="SPX"&&Number.isFinite(rows[i].vix)?(rows[i].vix>=30?1:rows[i].vix<15?-1:0):0;
 if(strategy==="rsi")return momentum!==null&&momentum<30?1:momentum!==null&&momentum>55?-1:0;
 return fast!==null&&slow!==null&&prevFast!==null&&prevSlow!==null&&prevFast<=prevSlow&&fast>slow?1:fast!==null&&slow!==null&&fast<slow?-1:0;
}
function classifyRegime(rows){
 const closes=rows.map(x=>x.c),i=closes.length-1,ma50=sma(closes,50,i),ma200=sma(closes,200,i),prior50=sma(closes,50,i-20);
 const returns=[];for(let k=Math.max(1,i-20);k<=i;k++)returns.push(Math.log(closes[k]/closes[k-1]));
 const volatility=sd(returns)*Math.sqrt(252);
 const label=volatility>=.30?"High volatility":(ma50!==null&&ma200!==null&&ma50>ma200&&prior50!==null&&ma50>prior50?"Trend":"Range");
 return {label,annualizedVolatility:volatility};
}
function maxDrawdown(returns){let equity=1,peak=1,max=0;for(const r of returns){equity*=1+r;peak=Math.max(peak,equity);max=Math.max(max,(peak-equity)/peak);}return max;}
function backtest(rows,strategy,symbol,fees,slippage,start=51){
 const trades=[];let position=null,equity=1;
 for(let i=Math.max(51,start);i<rows.length-1;i++){
  const direction=signal(rows,i,strategy,symbol),next=rows[i+1];
  if(position){
   const stopped=next.l<=position.stop;
   if(stopped||direction===-1){
    const exit=stopped?Math.min(position.stop,next.o):next.o;
    const costs=2*(fees+slippage)/10000;
    const ret=(exit-position.entry)/position.entry-costs;
    equity*=1+ret;trades.push({entry:position.entry,exit,ret,R:ret/position.riskFraction,reason:stopped?"stop":"signal"});position=null;
   }
  }
  if(!position&&direction===1){
   const entry=next.o;
   if(Number.isFinite(entry)&&entry>0)position={entry,stop:entry*.98,riskFraction:.02};
  }
 }
 if(position){
  const last=rows.at(-1),ret=(last.c-position.entry)/position.entry-2*(fees+slippage)/10000;
  equity*=1+ret;trades.push({entry:position.entry,exit:last.c,ret,R:ret/.02,reason:"end of sample"});
 }
 const returns=trades.map(t=>t.ret),wins=returns.filter(x=>x>0).length;
 const positive=returns.filter(x=>x>0).reduce((a,b)=>a+b,0),negative=Math.abs(returns.filter(x=>x<0).reduce((a,b)=>a+b,0));
 const winningR=trades.filter(t=>t.R>0).map(t=>t.R),losingR=trades.filter(t=>t.R<0).map(t=>Math.abs(t.R));
 return {trades,count:trades.length,returns,winRate:returns.length?wins/returns.length:null,avgWinR:avg(winningR),avgLossR:avg(losingR),avgR:avg(trades.map(t=>t.R)),totalReturn:equity-1,maxDrawdown:maxDrawdown(returns),profitFactor:negative?positive/negative:null,sharpe:sd(returns)?avg(returns)/sd(returns)*Math.sqrt(returns.length):null};
}
function bootstrapSharpe(returns,rounds=500){
 if(returns.length<2)return [];
 const out=[];
 for(let n=0;n<rounds;n++){const sample=Array.from({length:returns.length},()=>returns[Math.floor(Math.random()*returns.length)]),vol=sd(sample);out.push(vol?avg(sample)/vol*Math.sqrt(sample.length):0);}
 return out;
}
async function getHistory(symbol){
 const response=await fetch("/.netlify/functions/market?action=history&symbol="+encodeURIComponent(symbol)+"&range=5y&interval=1d");
 const payload=await response.json();
 if(!response.ok||payload.ok===false||!payload.data?.rows?.length)throw new Error(payload.error||"Historical data unavailable for "+symbol);
 return payload.data;
}
function localDay(iso){return new Date(iso).toLocaleDateString("en-CA",{timeZone:state.config.timezone||"Asia/Riyadh"});}
function calibration(){
 const closed=state.trades.filter(t=>t.status==="CLOSED"&&Number.isFinite(t.pnl));
 const winRate=closed.length?closed.filter(t=>t.pnl>0).length/closed.length:null;
 const brier=closed.length?avg(closed.map(t=>((Number.isFinite(t.predictedWin)?t.predictedWin:.5)-(t.pnl>0?1:0))**2)):null;
 const buckets=[{label:"<40%",min:0,max:.4},{label:"40–50%",min:.4,max:.5},{label:"50–60%",min:.5,max:.6},{label:"60–70%",min:.6,max:.7},{label:"70%+",min:.7,max:1.01}];
 const bucketRows=buckets.map(bucket=>{const rows=closed.filter(t=>{const p=Number.isFinite(t.predictedWin)?t.predictedWin:.5;return p>=bucket.min&&p<bucket.max;});const observed=rows.length?rows.filter(t=>t.pnl>0).length/rows.length:null;return '<div class="row"><span>'+bucket.label+' · n='+rows.length+'</span><b>'+(observed===null?"—":fmt(observed*100)+'% observed')+'</b></div>';}).join("");
 return '<div class="row"><span>Closed paper trades</span><b>'+closed.length+'</b></div><div class="row"><span>Observed win rate</span><b>'+(winRate===null?"—":fmt(winRate*100)+'%')+'</b></div><div class="row"><span>Brier score (lower is better)</span><b>'+fmt(brier,3)+'</b></div><h3>Prediction calibration buckets</h3>'+bucketRows+'<p class="small">تُسجل احتمالية كل تذكرة من نتائج الاختبار خارج العينة. لا يصدر حكم أداء قبل 30 صفقة مغلقة، وتظل العينة الصغيرة غير حاسمة.</p>';
}
function renderLedger(){
 const root=$("pdTradeLedger");if(!root)return;
 const open=state.trades.filter(t=>t.status==="OPEN"),closed=state.trades.filter(t=>t.status==="CLOSED");
 const realized=closed.reduce((sum,t)=>sum+(t.pnl||0),0);
 root.innerHTML='<h3>Paper trade ledger</h3><p class="small">Open: '+open.length+' · Closed: '+closed.length+' · Realized P&L: $'+fmt(realized)+'</p>'+
 (open.length?open.map(t=>'<div class="card"><b>'+esc(t.symbol)+' · '+esc(t.id)+'</b><div class="row"><span>Entry / stop</span><b>'+fmt(t.entry)+' / '+fmt(t.stop)+'</b></div><div class="row"><span>Size / planned risk</span><b>'+t.size+' / $'+fmt(t.riskCash)+'</b></div><div class="field"><label>Manual exit price</label><input id="exit-'+esc(t.id)+'" type="number" step="0.01" placeholder="Verified market price"></div><button data-close="'+esc(t.id)+'">Close paper trade</button></div>').join(""):'<p class="small">No open paper trades.</p>')+
 (closed.length?'<h3>Recent closed trades</h3>'+closed.slice(0,10).map(t=>'<div class="row"><span>'+esc(t.symbol)+' · '+new Date(t.closedAt).toLocaleDateString()+'</span><b style="color:'+(t.pnl>=0?'#48d5a2':'#ff7d86')+'">$'+fmt(t.pnl)+'</b></div>').join(""):'');
 root.querySelectorAll("[data-close]").forEach(button=>button.onclick=()=>closeTrade(button.dataset.close));
}
function updateRiskStops(){
 const today=localDay(new Date().toISOString());
 const todays=state.trades.filter(t=>t.status==="CLOSED"&&t.closedAt&&localDay(t.closedAt)===today);
 const dailyPnl=todays.reduce((sum,t)=>sum+(t.pnl||0),0);
 const dailyLimit=Number(state.config.bankroll||0)*Number(state.config.daily||3)/100;
 if(state.peak>0&&(state.peak-state.equity)/state.peak>=Number(state.config.drawdown||15)/100){state.halted=true;return "Drawdown kill switch activated.";}
 if(dailyLimit>0&&dailyPnl<=-dailyLimit){state.halted=true;return "Daily realized-loss limit reached.";}
 return "";
}
function closeTrade(id){
 const trade=state.trades.find(t=>t.id===id&&t.status==="OPEN"),exit=Number($("exit-"+id)?.value);
 if(!trade||!(exit>0)){alert("أدخل سعر خروج صالحاً من بيانات السوق التي تحققت منها.");return;}
 const costs=(Number(state.config.fees||0)+Number(state.config.slippage||0))/10000*(trade.entry+exit)*trade.size;
 trade.exit=exit;trade.costs=costs;trade.pnl=(exit-trade.entry)*trade.size-costs;trade.status="CLOSED";trade.closedAt=new Date().toISOString();
 state.equity+=trade.pnl;state.peak=Math.max(state.peak,state.equity);
 const warning=updateRiskStops();save();renderLedger();$("pdCal").innerHTML=calibration();
 $("pdTicketMsg").textContent="Paper trade closed. Realized P&L after estimated costs: $"+fmt(trade.pnl)+". "+(warning||"No real order was sent.");
}
function renderEvents(){
 const root=$("pdEventList");if(!root)return;
 root.innerHTML=state.events.length?state.events.map((event,index)=>'<div class="row"><span>'+esc(event.name)+' · '+new Date(event.at).toLocaleString()+'</span><button data-remove-event="'+index+'" class="secondary">Remove</button></div><p class="small">Source: '+esc(event.source)+'</p>').join(""):'<p class="small">No manual events entered.</p>';
 root.querySelectorAll("[data-remove-event]").forEach(button=>button.onclick=()=>{state.events.splice(Number(button.dataset.removeEvent),1);save();renderEvents();});
}
function addEvent(){
 const name=$("pdEventName").value.trim(),at=$("pdEventTime").value,source=$("pdEventSource").value.trim();
 if(name.length<3||!at||!source.toLowerCase().startsWith("https://")){alert("أدخل اسم الحدث ووقته ورابط مصدر رسمي يبدأ بـ https://");return;}
 const timestamp=new Date(at).getTime();if(!Number.isFinite(timestamp)){alert("وقت الحدث غير صالح.");return;}
 state.events.push({name,at:new Date(timestamp).toISOString(),source,addedAt:new Date().toISOString()});
 state.events.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));save();renderEvents();
 $("pdEventName").value="";$("pdEventTime").value="";$("pdEventSource").value="";
}
function dailyReport(){
 const today=localDay(new Date().toISOString());
 const runs=state.runs.filter(run=>run.at&&localDay(run.at)===today);
 const closed=state.trades.filter(t=>t.status==="CLOSED"&&t.closedAt&&localDay(t.closedAt)===today&&Number.isFinite(t.pnl));
 const opened=state.trades.filter(t=>t.openedAt&&localDay(t.openedAt)===today);
 const pnl=closed.reduce((sum,t)=>sum+t.pnl,0);
 const eligible=runs.filter(run=>run.pass);
 const failures=runs.filter(run=>!run.pass);
 const latest=eligible.slice(0,5).map(run=>'<div class="row"><span>'+esc(run.symbol)+' · '+esc(run.regime?.label||"")+'</span><b>EV '+fmt(run.ev,3)+' R</b></div>').join("");
 return '<h3>Daily paper review · '+esc(today)+'</h3><div class="row"><span>Research runs today</span><b>'+runs.length+'</b></div><div class="row"><span>Eligible paper-study candidates</span><b>'+eligible.length+'</b></div><div class="row"><span>Rejected / unavailable</span><b>'+failures.length+'</b></div><div class="row"><span>Tickets opened today</span><b>'+opened.length+'</b></div><div class="row"><span>Trades closed today</span><b>'+closed.length+'</b></div><div class="row"><span>Realized paper P&L today</span><b>
 const closed=state.trades.filter(t=>t.status==="CLOSED"&&Number.isFinite(t.pnl));
 const total=closed.reduce((sum,t)=>sum+t.pnl,0);
 const best=closed.length?Math.max(...closed.map(t=>t.pnl)):null,worst=closed.length?Math.min(...closed.map(t=>t.pnl)):null;
 return '<h3>Weekly paper review</h3><div class="row"><span>Research runs</span><b>'+state.runs.length+'</b></div><div class="row"><span>Closed trades</span><b>'+closed.length+'</b></div><div class="row"><span>Net paper P&L</span><b>$'+fmt(total)+'</b></div><div class="row"><span>Best / worst trade</span><b>$'+fmt(best)+' / $'+fmt(worst)+'</b></div><p class="small">التكاليف محسوبة وفق افتراضات الرسوم والانزلاق المدخلة. لا يوجد حكم أداء قبل 30 صفقة مغلقة.</p>'+calibration();
}
function render(){
 const root=$("pdRoot");if(!root)return;const c=state.config;
 root.innerHTML=
 '<div class="notice"><b>PAPER ONLY:</b> لا اتصال بوسيط ولا إرسال أوامر حقيقية. البيانات التاريخية قد تكون متأخرة أو غير متاحة. التذاكر والإغلاقات يدوية ومحلية في هذا المتصفح.</div>'+
 '<div class="grid"><div class="card"><div class="label">Paper equity</div><div class="value">$'+fmt(state.equity)+'</div><div class="hint">Peak: $'+fmt(state.peak)+'</div></div><div class="card"><div class="label">Research runs</div><div class="value">'+state.runs.length+'</div></div><div class="card"><div class="label">Paper tickets</div><div class="value">'+state.trades.length+'</div></div><div class="card"><div class="label">Kill switch</div><div class="value" style="color:'+(state.halted?'#ff7d86':'#48d5a2')+'">'+(state.halted?"HALTED":"ARMED")+'</div></div></div>'+
 '<div class="section"><h2>1 · Mandate & setup</h2><div class="fields">'+field("pdLab","Lab name",c.lab)+field("pdMarkets","Markets",c.markets)+field("pdHypothesis","Strategy hypothesis (why this setup?)",c.hypothesis)+field("pdWhoLoses","Who loses / when does this fail?",c.whoLoses)+field("pdTz","Time zone",c.timezone)+field("pdBank","Paper bankroll ($)",c.bankroll,"number")+field("pdRisk","Risk per trade % (max 1)",c.risk,"number")+field("pdDaily","Daily realized loss limit % (max 3)",c.daily,"number")+field("pdDD","Drawdown kill % (max 15)",c.drawdown,"number")+field("pdLev","Max leverage (max 2x)",c.leverage,"number")+field("pdTrades","Max tickets/day",c.maxTrades,"number")+field("pdFees","Fees bps per side",c.fees,"number")+field("pdSlip","Slippage bps per side",c.slippage,"number")+field("pdMorning","Morning scan (local)",c.morning,"time")+field("pdEvening","Evening scan (local)",c.evening,"time")+'<div class="field"><label>Strategy</label><select id="pdStrategy"><option value="trend">SMA 20/50 cross</option><option value="rsi">RSI mean reversion</option><option value="vix">VIX threshold on SPX</option></select></div><div class="field"><label>Experience</label><select id="pdExperience"><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select></div></div><button id="pdSave">Save mandate</button><p class="small">الافتراضي يفحص SPX وNDX وNVDA وSPY وQQQ. استراتيجية VIX تعمل على SPX فقط. أدخل رأس المال الافتراضي بنفسك.</p></div>'+
 '<div class="section"><h2>2 · Scan, backtest & seven gates</h2><p class="small">يستخدم شموعاً يومية مغلقة ويفترض الدخول عند افتتاح الشمعة التالية. الفحص التاريخي لا يضمن نتائج مستقبلية.</p><button id="pdScan">Run scan + 7 gates</button><div id="pdStatus" class="status">لم يبدأ الفحص.</div><div id="pdResult" class="result">لا توجد نتائج بعد.</div></div>'+
 '<div class="section"><h2>3 · Paper tickets & risk controls</h2><p class="small">حدود افتراضية: مخاطرة ≤1% للصفقة، خسارة يومية محققة ≤3%، إيقاف عند تراجع الحساب 15%، رافعة ≤2x. وقف الخسارة إلزامي. حدود الخسارة اليومية تُحسب من الصفقات المغلقة فقط، ولا توجد مراقبة تلقائية للأسعار.</p>'+field("pdEntry","Paper entry price","","number")+field("pdStop","Paper stop price","","number")+field("pdTarget","Paper target price (optional)","","number")+'<button id="pdTicket">Record paper ticket</button><button id="pdHalt" style="background:#8b313a">Activate kill switch</button><button id="pdReset" class="secondary">Reset paper account</button><div id="pdTicketMsg" class="result"></div><div id="pdTradeLedger" class="result"></div></div>'+
 '<div class="section"><h2>4 · Calibration, learning & reports</h2><div id="pdCal">'+calibration()+'</div><button id="pdDailyReport" class="secondary">Daily paper report</button><button id="pdReport" class="secondary">Weekly calibration report</button><button id="pdExport" class="secondary">Export trades.csv</button><button id="pdKilled" class="secondary">Killed ideas / graveyard</button><div id="pdReportOut" class="result"></div></div>'+
 '<div class="section"><h2>5 · Operating rhythm & event guard</h2><div class="fields"><div class="field"><label>Economic event name</label><input id="pdEventName"></div><div class="field"><label>Event time (device local)</label><input id="pdEventTime" type="datetime-local"></div><div class="field"><label>Official source URL</label><input id="pdEventSource" type="url"></div></div><button id="pdAddEvent">Add event with source</button><div id="pdEventList" class="result"></div><div class="row"><span>Morning scan · local time</span><b>'+esc(c.morning)+'</b></div><div class="row"><span>Hourly</span><b>Manual health check</b></div><div class="row"><span>Afternoon</span><b>Compare paper log vs historical test</b></div><div class="row"><span>Evening / night scan · local time</span><b>'+esc(c.evening)+'</b></div><div class="row"><span>Before dawn</span><b>Review survivors + daily brief</b></div><p class="small">تقويم CPI/FOMC غير موصول حالياً. لا يتم اختلاق مواعيد أو منع تداول تلقائي حول الأحداث. أدخل المواعيد من المصادر الرسمية بعد التحقق.</p></div>'+
 '<div class="section"><h2>6 · Research files</h2><pre class="small">playbook.md · calendar.md · scan.md · ideas.md · killed.md · shortlist.md · strategies/ · backtests/ · trades.csv · learning.md · data/ · bot/</pre><p class="small">السجلات محفوظة محلياً في هذا المتصفح فقط؛ لا توجد مزامنة سحابية.</p></div>';
 $("pdStrategy").value=c.strategy;$("pdExperience").value=c.experience;
 $("pdSave").onclick=()=>{
  const value=id=>$(id).value,number=id=>Number(value(id));
  const next={lab:value("pdLab"),markets:value("pdMarkets"),hypothesis:value("pdHypothesis").trim(),whoLoses:value("pdWhoLoses").trim(),timezone:value("pdTz"),bankroll:number("pdBank"),risk:number("pdRisk"),daily:number("pdDaily"),drawdown:number("pdDD"),leverage:number("pdLev"),maxTrades:number("pdTrades"),fees:number("pdFees"),slippage:number("pdSlip"),morning:value("pdMorning"),evening:value("pdEvening"),strategy:value("pdStrategy"),experience:value("pdExperience")};
  if(!(next.hypothesis.length>=20&&next.whoLoses.length>=8)){alert("اكتب فرضية واضحة لا تقل عن 20 حرفاً، وحدد من يخسر أو متى تفشل الاستراتيجية.");return;}
  if(!(next.bankroll>=100&&next.risk>0&&next.risk<=1&&next.daily>0&&next.daily<=3&&next.drawdown>0&&next.drawdown<=15&&next.leverage>=1&&next.leverage<=2&&next.maxTrades>=1&&next.maxTrades<=10&&next.fees>=0&&next.slippage>=0)){alert("تجاوزت أحد حدود الحماية؛ لم يتم الحفظ.");return;}
  state.config=next;if(state.equity===0){state.equity=next.bankroll;state.peak=next.bankroll;}save();render();
 };
 $("pdScan").onclick=scan;
 $("pdTicket").onclick=ticket;
 $("pdHalt").onclick=()=>{state.halted=true;save();render();};
 $("pdReset").onclick=()=>{if(!confirm("سيتم مسح سجل المحاكاة المحلي. هل تريد المتابعة؟"))return;state={config:{...defaults},runs:[],trades:[],killed:[],events:[],equity:0,peak:0,halted:false};save();render();};
 $("pdDailyReport").onclick=()=>{$("pdReportOut").innerHTML=dailyReport();};
 $("pdReport").onclick=()=>{$("pdReportOut").innerHTML=weeklyReport();};
 $("pdKilled").onclick=()=>{$("pdReportOut").innerHTML=state.killed.length?state.killed.map(x=>'<div class="row"><span>'+esc(x.idea)+'</span><b>'+esc(x.reason)+'</b></div>').join(""):"No killed ideas yet.";};
 $("pdExport").onclick=exportCsv;
 $("pdAddEvent").onclick=addEvent;
 renderLedger();renderEvents();
}
function field(id,label,value,type){return '<div class="field"><label>'+label+'</label><input id="'+id+'" type="'+(type||"text")+'" value="'+esc(value)+'"></div>';}
async function scan(){
 const status=$("pdStatus"),output=$("pdResult");
 if(state.halted){status.textContent="Kill switch active; scan blocked.";return;}
 status.textContent="Fetching historical data…";output.textContent="";
 try{
  const config=state.config;
  let assets=[...new Set(config.markets.split(",").map(x=>x.trim().toUpperCase()).filter(x=>["SPX","NDX","NVDA","SPY","QQQ"].includes(x)))];
  if(config.strategy==="vix")assets=assets.includes("SPX")?["SPX"]:[];
  if(!assets.length)throw new Error("Select at least one supported asset. VIX strategy requires SPX.");
  let vixMap=null;
  if(config.strategy==="vix"){const vix=await getHistory("VIX");vixMap=new Map(vix.rows.map(x=>[new Date(x.t).toISOString().slice(0,10),x.c]));}
  const results=[];
  for(const symbol of assets){
   try{
    const history=await getHistory(symbol),rows=history.rows;
    if(rows.length<260)throw new Error("Insufficient daily candles; no verdict.");
    if(vixMap)rows.forEach(row=>row.vix=vixMap.get(new Date(row.t).toISOString().slice(0,10))??null);
    const recentIndex=rows.findIndex(row=>row.t>=Date.now()-365*86400000);
    const split=recentIndex>51?recentIndex:Math.floor(rows.length*.7);
    if(split>=rows.length-30)throw new Error("Insufficient out-of-sample history.");
    const regime=classifyRegime(rows);
    const full=backtest(rows,config.strategy,symbol,config.fees,config.slippage,51);
    const oos=backtest(rows,config.strategy,symbol,config.fees,config.slippage,split);
    const doubleCosts=backtest(rows,config.strategy,symbol,config.fees*2,config.slippage*2,split);
    const monteCarlo=bootstrapSharpe(oos.returns);
    const baseline=rows.at(-1).c/rows[split].c-1;
    const windows=[];
    for(let k=0;k<3;k++){
     const start=Math.floor(split+(rows.length-split)*k/3),end=Math.floor(split+(rows.length-split)*(k+1)/3);
     if(end-start>30)windows.push(backtest(rows.slice(0,end),config.strategy,symbol,config.fees,config.slippage,start).totalReturn);
    }
    const gates=[config.hypothesis.length>=20&&config.whoLoses.length>=8,doubleCosts.totalReturn>0,windows.length===3&&windows.every(x=>x>0),oos.count>0&&oos.avgR>0,quantile(monteCarlo,.05)>0,oos.totalReturn>baseline,oos.count>=100];
    const score=gates.filter(Boolean).length*10/7,ev=oos.avgR;
    const pass=gates.every(Boolean)&&ev!==null&&ev>=.15&&score>=8;
    results.push({symbol,regime,source:history.source||"unknown",feed:history.feed||"delayed_or_unknown",fetchedAt:history.fetchedAt||null,count:full.count,winRate:full.winRate,ev,full,oos,doubleCosts,baseline,mc05:quantile(monteCarlo,.05),gates,score,pass});
   }catch(error){results.push({symbol,error:error.message,pass:false});}
  }
  const scanAt=new Date().toISOString();
  results.forEach(result=>{state.runs.unshift({...result,at:scanAt,strategy:config.strategy});if(!result.pass)state.killed.unshift({idea:config.strategy+" / "+result.symbol,reason:result.error||"Gate failure / insufficient EV or sample"});});
  state.runs=state.runs.slice(0,100);state.killed=state.killed.slice(0,100);save();
  output.innerHTML=results.map(result=>{
   if(result.error)return '<div class="card"><h3>'+esc(result.symbol)+' · unavailable</h3><p>'+esc(result.error)+'</p></div>';
   return '<div class="card"><h3>'+esc(result.symbol)+' · '+(result.pass?"Eligible for PAPER review":"NO TRADE — gates failed")+'</h3><div class="row"><span>Market regime</span><b>'+esc(result.regime.label)+' · RV '+fmt(result.regime.annualizedVolatility*100)+'%</b></div><div class="row"><span>Score</span><b>'+fmt(result.score)+'/10</b></div><div class="row"><span>EV (mean net R)</span><b>'+fmt(result.ev,3)+' R</b></div><div class="row"><span>Win rate</span><b>'+(result.winRate===null?"—":fmt(result.winRate*100)+'%')+'</b></div><div class="row"><span>Avg win / loss</span><b>'+fmt(result.oos.avgWinR,2)+' R / '+fmt(result.oos.avgLossR,2)+' R</b></div><div class="row"><span>Trades / win rate</span><b>'+result.count+' / '+(result.winRate===null?"—":fmt(result.winRate*100)+'%')+'</b></div><div class="row"><span>OOS / Buy & hold</span><b>'+fmt(result.oos.totalReturn*100)+'% / '+fmt(result.baseline*100)+'%</b></div><div class="row"><span>Monte Carlo 5th percentile Sharpe</span><b>'+fmt(result.mc05,3)+'</b></div><ol>'+["Hypothesis & failure case","Costs ×2","Walk-forward","Robustness","Monte Carlo","Baseline","Sample ≥100"].map((label,i)=>'<li>'+label+': <b>'+(result.gates[i]?"PASS":"FAIL")+'</b></li>').join("")+'</ol><p class="small">Hypothesis: '+esc(config.hypothesis)+' · Failure case: '+esc(config.whoLoses)+'</p><p class="small">Source: '+esc(result.source)+' · feed: '+esc(result.feed)+' · fetched: '+esc(result.fetchedAt||"unknown")+'. Costs are assumptions, not a live broker fee quote.</p></div>';
  }).join("");
  status.textContent="Scan complete: "+results.filter(x=>x.pass).length+" of "+results.length+" candidates eligible for manual paper review. No orders sent.";
 }catch(error){status.textContent="Safe failure: "+error.message;output.textContent="No estimated prices or invented results; no ticket created.";}
}
function ticket(){
 if(!(Number(state.config.bankroll)>0)){$("pdTicketMsg").textContent="Save a paper bankroll first. No paper account is configured.";return;}
 const latestRunAt=state.runs[0]?.at,last=state.runs.find(run=>run.at===latestRunAt&&run.pass),entry=Number($("pdEntry").value),stop=Number($("pdStop").value),target=Number($("pdTarget").value);
 if(state.halted||!last){$("pdTicketMsg").textContent="No eligible research run or kill switch active. No ticket created.";return;}
 if(!(entry>0&&stop>0&&stop<entry)){$("pdTicketMsg").textContent="Entry and mandatory stop below entry are required.";return;}
 if(target>0&&target<=entry){$("pdTicketMsg").textContent="For a long paper ticket, target must be above entry.";return;}
 const nearbyEvent=state.events.find(event=>(Date.now()>=Date.parse(event.at)-30*60*1000&&Date.now()<=Date.parse(event.at)+45*60*1000));
 if(nearbyEvent){$("pdTicketMsg").textContent="Entry blocked by event guard (30 min before / 45 min after): "+nearbyEvent.name+". Verify two independent sources and wait after the release.";return;}
 const today=localDay(new Date().toISOString()),openedToday=state.trades.filter(t=>t.openedAt&&localDay(t.openedAt)===today).length;
 if(openedToday>=Number(state.config.maxTrades)){$("pdTicketMsg").textContent="Daily paper-ticket limit reached.";return;}
 const riskBase=Math.min(Number(state.config.bankroll),Math.max(0,state.equity)),riskCash=riskBase*Number(state.config.risk)/100,unitRisk=entry-stop;
 const probability=Number(last.oos?.winRate),avgWin=Number(last.oos?.avgWinR),avgLoss=Number(last.oos?.avgLossR),payoff=avgLoss>0?avgWin/avgLoss:0;
 const rawKelly=probability>0&&payoff>0?probability-(1-probability)/payoff:0;
 const kellyFraction=Math.max(0,Math.min(.25,rawKelly*.25));
 const riskSize=Math.floor(riskCash/unitRisk),leverageSize=Math.floor(riskBase*Number(state.config.leverage)/entry),kellySize=Math.floor(riskBase*kellyFraction/entry),size=Math.min(riskSize,leverageSize,kellySize);
 if(size<1){$("pdTicketMsg").textContent="No ticket: fractional Kelly, risk or leverage cap gives zero size. Do not override the guard.";return;}
 const trade={id:"P"+Date.now(),symbol:last.symbol,entry,stop,target:target>entry?target:null,size,riskCash:size*unitRisk,kellyFraction,predictedWin:probability,openedAt:new Date().toISOString(),status:"OPEN",mode:"PAPER"};
 state.trades.unshift(trade);save();$("pdTicketMsg").textContent="Paper ticket recorded locally. Size "+size+"; planned stop risk $"+fmt(trade.riskCash)+". No broker order was sent.";renderLedger();
}
function exportCsv(){
 const rows=[["trade_id","symbol","entry","stop","target","exit","size","status","pnl","costs","opened_at","closed_at","mode"],...state.trades.map(t=>[t.id,t.symbol,t.entry,t.stop,t.target??"",t.exit??"",t.size,t.status,t.pnl??"",t.costs??"",t.openedAt,t.closedAt??"",t.mode])];
 const csv=rows.map(row=>row.map(value=>'"'+String(value??"").replace(/"/g,'""')+'"').join(",")).join("\n");
 const link=document.createElement("a"),url=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));link.href=url;link.download="trades.csv";link.click();URL.revokeObjectURL(url);
}
function addTab(){
 const nav=$("nav"),main=document.querySelector("main");if(!main)return;
 if(nav&&!nav.querySelector('[data-tab="paperdesk"]')){const button=document.createElement("button");button.dataset.tab="paperdesk";button.textContent="EV Lab · Paper";nav.appendChild(button);}
 if(!$("paperdesk")){const section=document.createElement("section");section.id="paperdesk";section.className="tab hidden";section.innerHTML='<div class="section"><h2>Grok Bot + EV Calibration Desk</h2><div id="pdRoot"></div></div>';main.insertBefore(section,main.querySelector("footer"));}
 render();
}
document.addEventListener("DOMContentLoaded",addTab);
if(document.readyState!=="loading")addTab();
})();+fmt(pnl)+'</b></div><h3>Latest eligible research</h3>'+(latest||'<p class="small">No eligible candidates recorded today.</p>')+'<p class="small">هذا تقرير محاكاة محلي؛ لا يتضمن صفقات حقيقية أو توصيات. لا تعتبر نتيجة يوم واحد دليلاً على جودة الاستراتيجية.</p>';
}
function weeklyReport(){
 const closed=state.trades.filter(t=>t.status==="CLOSED"&&Number.isFinite(t.pnl));
 const total=closed.reduce((sum,t)=>sum+t.pnl,0);
 const best=closed.length?Math.max(...closed.map(t=>t.pnl)):null,worst=closed.length?Math.min(...closed.map(t=>t.pnl)):null;
 return '<h3>Weekly paper review</h3><div class="row"><span>Research runs</span><b>'+state.runs.length+'</b></div><div class="row"><span>Closed trades</span><b>'+closed.length+'</b></div><div class="row"><span>Net paper P&L</span><b>$'+fmt(total)+'</b></div><div class="row"><span>Best / worst trade</span><b>$'+fmt(best)+' / $'+fmt(worst)+'</b></div><p class="small">التكاليف محسوبة وفق افتراضات الرسوم والانزلاق المدخلة. لا يوجد حكم أداء قبل 30 صفقة مغلقة.</p>'+calibration();
}
function render(){
 const root=$("pdRoot");if(!root)return;const c=state.config;
 root.innerHTML=
 '<div class="notice"><b>PAPER ONLY:</b> لا اتصال بوسيط ولا إرسال أوامر حقيقية. البيانات التاريخية قد تكون متأخرة أو غير متاحة. التذاكر والإغلاقات يدوية ومحلية في هذا المتصفح.</div>'+
 '<div class="grid"><div class="card"><div class="label">Paper equity</div><div class="value">$'+fmt(state.equity)+'</div><div class="hint">Peak: $'+fmt(state.peak)+'</div></div><div class="card"><div class="label">Research runs</div><div class="value">'+state.runs.length+'</div></div><div class="card"><div class="label">Paper tickets</div><div class="value">'+state.trades.length+'</div></div><div class="card"><div class="label">Kill switch</div><div class="value" style="color:'+(state.halted?'#ff7d86':'#48d5a2')+'">'+(state.halted?"HALTED":"ARMED")+'</div></div></div>'+
 '<div class="section"><h2>1 · Mandate & setup</h2><div class="fields">'+field("pdLab","Lab name",c.lab)+field("pdMarkets","Markets",c.markets)+field("pdHypothesis","Strategy hypothesis (why this setup?)",c.hypothesis)+field("pdWhoLoses","Who loses / when does this fail?",c.whoLoses)+field("pdTz","Time zone",c.timezone)+field("pdBank","Paper bankroll ($)",c.bankroll,"number")+field("pdRisk","Risk per trade % (max 1)",c.risk,"number")+field("pdDaily","Daily realized loss limit % (max 3)",c.daily,"number")+field("pdDD","Drawdown kill % (max 15)",c.drawdown,"number")+field("pdLev","Max leverage (max 2x)",c.leverage,"number")+field("pdTrades","Max tickets/day",c.maxTrades,"number")+field("pdFees","Fees bps per side",c.fees,"number")+field("pdSlip","Slippage bps per side",c.slippage,"number")+field("pdMorning","Morning scan (local)",c.morning,"time")+field("pdEvening","Evening scan (local)",c.evening,"time")+'<div class="field"><label>Strategy</label><select id="pdStrategy"><option value="trend">SMA 20/50 cross</option><option value="rsi">RSI mean reversion</option><option value="vix">VIX threshold on SPX</option></select></div><div class="field"><label>Experience</label><select id="pdExperience"><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select></div></div><button id="pdSave">Save mandate</button><p class="small">الافتراضي يفحص SPX وNDX وNVDA وSPY وQQQ. استراتيجية VIX تعمل على SPX فقط. أدخل رأس المال الافتراضي بنفسك.</p></div>'+
 '<div class="section"><h2>2 · Scan, backtest & seven gates</h2><p class="small">يستخدم شموعاً يومية مغلقة ويفترض الدخول عند افتتاح الشمعة التالية. الفحص التاريخي لا يضمن نتائج مستقبلية.</p><button id="pdScan">Run scan + 7 gates</button><div id="pdStatus" class="status">لم يبدأ الفحص.</div><div id="pdResult" class="result">لا توجد نتائج بعد.</div></div>'+
 '<div class="section"><h2>3 · Paper tickets & risk controls</h2><p class="small">حدود افتراضية: مخاطرة ≤1% للصفقة، خسارة يومية محققة ≤3%، إيقاف عند تراجع الحساب 15%، رافعة ≤2x. وقف الخسارة إلزامي. حدود الخسارة اليومية تُحسب من الصفقات المغلقة فقط، ولا توجد مراقبة تلقائية للأسعار.</p>'+field("pdEntry","Paper entry price","","number")+field("pdStop","Paper stop price","","number")+field("pdTarget","Paper target price (optional)","","number")+'<button id="pdTicket">Record paper ticket</button><button id="pdHalt" style="background:#8b313a">Activate kill switch</button><button id="pdReset" class="secondary">Reset paper account</button><div id="pdTicketMsg" class="result"></div><div id="pdTradeLedger" class="result"></div></div>'+
 '<div class="section"><h2>4 · Calibration, learning & reports</h2><div id="pdCal">'+calibration()+'</div><button id="pdReport" class="secondary">Weekly calibration report</button><button id="pdExport" class="secondary">Export trades.csv</button><button id="pdKilled" class="secondary">Killed ideas / graveyard</button><div id="pdReportOut" class="result"></div></div>'+
 '<div class="section"><h2>5 · Operating rhythm & event guard</h2><div class="fields"><div class="field"><label>Economic event name</label><input id="pdEventName"></div><div class="field"><label>Event time (device local)</label><input id="pdEventTime" type="datetime-local"></div><div class="field"><label>Official source URL</label><input id="pdEventSource" type="url"></div></div><button id="pdAddEvent">Add event with source</button><div id="pdEventList" class="result"></div><div class="row"><span>Morning</span><b>Brief + paper setups</b></div><div class="row"><span>Hourly</span><b>Manual health check</b></div><div class="row"><span>Afternoon</span><b>Compare fills vs backtest</b></div><div class="row"><span>Evening / night</span><b>Research → backtest → skeptic review</b></div><div class="row"><span>Before dawn</span><b>Rank survivors + brief</b></div><p class="small">تقويم CPI/FOMC غير موصول حالياً. لا يتم اختلاق مواعيد أو منع تداول تلقائي حول الأحداث. أدخل المواعيد من المصادر الرسمية بعد التحقق.</p></div>'+
 '<div class="section"><h2>6 · Research files</h2><pre class="small">playbook.md · calendar.md · scan.md · ideas.md · killed.md · shortlist.md · strategies/ · backtests/ · trades.csv · learning.md · data/ · bot/</pre><p class="small">السجلات محفوظة محلياً في هذا المتصفح فقط؛ لا توجد مزامنة سحابية.</p></div>';
 $("pdStrategy").value=c.strategy;$("pdExperience").value=c.experience;
 $("pdSave").onclick=()=>{
  const value=id=>$(id).value,number=id=>Number(value(id));
  const next={lab:value("pdLab"),markets:value("pdMarkets"),hypothesis:value("pdHypothesis").trim(),whoLoses:value("pdWhoLoses").trim(),timezone:value("pdTz"),bankroll:number("pdBank"),risk:number("pdRisk"),daily:number("pdDaily"),drawdown:number("pdDD"),leverage:number("pdLev"),maxTrades:number("pdTrades"),fees:number("pdFees"),slippage:number("pdSlip"),morning:value("pdMorning"),evening:value("pdEvening"),strategy:value("pdStrategy"),experience:value("pdExperience")};
  if(!(next.hypothesis.length>=20&&next.whoLoses.length>=8)){alert("اكتب فرضية واضحة لا تقل عن 20 حرفاً، وحدد من يخسر أو متى تفشل الاستراتيجية.");return;}
  if(!(next.bankroll>=100&&next.risk>0&&next.risk<=1&&next.daily>0&&next.daily<=3&&next.drawdown>0&&next.drawdown<=15&&next.leverage>=1&&next.leverage<=2&&next.maxTrades>=1&&next.maxTrades<=10&&next.fees>=0&&next.slippage>=0)){alert("تجاوزت أحد حدود الحماية؛ لم يتم الحفظ.");return;}
  state.config=next;if(state.equity===0){state.equity=next.bankroll;state.peak=next.bankroll;}save();render();
 };
 $("pdScan").onclick=scan;
 $("pdTicket").onclick=ticket;
 $("pdHalt").onclick=()=>{state.halted=true;save();render();};
 $("pdReset").onclick=()=>{if(!confirm("سيتم مسح سجل المحاكاة المحلي. هل تريد المتابعة؟"))return;state={config:{...defaults},runs:[],trades:[],killed:[],events:[],equity:0,peak:0,halted:false};save();render();};
 $("pdReport").onclick=()=>{$("pdReportOut").innerHTML=weeklyReport();};
 $("pdKilled").onclick=()=>{$("pdReportOut").innerHTML=state.killed.length?state.killed.map(x=>'<div class="row"><span>'+esc(x.idea)+'</span><b>'+esc(x.reason)+'</b></div>').join(""):"No killed ideas yet.";};
 $("pdExport").onclick=exportCsv;
 $("pdAddEvent").onclick=addEvent;
 renderLedger();renderEvents();
}
function field(id,label,value,type){return '<div class="field"><label>'+label+'</label><input id="'+id+'" type="'+(type||"text")+'" value="'+esc(value)+'"></div>';}
async function scan(){
 const status=$("pdStatus"),output=$("pdResult");
 if(state.halted){status.textContent="Kill switch active; scan blocked.";return;}
 status.textContent="Fetching historical data…";output.textContent="";
 try{
  const config=state.config;
  let assets=[...new Set(config.markets.split(",").map(x=>x.trim().toUpperCase()).filter(x=>["SPX","NDX","NVDA","SPY","QQQ"].includes(x)))];
  if(config.strategy==="vix")assets=assets.includes("SPX")?["SPX"]:[];
  if(!assets.length)throw new Error("Select at least one supported asset. VIX strategy requires SPX.");
  let vixMap=null;
  if(config.strategy==="vix"){const vix=await getHistory("VIX");vixMap=new Map(vix.rows.map(x=>[new Date(x.t).toISOString().slice(0,10),x.c]));}
  const results=[];
  for(const symbol of assets){
   try{
    const history=await getHistory(symbol),rows=history.rows;
    if(rows.length<260)throw new Error("Insufficient daily candles; no verdict.");
    if(vixMap)rows.forEach(row=>row.vix=vixMap.get(new Date(row.t).toISOString().slice(0,10))??null);
    const recentIndex=rows.findIndex(row=>row.t>=Date.now()-365*86400000);
    const split=recentIndex>51?recentIndex:Math.floor(rows.length*.7);
    if(split>=rows.length-30)throw new Error("Insufficient out-of-sample history.");
    const regime=classifyRegime(rows);
    const full=backtest(rows,config.strategy,symbol,config.fees,config.slippage,51);
    const oos=backtest(rows,config.strategy,symbol,config.fees,config.slippage,split);
    const doubleCosts=backtest(rows,config.strategy,symbol,config.fees*2,config.slippage*2,split);
    const monteCarlo=bootstrapSharpe(oos.returns);
    const baseline=rows.at(-1).c/rows[split].c-1;
    const windows=[];
    for(let k=0;k<3;k++){
     const start=Math.floor(split+(rows.length-split)*k/3),end=Math.floor(split+(rows.length-split)*(k+1)/3);
     if(end-start>30)windows.push(backtest(rows.slice(0,end),config.strategy,symbol,config.fees,config.slippage,start).totalReturn);
    }
    const gates=[config.hypothesis.length>=20&&config.whoLoses.length>=8,doubleCosts.totalReturn>0,windows.length===3&&windows.every(x=>x>0),oos.count>0&&oos.avgR>0,quantile(monteCarlo,.05)>0,oos.totalReturn>baseline,oos.count>=100];
    const score=gates.filter(Boolean).length*10/7,ev=oos.avgR;
    const pass=gates.every(Boolean)&&ev!==null&&ev>=.15&&score>=8;
    results.push({symbol,regime,source:history.source||"unknown",feed:history.feed||"delayed_or_unknown",fetchedAt:history.fetchedAt||null,count:full.count,winRate:full.winRate,ev,full,oos,doubleCosts,baseline,mc05:quantile(monteCarlo,.05),gates,score,pass});
   }catch(error){results.push({symbol,error:error.message,pass:false});}
  }
  const scanAt=new Date().toISOString();
  results.forEach(result=>{state.runs.unshift({...result,at:scanAt,strategy:config.strategy});if(!result.pass)state.killed.unshift({idea:config.strategy+" / "+result.symbol,reason:result.error||"Gate failure / insufficient EV or sample"});});
  state.runs=state.runs.slice(0,100);state.killed=state.killed.slice(0,100);save();
  output.innerHTML=results.map(result=>{
   if(result.error)return '<div class="card"><h3>'+esc(result.symbol)+' · unavailable</h3><p>'+esc(result.error)+'</p></div>';
   return '<div class="card"><h3>'+esc(result.symbol)+' · '+(result.pass?"Eligible for PAPER review":"NO TRADE — gates failed")+'</h3><div class="row"><span>Market regime</span><b>'+esc(result.regime.label)+' · RV '+fmt(result.regime.annualizedVolatility*100)+'%</b></div><div class="row"><span>Score</span><b>'+fmt(result.score)+'/10</b></div><div class="row"><span>EV (mean net R)</span><b>'+fmt(result.ev,3)+' R</b></div><div class="row"><span>Win rate</span><b>'+(result.winRate===null?"—":fmt(result.winRate*100)+'%')+'</b></div><div class="row"><span>Avg win / loss</span><b>'+fmt(result.oos.avgWinR,2)+' R / '+fmt(result.oos.avgLossR,2)+' R</b></div><div class="row"><span>Trades / win rate</span><b>'+result.count+' / '+(result.winRate===null?"—":fmt(result.winRate*100)+'%')+'</b></div><div class="row"><span>OOS / Buy & hold</span><b>'+fmt(result.oos.totalReturn*100)+'% / '+fmt(result.baseline*100)+'%</b></div><div class="row"><span>Monte Carlo 5th percentile Sharpe</span><b>'+fmt(result.mc05,3)+'</b></div><ol>'+["Hypothesis & failure case","Costs ×2","Walk-forward","Robustness","Monte Carlo","Baseline","Sample ≥100"].map((label,i)=>'<li>'+label+': <b>'+(result.gates[i]?"PASS":"FAIL")+'</b></li>').join("")+'</ol><p class="small">Hypothesis: '+esc(config.hypothesis)+' · Failure case: '+esc(config.whoLoses)+'</p><p class="small">Source: '+esc(result.source)+' · feed: '+esc(result.feed)+' · fetched: '+esc(result.fetchedAt||"unknown")+'. Costs are assumptions, not a live broker fee quote.</p></div>';
  }).join("");
  status.textContent="Scan complete: "+results.filter(x=>x.pass).length+" of "+results.length+" candidates eligible for manual paper review. No orders sent.";
 }catch(error){status.textContent="Safe failure: "+error.message;output.textContent="No estimated prices or invented results; no ticket created.";}
}
function ticket(){
 if(!(Number(state.config.bankroll)>0)){$("pdTicketMsg").textContent="Save a paper bankroll first. No paper account is configured.";return;}
 const latestRunAt=state.runs[0]?.at,last=state.runs.find(run=>run.at===latestRunAt&&run.pass),entry=Number($("pdEntry").value),stop=Number($("pdStop").value),target=Number($("pdTarget").value);
 if(state.halted||!last){$("pdTicketMsg").textContent="No eligible research run or kill switch active. No ticket created.";return;}
 if(!(entry>0&&stop>0&&stop<entry)){$("pdTicketMsg").textContent="Entry and mandatory stop below entry are required.";return;}
 if(target>0&&target<=entry){$("pdTicketMsg").textContent="For a long paper ticket, target must be above entry.";return;}
 const nearbyEvent=state.events.find(event=>(Date.now()>=Date.parse(event.at)-30*60*1000&&Date.now()<=Date.parse(event.at)+45*60*1000));
 if(nearbyEvent){$("pdTicketMsg").textContent="Entry blocked by event guard (30 min before / 45 min after): "+nearbyEvent.name+". Verify two independent sources and wait after the release.";return;}
 const today=localDay(new Date().toISOString()),openedToday=state.trades.filter(t=>t.openedAt&&localDay(t.openedAt)===today).length;
 if(openedToday>=Number(state.config.maxTrades)){$("pdTicketMsg").textContent="Daily paper-ticket limit reached.";return;}
 const riskBase=Math.min(Number(state.config.bankroll),Math.max(0,state.equity)),riskCash=riskBase*Number(state.config.risk)/100,unitRisk=entry-stop;
 const probability=Number(last.oos?.winRate),avgWin=Number(last.oos?.avgWinR),avgLoss=Number(last.oos?.avgLossR),payoff=avgLoss>0?avgWin/avgLoss:0;
 const rawKelly=probability>0&&payoff>0?probability-(1-probability)/payoff:0;
 const kellyFraction=Math.max(0,Math.min(.25,rawKelly*.25));
 const riskSize=Math.floor(riskCash/unitRisk),leverageSize=Math.floor(riskBase*Number(state.config.leverage)/entry),kellySize=Math.floor(riskBase*kellyFraction/entry),size=Math.min(riskSize,leverageSize,kellySize);
 if(size<1){$("pdTicketMsg").textContent="No ticket: fractional Kelly, risk or leverage cap gives zero size. Do not override the guard.";return;}
 const trade={id:"P"+Date.now(),symbol:last.symbol,entry,stop,target:target>entry?target:null,size,riskCash:size*unitRisk,kellyFraction,predictedWin:probability,openedAt:new Date().toISOString(),status:"OPEN",mode:"PAPER"};
 state.trades.unshift(trade);save();$("pdTicketMsg").textContent="Paper ticket recorded locally. Size "+size+"; planned stop risk $"+fmt(trade.riskCash)+". No broker order was sent.";renderLedger();
}
function exportCsv(){
 const rows=[["trade_id","symbol","entry","stop","target","exit","size","status","pnl","costs","opened_at","closed_at","mode"],...state.trades.map(t=>[t.id,t.symbol,t.entry,t.stop,t.target??"",t.exit??"",t.size,t.status,t.pnl??"",t.costs??"",t.openedAt,t.closedAt??"",t.mode])];
 const csv=rows.map(row=>row.map(value=>'"'+String(value??"").replace(/"/g,'""')+'"').join(",")).join("\n");
 const link=document.createElement("a"),url=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));link.href=url;link.download="trades.csv";link.click();URL.revokeObjectURL(url);
}
function addTab(){
 const nav=$("nav"),main=document.querySelector("main");if(!main)return;
 if(nav&&!nav.querySelector('[data-tab="paperdesk"]')){const button=document.createElement("button");button.dataset.tab="paperdesk";button.textContent="EV Lab · Paper";nav.appendChild(button);}
 if(!$("paperdesk")){const section=document.createElement("section");section.id="paperdesk";section.className="tab hidden";section.innerHTML='<div class="section"><h2>Grok Bot + EV Calibration Desk</h2><div id="pdRoot"></div></div>';main.insertBefore(section,main.querySelector("footer"));}
 render();
}
document.addEventListener("DOMContentLoaded",addTab);
if(document.readyState!=="loading")addTab();
})();