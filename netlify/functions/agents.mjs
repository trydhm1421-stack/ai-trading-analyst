const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});

export default async (req) => {
  const u = new URL(req.url);
  const symbol = (u.searchParams.get("symbol") || "SPY").toUpperCase();

  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=5d`, {
      headers: { "user-agent": "Mozilla/5.0" }
    });
    if (!res.ok) throw new Error("Quote failed");
    const data = await res.json();
    const meta = data?.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;

    const alerts = [];
    if (price) {
      alerts.push({
        agent: "SCOUT",
        type: "price",
        symbol,
        message: `سعر ${symbol}: ${price.toFixed(2)}`,
        time: new Date().toISOString()
      });
    }

    return json({
      ok: true,
      symbol,
      alerts,
      agents: ["SCOUT", "ANALYST", "RISK"],
      notice: "نظام الوكلاء الأساسي. سيتم توسيعه بعد إصلاح الخيارات."
    });
  } catch (e) {
    return json({ ok: false, error: e.message, alerts: [] }, 200);
  }
};
