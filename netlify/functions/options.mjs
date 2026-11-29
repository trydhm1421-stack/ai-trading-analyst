const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export default async (req)=>{
  const u=new URL(req.url),symbol=(u.searchParams.get("symbol")||"SPY").toUpperCase();
  if(!["SPY","QQQ","NVDA"].includes(symbol))return json({ok:false,error:"الرمز غير مدعوم حالياً. الرموز المتاحة: SPY وQQQ وNVDA."},400);
  const token=process.env.TRADIER_TOKEN;
  if(!token)return json({ok:false,configured:false,error:"سلسلة الخيارات تحتاج إعداد TRADIER_TOKEN على الخادم ومزوداً يسمح باستخدام البيانات."},200);
  try{
    const base=process.env.TRADIER_BASE_URL||"https://api.tradier.com/v1";
    const headers={authorization:`Bearer ${token}`,accept:"application/json"};
    const ex=await fetch(`${base}/markets/options/expirations?symbol=${symbol}&includeAllRoots=true`,{headers,signal:AbortSignal.timeout(10000)});
    if(!ex.ok)throw new Error(`Tradier expirations HTTP ${ex.status}`);
    const dates=[].concat((await ex.json())?.expirations?.date??[]);
    if(!dates.length)throw new Error("No expirations returned");
    const requested=u.searchParams.get("expiration"),expiration=dates.includes(requested)?requested:dates[0];
    const ch=await fetch(`${base}/markets/options/chains?symbol=${symbol}&expiration=${expiration}&greeks=true`,{headers,signal:AbortSignal.timeout(10000)});
    if(!ch.ok)throw new Error(`Tradier chain HTTP ${ch.status}`);
    const list=[].concat((await ch.json())?.options?.option??[]);
    const map=c=>({contract:c.symbol,type:c.option_type,strike:c.strike,bid:c.bid??null,ask:c.ask??null,last:c.last??null,volume:c.volume??0,openInterest:c.open_interest??0,iv:c.greeks?.mid_iv??null,greeks:c.greeks?{delta:c.greeks.delta,gamma:c.greeks.gamma,theta:c.greeks.theta,vega:c.greeks.vega}:null});
    return json({ok:true,configured:true,source:"Tradier",expiration,expirations:dates,calls:list.filter(x=>x.option_type==="call").map(map),puts:list.filter(x=>x.option_type==="put").map(map),fetchedAt:new Date().toISOString()});
  }catch(e){return json({ok:false,error:e.message},502);}
};
