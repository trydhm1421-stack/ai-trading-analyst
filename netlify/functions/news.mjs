const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=300"}});
const translationCache=new Map();
async function translateText(text){
  const input=String(text||"").trim();
  if(!input)return "";
  if(translationCache.has(input))return translationCache.get(input);
  const url="https://api.mymemory.translated.net/get?q="+encodeURIComponent(input)+"&langpair=en|ar";
  const r=await fetch(url,{signal:AbortSignal.timeout(9000),headers:{"accept":"application/json"}});
  if(!r.ok)throw new Error("MyMemory HTTP "+r.status);
  const data=await r.json();
  const translated=data?.responseData?.translatedText;
  if(!translated||Number(data?.responseStatus)!==200)throw new Error(data?.responseDetails||"Translation unavailable");
  const clean=cleanText(translated);
  translationCache.set(input,clean);
  return clean;
}
async function translateBatch(items){
  const selected=items.slice(0,10);
  const results=await Promise.all(selected.map(async item=>{
    try{
      const [titleAr,summaryAr]=await Promise.all([translateText(item.title),translateText((item.summary||"").slice(0,180))]);
      return {...item,titleAr,summaryAr,translated:true};
    }catch(error){return {...item,translated:false,translationError:"تعذرت الترجمة حالياً"};}
  }));
  return {items:[...results,...items.slice(10).map(item=>({...item,translated:false,translationError:"لم تتم ترجمة هذا الخبر لتقليل استهلاك الحصة المجانية"}))],translationConfigured:true,translationProvider:"MyMemory"};
}
const decode=s=>s.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)));
function cleanText(value){
  let text=value.replace(/<!\[CDATA\[|\]\]>/g,"");
  for(let i=0;i<2;i++)text=decode(text);
  return text.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
}
function tag(xml,name){
  const m=xml.match(new RegExp("<"+name+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+name+">","i"));
  if(m)return cleanText(m[1]);
  if(name==="link"){
    const bare=xml.match(/<link(?:\s[^>]*)?>([^<]*)/i);
    if(bare)return bare[1].trim();
  }
  return "";
}
async function feed(q){const url="https://news.google.com/rss/search?q="+encodeURIComponent(q)+"&hl=en-US&gl=US&ceid=US:en";const r=await fetch(url,{headers:{"user-agent":"Mozilla/5.0 MarketNewsReader/1.0"},signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error("News provider HTTP "+r.status);const xml=await r.text();return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(m=>{const x=m[1],title=tag(x,"title"),link=tag(x,"link"),source=tag(x,"source")||"Google News",date=tag(x,"pubDate"),summary=tag(x,"description");return {title,url:link,source,publishedAt:date&&!Number.isNaN(Date.parse(date))?new Date(date).toISOString():null,summary:summary.slice(0,360)};}).filter(x=>x.title&&x.url);}
export default async(req)=>{try{const u=new URL(req.url),topic=u.searchParams.get("topic")||"all";const qs=topic==="nvda"?["NVIDIA OR NVDA earnings data center chips Jensen Huang","NVIDIA stock NVDA company results guidance"]:topic==="market"?["S&P 500 OR Nasdaq OR VIX US stock market","Federal Reserve inflation CPI jobs Treasury yields US economy"]:["S&P 500 OR Nasdaq OR VIX US stock market Federal Reserve","NVIDIA OR NVDA earnings data center chips Jensen Huang"];const results=await Promise.all(qs.map(feed));const relevant=(x)=>{const t=(x.title+" "+x.summary).toLowerCase();const company=/\\bnvidia\\b|\\bnvda\\b|jensen huang/.test(t);const macro=/s&p ?500|nasdaq|vix|federal reserve|\\bfed\\b|inflation|cpi|jobs report|treasury yield|interest rate|unemployment/.test(t);return topic==="nvda"?company:topic==="market"?macro:(company||macro);};const seen=new Set(),items=results.flat().filter(x=>{const k=x.url;if(seen.has(k)||!relevant(x))return false;seen.add(k);return true;}).sort((a,b)=>(Date.parse(b.publishedAt)||0)-(Date.parse(a.publishedAt)||0)).slice(0,20);const translated=await translateBatch(items);
return json({ok:true,source:"Google News RSS",topic,items:translated.items,translationConfigured:translated.translationConfigured,fetchedAt:new Date().toISOString(),note:"العناوين والمقتطفات مترجمة آلياً عند تهيئة خدمة الترجمة؛ راجع المصدر الأصلي للتحقق من التفاصيل."});}catch(e){return json({ok:false,error:e.message||"News unavailable"},502);}};
