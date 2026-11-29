const UA = "Mozilla/5.0 (compatible; MarketDashboard/2.0)";
export const SYMBOLS = {
  SPX:{symbol:"^GSPC",name:"S&P 500",ar:"إس آند بي 500"},
  NDX:{symbol:"^NDX",name:"Nasdaq 100",ar:"ناسداك 100"},
  VIX:{symbol:"^VIX",name:"CBOE VIX",ar:"مؤشر التقلب المتوقع"},
  VXN:{symbol:"^VXN",name:"CBOE VXN",ar:"تقلب ناسداك المتوقع"},
  VIX9D:{symbol:"^VIX9D",name:"VIX 9-Day",ar:"تقلب 9 أيام"},
  VIX3M:{symbol:"^VIX3M",name:"VIX 3-Month",ar:"تقلب 3 أشهر"},
  VIX6M:{symbol:"^VIX6M",name:"VIX 6-Month",ar:"تقلب 6 أشهر"},
  VVIX:{symbol:"^VVIX",name:"VVIX",ar:"تقلب مؤشر VIX"},
  SPY:{symbol:"SPY",name:"SPY ETF",ar:"صندوق SPY"},
  QQQ:{symbol:"QQQ",name:"QQQ ETF",ar:"صندوق QQQ"},
  NVDA:{symbol:"NVDA",name:"NVIDIA",ar:"إنفيديا"}
};
const cache = new Map();
async function cached(key, ttl, fn) { const hit=cache.get(key); if(hit && Date.now()-hit.at<ttl)return hit.value; const value=await fn(); cache.set(key,{at:Date.now(),value}); return value; }
async function getJson(url) { const res=await fetch(url,{headers:{"user-agent":UA,"accept":"application/json"},signal:AbortSignal.timeout(10000)}); if(!res.ok)throw new Error(`Provider HTTP ${res.status}`); return res.json(); }
export async function quote(key) {
  const item=SYMBOLS[key]; if(!item)throw new Error("Unsupported symbol");
  return cached("q:"+key,30000,async()=>{
    const url=`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(item.symbol)}?range=5d&interval=1d`;
    const j=await getJson(url),r=j?.chart?.result?.[0]; if(!r)throw new Error(j?.chart?.error?.description||"No quote data");
    const m=r.meta, closes=(r.indicators?.quote?.[0]?.close||[]).filter(Number.isFinite), price=Number.isFinite(m.regularMarketPrice)?m.regularMarketPrice:closes.at(-1);
    if(!Number.isFinite(price))throw new Error("Quote unavailable");
    const prev=closes.length>1?closes.at(-2):(m.chartPreviousClose??null);
    return {key,symbol:item.symbol,name:item.name,ar:item.ar,price,change:prev===null?null:price-prev,changePct:prev?((price/prev)-1)*100:null,open:m.regularMarketOpen??null,dayHigh:m.regularMarketDayHigh??null,dayLow:m.regularMarketDayLow??null,prevClose:prev,time:m.regularMarketTime?new Date(m.regularMarketTime*1000).toISOString():null,feed:"delayed_or_unknown",feedLabel:"Yahoo Finance chart endpoint",delayMinutes:null,source:"Yahoo Finance",fetchedAt:new Date().toISOString()};
  });
}
export async function history(key,range="1y",interval="1d") {
  const item=SYMBOLS[key];if(!item)throw new Error("Unsupported symbol");
  const allowedRanges=new Set(["1d","5d","1mo","3mo","6mo","1y","2y","5y","10y","max"]), allowedIntervals=new Set(["5m","15m","1h","1d","1wk","1mo"]);
  if(!allowedRanges.has(range)||!allowedIntervals.has(interval))throw new Error("Invalid range or interval");
  return cached(`h:${key}:${range}:${interval}`,60000,async()=>{
    const j=await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(item.symbol)}?range=${range}&interval=${interval}&includePrePost=false`);
    const r=j?.chart?.result?.[0];if(!r?.timestamp)throw new Error("Historical data unavailable");
    const q=r.indicators.quote[0],rows=[];
    for(let i=0;i<r.timestamp.length;i++){ if([q.open?.[i],q.high?.[i],q.low?.[i],q.close?.[i]].some(x=>!Number.isFinite(x)))continue; rows.push({t:r.timestamp[i]*1000,o:q.open[i],h:q.high[i],l:q.low[i],c:q.close[i],v:q.volume?.[i]??0}); }
    return {key,rows,meta:{symbol:r.meta.symbol,timezone:r.meta.exchangeTimezoneName,price:r.meta.regularMarketPrice,time:r.meta.regularMarketTime?new Date(r.meta.regularMarketTime*1000).toISOString():null},source:"Yahoo Finance",feed:"delayed_or_unknown",fetchedAt:new Date().toISOString()};
  });
}
export async function vixFutures() {
  return cached("vxf",300000,async()=>{
    const j=await getJson("https://www.cboe.com/us/futures/api/get_quotes_combined/?symbol=VX&rootsymbol=null");
    const rows=(j.data||[]).map(x=>({symbol:x.symbol,expiration:x.expiration??null,last:Number(x.last_price)>0?Number(x.last_price):null,settlement:Number(x.settlement)>0?Number(x.settlement):null,change:x.change??null,volume:x.volume??null,openInterest:x.current_open_int??null})).filter(x=>x.last!==null||x.settlement!==null);
    return {source:"Cboe Futures Exchange",asOf:j.lastUpdate??null,feed:"delayed",rows,fetchedAt:new Date().toISOString()};
  });
}
export function status(){return {providers:[{name:"Yahoo Finance",role:"Quotes and historical chart data",feed:"delayed_or_unknown",configured:true},{name:"Cboe Futures Exchange",role:"VIX futures quotes",feed:"delayed",configured:true},{name:"Tradier",role:"Optional options chain and provider Greeks",feed:"depends_on_subscription",configured:Boolean(process.env.TRADIER_TOKEN)}],note:"Availability, delay and permissions vary. Verify timestamps and provider terms."};}
