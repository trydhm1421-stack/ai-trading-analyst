const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});

let thetaClient = null;
let lastThetaError = null;

async function getThetaClient() {
  if (thetaClient) return thetaClient;
  const key = process.env.THETADATA_API_KEY;
  if (!key) { lastThetaError = "No THETADATA_API_KEY"; return null; }
  try {
    const { Client } = await import("thetadatadx-ts");
    thetaClient = await Client.connectWith({ apiKey: key });
    return thetaClient;
  } catch (e) {
    lastThetaError = "Client init: " + (e.message || String(e));
    console.error(lastThetaError);
    return null;
  }
}

async function getThetaOptions(symbol, expiration) {
  const client = await getThetaClient();
  if (!client) return null;
  try {
    let exp = expiration;
    if (!exp) {
      const exps = await client.marketData.optionListExpirations(symbol);
      exp = Array.isArray(exps) ? exps[0] : (exps?.[0] || null);
      if (!exp) { lastThetaError = "No expirations returned"; return null; }
    }
    const chain = await client.marketData.optionSnapshotQuote(symbol, exp);
    if (!Array.isArray(chain) || !chain.length) { lastThetaError = "Empty chain"; return null; }

    const map = (c) => ({
      contract: c.contract || c.symbol || `${symbol}${exp}${c.right||""}${c.strike||""}`,
      type: String(c.right || "").toLowerCase().startsWith("c") ? "call" : "put",
      strike: Number(c.strike) || null,
      bid: c.bid ?? null,
      ask: c.ask ?? null,
      last: c.last ?? null,
      volume: c.volume ?? null,
      openInterest: c.openInterest ?? null,
      iv: c.impliedVolatility ?? c.iv ?? null,
      greeks: c.greeks ? { delta: c.greeks.delta??null, gamma: c.greeks.gamma??null, theta: c.greeks.theta??null, vega: c.greeks.vega??null } : null
    });

    return {
      source: "ThetaData",
      expiration: exp,
      expirations: [exp],
      calls: chain.filter(x => String(x.right||"").toUpperCase().startsWith("C")).map(map),
      puts: chain.filter(x => String(x.right||"").toUpperCase().startsWith("P")).map(map),
      greeksAvailable: true
    };
  } catch (e) {
    lastThetaError = "Options call: " + (e.message || String(e));
    console.error(lastThetaError);
    return null;
  }
}

export default async (req) => {
  const u = new URL(req.url);
  const symbol = (u.searchParams.get("symbol") || "SPY").toUpperCase();
  if (!["SPY","QQQ","NVDA"].includes(symbol)) return json({ok:false,error:"\u0627\u0644\u0631\u0645\u0632 \u063a\u064a\u0631 \u0645\u062f\u0639\u0648\u0645"},400);

  const requestedExp = u.searchParams.get("expiration");
  const theta = await getThetaOptions(symbol, requestedExp);
  if (theta && (theta.calls?.length || theta.puts?.length)) {
    return json({ ok:true, configured:true, source:theta.source, greeksAvailable:true, expiration:theta.expiration, expirations:theta.expirations, calls:theta.calls, puts:theta.puts, fetchedAt:new Date().toISOString(), notice:"\u0628\u064a\u0627\u0646\u0627\u062a \u0645\u0646 ThetaData" });
  }

  // Always return the ThetaData error so we can see it
  return json({
    ok: false,
    configured: !!process.env.THETADATA_API_KEY,
    source: "ThetaData",
    error: lastThetaError || "ThetaData failed with no error message",
    notice: "ThetaData \u0644\u0645 \u064a\u0631\u062c\u0639 \u0628\u064a\u0627\u0646\u0627\u062a. \u0627\u0644\u062e\u0637\u0623: " + (lastThetaError || "unknown"),
    fetchedAt: new Date().toISOString()
  }, 200);
};
