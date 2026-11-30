const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});

export default async (req) => {
  const u = new URL(req.url);
  const symbol = (u.searchParams.get("symbol") || "SPY").toUpperCase();

  try {
    // Simple alert: check if we can get a quote and generate a basic signal
    const quoteRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=5d`, {
      headers: { "user-agent": "Mozilla/5.0" }
    });
    if (!quoteRes.ok) throw new Error("Quote failed");
    const quote = await quoteRes.json();
    const meta = quote?.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;

    const alerts = [];
    if (price) {
      alerts.push({
        type: "info",
        symbol,
        message: `سعر ${symbol} الحالي: ${price.toFixed(2)}`,
        time: new Date().toISOString()
      });
    }

    return json({
      ok: true,
      symbol,
      alerts,
      notice: "تنبيهات أولية. سيتم توسيعها بعد إصلاح مصدر الخيارات."
    });
  } catch (e) {
    return json({ ok: false, error: e.message, alerts: [] }, 200);
  }
};
