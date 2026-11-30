const UA = "Mozilla/5.0 (compatible; MarketDashboard/2.0)";
export const SYMBOLS = {
  SPX:{symbol:"^GSPC",name:"S&P 500",ar:"\u0625\u0633 \u0622\u0646\u062f \u0628\u064a 500"},
  NDX:{symbol:"^NDX",name:"Nasdaq 100",ar:"\u0646\u0627\u0633\u062f\u0627\u0643 100"},
  VIX:{symbol:"^VIX",name:"CBOE VIX",ar:"\u0645\u0624\u0634\u0631 \u0627\u0644\u062a\u0642\u0644\u0628 \u0627\u0644\u0645\u062a\u0648\u0642\u0639"},
  VXN:{symbol:"^VXN",name:"CBOE VXN",ar:"\u062a\u0642\u0644\u0628 \u0646\u0627\u0633\u062f\u0627\u0643 \u0627\u0644\u0645\u062a\u0648\u0642\u0639"},
  VIX9D:{symbol:"^VIX9D",name:"VIX 9-Day",ar:"\u062a\u0642\u0644\u0628 9 \u0623\u064a\u0627\u0645"},
  VIX3M:{symbol:"^VIX3M",name:"VIX 3-Month",ar:"\u062a\u0642\u0644\u0628 3 \u0623\u0634\u0647\u0631"},
  VIX6M:{symbol:"^VIX6M",name:"VIX 6-Month",ar:"\u062a\u0642\u0644\u0628 6 \u0623\u0634\u0647\u0631"},
  VVIX:{symbol:"^VVIX",name:"VVIX",ar:"\u062a\u0642\u0644\u0628 \u0645\u0624\u0634\u0631 VIX"},
  SPY:{symbol:"SPY",name:"SPY ETF",ar:"\u0635\u0646\u062f\u0648\u0642 SPY"},
  QQQ:{symbol:"QQQ",name:"QQQ ETF",ar:"\u0635\u0646\u062f\u0648\u0642 QQQ"},
  NVDA:{symbol:"NVDA",name:"NVIDIA",ar:"\u0625\u0646\u0641\u064a\u062f\u064a\u0627"}
};
const cache = new Map();
async function cached(key, ttl, fn) { const hit=cache.get(key); if(hit && Date.now()-hit.at<ttl)return hit.value; const value=await fn(); cache.set(key,{at:Date.now(),value}); return value; }
async function getJson(url) { const res=await fetch(url,{headers:{"user-agent":UA,"accept":"application/json"},signal:AbortSignal.timeout(10000)}); if(!res.ok)throw new Error(`Provider HTTP ${res.status}`); return res.json(); }

let thetaClient = null;
async function getThetaClient() {
  if (thetaClient) return thetaClient;
  const key = process.env.THETADATA_API_KEY;
  if (!key) return null;
  try {
    const { Client } = await import("thetadatadx-ts");
    thetaClient = await Client.connectWith({ apiKey: key });
    return thetaClient;
  } catch (e) {
    console.error("ThetaData client init failed:", e.message);
    return null;
  }
}

async function getThetaQuote(symbol) {
  const client = await getThetaClient();
  if (!client) return null;
  try {
    const [q] = await client.marketData.stockSnapshotQuote([symbol]);
    if (!q || !Number.isFinite(q.last || q.bid)) return null;
    const price = Number.isFinite(q.last) ? q.last : (q.bid + q.ask) / 2;
    return {
      price,
      bid: q.bid ?? null,
      ask: q.ask ?? null,
      last: q.last ?? null,
      source: "ThetaData",
      feed: "real_time_or_snapshot",
      feedLabel: "ThetaData snapshot"
    };
  } catch (e) {
    console.error("ThetaData quote error:", e.message);
    return null;
  }
}

export async function quote(key) {
  const item=SYMBOLS[key]; if(!item)throw new Error("Unsupported symbol");
  return cached("q:"+key,15000,async()=>{
    const theta = await getThetaQuote(item.symbol.replace("^",""));
    if (theta && Number.isFinite(theta.price)) {
      return {
        key, symbol: item.symbol, name: item.name, ar: item.ar,
        price: theta.price, change: null, changePct: null,
        open: null, dayHigh: null, dayLow: null, prevClose: null,
        time: new Date().toISOString(),
        feed: theta.feed, feedLabel: theta.feedLabel, delayMinutes: 0,
        source: theta.source, fetchedAt: new Date().toISOString()
      };
    }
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

export function status(){
  return {
    providers:[
      {name:"ThetaData",role:"Real-time or snapshot quotes (primary when key is set)",feed:"real_time_or_snapshot",configured:Boolean(process.env.THETADATA_API_KEY)},
      {name:"Yahoo Finance",role:"Quotes and historical chart data (fallback)",feed:"delayed_or_unknown",configured:true},
      {name:"Cboe Futures Exchange",role:"VIX futures quotes",feed:"delayed",configured:true},
      {name:"Tradier",role:"Optional options chain and provider Greeks",feed:"depends_on_subscription",configured:Boolean(process.env.TRADIER_TOKEN)}
    ],
    note:"ThetaData is preferred when THETADATA_API_KEY is set. Fallback to Yahoo otherwise. Verify timestamps and provider terms."
  };
}
