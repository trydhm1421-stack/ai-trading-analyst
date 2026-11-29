const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export default async (req)=>{
  const u=new URL(req.url),symbol=(u.searchParams.get("symbol")||"SPY").toUpperCase();
  if(!["SPY","QQQ","NVDA"].includes(symbol))return json({ok:false,error:"الرمز غير مدعوم حالياً. الرموز المتاحة: SPY وQQQ وNVDA."},400);
  const token=process.env.TRADIER_TOKEN;
  if(!token){
    try{
      const root="https://query1.finance.yahoo.com/v7/finance/options/"+encodeURIComponent(symbol);
      const first=await fetch(root,{headers:{"user-agent":"Mozilla/5.0","accept":"application/json"},signal:AbortSignal.timeout(10000)});
      if(!first.ok)throw new Error("مصدر الخيارات المجاني غير متاح حالياً ("+first.status+").");
      const initial=await first.json(),result=initial?.optionChain?.result?.[0];
      if(!result)throw new Error("لم يرجع المصدر سلسلة خيارات لهذا الرمز.");
      const dates=result.expirationDates||[],requested=u.searchParams.get("expiration");
      const wanted=requested?Math.floor(Date.parse(requested+"T00:00:00Z")/1000):null;
      const selected=wanted&&dates.includes(wanted)?wanted:dates[0];
      if(!selected)throw new Error("لا توجد تواريخ انتهاء متاحة.");
      const response=selected===result.options?.[0]?.expirationDate?initial:await (async()=>{const x=await fetch(root+"?date="+selected,{headers:{"user-agent":"Mozilla/5.0","accept":"application/json"},signal:AbortSignal.timeout(10000)});if(!x.ok)throw new Error("تعذر جلب تاريخ الانتهاء المحدد.");return x.json();})();
      const chain=response?.optionChain?.result?.[0]?.options?.[0];
      if(!chain)throw new Error("سلسلة الخيارات غير متاحة.");
      const map=(c,type)=>({contract:c.contractSymbol,type,strike:c.strike,bid:c.bid??null,ask:c.ask??null,last:c.lastPrice??null,volume:c.volume??null,openInterest:c.openInterest??null,iv:c.impliedVolatility??null,greeks:null});
      return json({ok:true,configured:true,source:"Yahoo Finance (مجاني؛ التغطية والتأخير غير مضمونين)",greeksAvailable:false,notice:"المصدر المجاني لا يوفر Greeks موثوقة في هذه الاستجابة؛ لم يتم اختلاقها.",expiration:new Date(selected*1000).toISOString().slice(0,10),expirations:dates.map(x=>new Date(x*1000).toISOString().slice(0,10)),calls:(chain.calls||[]).map(c=>map(c,"call")),puts:(chain.puts||[]).map(c=>map(c,"put")),fetchedAt:new Date().toISOString()});
    }catch(e){return json({ok:false,configured:false,source:"Yahoo Finance",error:e.message,notice:"لم يتم عرض بيانات بديلة أو تقديرية."},200);}
  }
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
    if(!list.length)throw new Error("Tradier لم يرجع عقوداً متاحة لهذا الرمز وتاريخ الانتهاء.");
    const map=c=>({contract:c.symbol,type:c.option_type,strike:c.strike,bid:c.bid??null,ask:c.ask??null,last:c.last??null,volume:c.volume??null,openInterest:c.open_interest??null,iv:c.greeks?.mid_iv??null,greeks:c.greeks?{delta:c.greeks.delta,gamma:c.greeks.gamma,theta:c.greeks.theta,vega:c.greeks.vega}:null});
    return json({ok:true,configured:true,source:"Tradier",expiration,expirations:dates,calls:list.filter(x=>x.option_type==="call").map(map),puts:list.filter(x=>x.option_type==="put").map(map),fetchedAt:new Date().toISOString()});
  }catch(e){return json({ok:false,error:e.message},502);}
};
