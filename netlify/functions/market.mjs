import {quote,history,vixFutures,status} from "./_lib/providers.mjs";
const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","access-control-allow-origin":"*"}});
export default async (req)=>{
  const u=new URL(req.url), action=u.searchParams.get("action")||"overview";
  try{
    if(action==="status")return json({ok:true,...status()});
    if(action==="quote"){
      const key=(u.searchParams.get("symbol")||"VIX").toUpperCase();
      return json({ok:true,data:await quote(key)});
    }
    if(action==="history"){
      const key=(u.searchParams.get("symbol")||"SPX").toUpperCase();
      return json({ok:true,data:await history(key,u.searchParams.get("range")||"1y",u.searchParams.get("interval")||"1d")});
    }
    if(action==="futures")return json({ok:true,data:await vixFutures()});
    if(action==="overview"){
      const keys=["SPX","NDX","VIX","VXN","VIX9D","VIX3M","VIX6M","VVIX","NVDA","SPY","QQQ"];
      const settled=await Promise.all(keys.map(async key=>{try{return [key,{ok:true,data:await quote(key)}]}catch(e){return [key,{ok:false,error:e.message}]} }));
      return json({ok:true,quotes:Object.fromEntries(settled),providers:status(),fetchedAt:new Date().toISOString()});
    }
    return json({ok:false,error:"Unknown action"},400);
  }catch(e){return json({ok:false,error:e.message||"Provider error"},502);}
};
