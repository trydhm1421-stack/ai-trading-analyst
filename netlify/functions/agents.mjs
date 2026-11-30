const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});

const AGENTS = ["SCOUT","ANALYST","SKEPTIC","RISK","EXECUTOR","LOGGER"];
const STOP_PCT = 0.10; // 10%
const TRAIL_ACTIVATE = 0.05; // 5%
const TRAIL_DIST = 0.05; // 5%

export default async (req) => {
  const u = new URL(req.url);
  const action = u.searchParams.get("action") || "status";
  const symbol = (u.searchParams.get("symbol") || "SPY").toUpperCase();

  if (action === "status") {
    return json({
      ok: true,
      agents: AGENTS,
      settings: { stopPct: STOP_PCT, trailActivate: TRAIL_ACTIVATE, trailDist: TRAIL_DIST },
      notice: "نظام الوكلاء الكامل (تعليمي). الوقف 10% والمتحرك 5%."
    });
  }

  if (action === "scan") {
    try {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=5d`, {
        headers: { "user-agent": "Mozilla/5.0" }
      });
      if (!res.ok) throw new Error("Quote failed");
      const data = await res.json();
      const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;

      const alerts = [];
      if (price) {
        alerts.push({
          agent: "SCOUT",
          type: "price",
          symbol,
          price,
          message: `سعر ${symbol}: ${price.toFixed(2)}`,
          time: new Date().toISOString()
        });
      }

      return json({ ok: true, symbol, price, alerts, agents: AGENTS });
    } catch (e) {
      return json({ ok: false, error: e.message }, 200);
    }
  }

  return json({ ok: false, error: "Unknown action" }, 400);
};
