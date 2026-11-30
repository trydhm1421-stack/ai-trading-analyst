const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});

let thetaClient = null;
let lastThetaError = null;

async function getThetaClient() {
  if (thetaClient) return thetaClient;
  const key = process.env.THETADATA_API_KEY;
  if (!key) { lastThetaError = "No THETADATA_API_KEY"; return null; }
  try {
    const mod = await import("thetadatadx-ts");
    const Client = mod.Client || mod.default?.Client || mod.default;
    if (!Client || typeof Client.connectWith !== "function") {
      lastThetaError = "Client not found. Keys: " + Object.keys(mod).join(", ");
      return null;
    }
    thetaClient = await Client.connectWith({ apiKey: key });
    return thetaClient;
  } catch (e) {
    lastThetaError = "Client init: " + (e.message || String(e));
    return null;
  }
}

function normalizeExp(exp) {
  if (!exp) return null;
  const s = String(exp).replace(/-/g, "");
  return s.length === 8 ? s : null;
}

function isFuture(exp) {
  const n = normalizeExp(exp);
  if (!n) return false;
  const today = new Date().toISOString().slice(0,10).replace(/-/g,"");
  return n >= today;
}

function getNum(obj, ...keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (v != null && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

async function getThetaOptions(symbol, expiration) {
  const client = await getThetaClient();
  if (!client) return null;
  try {
    let exp = normalizeExp(expiration);
    if (!exp || !isFuture(exp)) {
      const exps = await client.marketData.optionListExpirations(symbol);
      const list = (Array.isArray(exps) ? exps : []).map(normalizeExp).filter(Boolean);
      const future = list.filter(isFuture).sort();
      exp = future[0] || null;
      if (!exp) { lastThetaError = "No future expirations found"; return null; }
    }

    // Prefer Greeks endpoint
    let chain = await client.marketData.optionSnapshotGreeksFirstOrder(symbol, exp).catch(() => null);
    if (!Array.isArray(chain) || !chain.length) {
      chain = await client.marketData.optionSnapshotQuote(symbol, exp).catch(() => null);
    }
    if (!Array.isArray(chain) || !chain.length) {
      lastThetaError = "No chain data for " + exp;
      return null;
    }

    const map = (c) => ({
      contract: c.contract || c.symbol || `${symbol}${exp}${c.right||""}${c.strike||""}`,
      type: String(c.right || "").toLowerCase().startsWith("c") ? "call" : "put",
      strike: getNum(c, "strike"),
      bid: getNum(c, "bid"),
      ask: getNum(c, "ask"),
      last: getNum(c, "last", "price"),
      volume: getNum(c, "volume"),
      openInterest: getNum(c, "openInterest", "open_interest"),
      iv: getNum(c, "impliedVolatility", "iv", "implied_vol", "impliedVol"),
      greeks: {
        delta: getNum(c, "delta"),
        gamma: getNum(c, "gamma"),
        theta: getNum(c, "theta"),
        vega: getNum(c, "vega")
      }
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

  return json({
    ok: false,
    configured: !!process.env.THETADATA_API_KEY,
    source: "ThetaData",
    error: lastThetaError || "ThetaData failed",
    notice: "ThetaData: " + (lastThetaError || "unknown"),
    fetchedAt: new Date().toISOString()
  }, 200);
};
