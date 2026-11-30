const json=(data,code=200)=>new Response(JSON.stringify(data),{status:code,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});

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
    console.error("ThetaData options client failed:", e.message);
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
      exp = exps?.[0];
      if (!exp) return null;
    }
    const chain = await client.marketData.optionSnapshotQuote(symbol, exp);
    if (!Array.isArray(chain) || !chain.length) return null;

    const map = (c) => ({
      contract: c.contract || c.symbol || `${symbol}${exp}${c.right}${c.strike}`,
      type: (c.right || "").toLowerCase() === "c" ? "call" : "put",
      strike: Number(c.strike) || null,
      bid: c.bid ?? null,
      ask: c.ask ?? null,
      last: c.last ?? null,
      volume: c.volume ?? null,
      openInterest: c.openInterest ?? null,
      iv: c.impliedVolatility ?? c.iv ?? null,
      greeks: c.greeks ? {
        delta: c.greeks.delta ?? null,
        gamma: c.greeks.gamma ?? null,
        theta: c.greeks.theta ?? null,
        vega: c.greeks.vega ?? null
      } : null
    });

    return {
      source: "ThetaData",
      expiration: exp,
      expirations: [exp],
      calls: chain.filter(x => (x.right || "").toUpperCase() === "C").map(map),
      puts: chain.filter(x => (x.right || "").toUpperCase() === "P").map(map),
      greeksAvailable: true
    };
  } catch (e) {
    console.error("ThetaData options error:", e.message);
    return null;
  }
}

export default async (req) => {
  const u = new URL(req.url);
  const symbol = (u.searchParams.get("symbol") || "SPY").toUpperCase();
  if (!["SPY", "QQQ", "NVDA"].includes(symbol)) {
    return json({ ok: false, error: "\u0627\u0644\u0631\u0645\u0632 \u063a\u064a\u0631 \u0645\u062f\u0639\u0648\u0645 \u062d\u0627\u0644\u064a\u0627\u064b. \u0627\u0644\u0631\u0645\u0648\u0632 \u0627\u0644\u0645\u062a\u0627\u062d\u0629: SPY \u0648QQQ \u0648NVDA." }, 400);
  }

  const requestedExp = u.searchParams.get("expiration");

  const theta = await getThetaOptions(symbol, requestedExp);
  if (theta && (theta.calls?.length || theta.puts?.length)) {
    return json({
      ok: true,
      configured: true,
      source: theta.source,
      greeksAvailable: theta.greeksAvailable,
      expiration: theta.expiration,
      expirations: theta.expirations,
      calls: theta.calls,
      puts: theta.puts,
      fetchedAt: new Date().toISOString(),
      notice: "\u0628\u064a\u0627\u0646\u0627\u062a \u0645\u0646 ThetaData (\u0644\u062d\u0638\u064a\u0629 \u0623\u0648 \u0644\u0642\u0637\u0629 \u062d\u0633\u0628 \u062e\u0637\u062a\u0643)."
    });
  }

  const token = process.env.TRADIER_TOKEN;
  if (token) {
    try {
      const base = process.env.TRADIER_BASE_URL || "https://api.tradier.com/v1";
      const headers = { authorization: `Bearer ${token}`, accept: "application/json" };
      const ex = await fetch(`${base}/markets/options/expirations?symbol=${symbol}&includeAllRoots=true`, { headers, signal: AbortSignal.timeout(10000) });
      if (!ex.ok) throw new Error(`Tradier expirations HTTP ${ex.status}`);
      const dates = [].concat((await ex.json())?.expirations?.date ?? []);
      if (!dates.length) throw new Error("No expirations returned");
      const expiration = dates.includes(requestedExp) ? requestedExp : dates[0];
      const ch = await fetch(`${base}/markets/options/chains?symbol=${symbol}&expiration=${expiration}&greeks=true`, { headers, signal: AbortSignal.timeout(10000) });
      if (!ch.ok) throw new Error(`Tradier chain HTTP ${ch.status}`);
      const list = [].concat((await ch.json())?.options?.option ?? []);
      if (!list.length) throw new Error("Tradier \u0644\u0645 \u064a\u0631\u062c\u0639 \u0639\u0642\u0648\u062f\u0627\u064b.");
      const map = c => ({
        contract: c.symbol,
        type: c.option_type,
        strike: c.strike,
        bid: c.bid ?? null,
        ask: c.ask ?? null,
        last: c.last ?? null,
        volume: c.volume ?? null,
        openInterest: c.open_interest ?? null,
        iv: c.greeks?.mid_iv ?? null,
        greeks: c.greeks ? { delta: c.greeks.delta, gamma: c.greeks.gamma, theta: c.greeks.theta, vega: c.greeks.vega } : null
      });
      return json({
        ok: true,
        configured: true,
        source: "Tradier",
        expiration,
        expirations: dates,
        calls: list.filter(x => x.option_type === "call").map(map),
        puts: list.filter(x => x.option_type === "put").map(map),
        fetchedAt: new Date().toISOString()
      });
    } catch (e) {
      console.error("Tradier fallback error:", e.message);
    }
  }

  try {
    const root = "https://query1.finance.yahoo.com/v7/finance/options/" + encodeURIComponent(symbol);
    const first = await fetch(root, { headers: { "user-agent": "Mozilla/5.0", accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!first.ok) throw new Error("\u0645\u0635\u062f\u0631 \u0627\u0644\u062e\u064a\u0627\u0631\u0627\u062a \u0627\u0644\u0645\u062c\u0627\u0646\u064a \u063a\u064a\u0631 \u0645\u062a\u0627\u062d \u062d\u0627\u0644\u064a\u0627\u064b (" + first.status + ").");
    const initial = await first.json();
    const result = initial?.optionChain?.result?.[0];
    if (!result) throw new Error("\u0644\u0645 \u064a\u0631\u062c\u0639 \u0627\u0644\u0645\u0635\u062f\u0631 \u0633\u0644\u0633\u0644\u0629 \u062e\u064a\u0627\u0631\u0627\u062a \u0644\u0647\u0630\u0627 \u0627\u0644\u0631\u0645\u0632.");
    const dates = result.expirationDates || [];
    const wanted = requestedExp ? Math.floor(Date.parse(requestedExp + "T00:00:00Z") / 1000) : null;
    const selected = wanted && dates.includes(wanted) ? wanted : dates[0];
    if (!selected) throw new Error("\u0644\u0627 \u062a\u0648\u062c\u062f \u062a\u0648\u0627\u0631\u064a\u062e \u0627\u0646\u062a\u0647\u0627\u0621 \u0645\u062a\u0627\u062d\u0629.");
    const response = selected === result.options?.[0]?.expirationDate
      ? initial
      : await (async () => {
          const x = await fetch(root + "?date=" + selected, { headers: { "user-agent": "Mozilla/5.0", accept: "application/json" }, signal: AbortSignal.timeout(10000) });
          if (!x.ok) throw new Error("\u062a\u0639\u0630\u0631 \u062c\u0644\u0628 \u062a\u0627\u0631\u064a\u062e \u0627\u0644\u0627\u0646\u062a\u0647\u0627\u0621 \u0627\u0644\u0645\u062d\u062f\u062f.");
          return x.json();
        })();
    const chain = response?.optionChain?.result?.[0]?.options?.[0];
    if (!chain) throw new Error("\u0633\u0644\u0633\u0644\u0629 \u0627\u0644\u062e\u064a\u0627\u0631\u0627\u062a \u063a\u064a\u0631 \u0645\u062a\u0627\u062d\u0629.");
    const map = (c, type) => ({
      contract: c.contractSymbol,
      type,
      strike: c.strike,
      bid: c.bid ?? null,
      ask: c.ask ?? null,
      last: c.lastPrice ?? null,
      volume: c.volume ?? null,
      openInterest: c.openInterest ?? null,
      iv: c.impliedVolatility ?? null,
      greeks: null
    });
    return json({
      ok: true,
      configured: true,
      source: "Yahoo Finance (\u0645\u062c\u0627\u0646\u064a\u061b \u0627\u0644\u062a\u063a\u0637\u064a\u0629 \u0648\u0627\u0644\u062a\u0623\u062e\u064a\u0631 \u063a\u064a\u0631 \u0645\u0636\u0645\u0648\u0646\u064a\u0646)",
      greeksAvailable: false,
      notice: "\u0627\u0644\u0645\u0635\u062f\u0631 \u0627\u0644\u0645\u062c\u0627\u0646\u064a \u0644\u0627 \u064a\u0648\u0641\u0631 Greeks \u0645\u0648\u062b\u0648\u0642\u0629 \u0641\u064a \u0647\u0630\u0647 \u0627\u0644\u0627\u0633\u062a\u062c\u0627\u0628\u0629.",
      expiration: new Date(selected * 1000).toISOString().slice(0, 10),
      expirations: dates.map(x => new Date(x * 1000).toISOString().slice(0, 10)),
      calls: (chain.calls || []).map(c => map(c, "call")),
      puts: (chain.puts || []).map(c => map(c, "put")),
      fetchedAt: new Date().toISOString()
    });
  } catch (e) {
    return json({ ok: false, configured: false, source: "Yahoo Finance", error: e.message, notice: "\u0644\u0645 \u064a\u062a\u0645 \u0639\u0631\u0636 \u0628\u064a\u0627\u0646\u0627\u062a \u0628\u062f\u064a\u0644\u0629 \u0623\u0648 \u062a\u0642\u062f\u064a\u0631\u064a\u0629." }, 200);
  }
}
