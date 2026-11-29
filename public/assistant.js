/* مساعد التداول الآلي — الحارثي
   نظام مساعد (Co-pilot): يعطي إشارات + يتابع الصفقة بعد دخولك اليدوي.
   لا ينفذ أوامر حقيقية ولا يتصل بوسيط.
*/
(() => {
  "use strict";

  const STORAGE_KEY = "alharithi.assistant.v1";
  const CONFIG = {
    initialStopPct: 5,
    trailActivatePct: 5,
    trailDistancePct: 5,
    symbols: ["SPY", "QQQ", "NVDA", "SPX", "NDX"],
    pollIntervalMs: 45000
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(Number(n))) ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d });
  const pct = (n) => (n === null || !Number.isFinite(n)) ? "—" : (n > 0 ? "+" : "") + fmt(n) + "%";

  let state = {
    openTrades: [],
    closedTrades: [],
    lastSignals: [],
    settings: { ...CONFIG }
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved) state = { ...state, ...saved, settings: { ...CONFIG, ...(saved.settings || {}) } };
  } catch {}

  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  };

  async function api(url) {
    const r = await fetch(url);
    const j = await r.json();
    if (!r.ok || j.ok === false) throw new Error(j.error || "تعذر جلب البيانات");
    return j;
  }

  function calcSupportResistance(rows) {
    if (!rows || rows.length < 30) return null;
    const high = rows.map(r => r.h ?? r.high ?? r.c);
    const low = rows.map(r => r.l ?? r.low ?? r.c);
    const close = rows.map(r => r.c);
    const n = close.length;
    const lookback = Math.min(120, n - 5);
    const w = 3;
    const start = Math.max(w, n - lookback);
    const highs = [], lows = [];
    for (let i = start; i < n - w; i++) {
      let isH = true, isL = true;
      for (let j = i - w; j <= i + w; j++) {
        if (j === i) continue;
        if (high[j] >= high[i]) isH = false;
        if (low[j] <= low[i]) isL = false;
      }
      if (isH) highs.push(high[i]);
      if (isL) lows.push(low[i]);
    }
    const price = close[n - 1];
    const supports = lows.filter(x => x < price).sort((a, b) => b - a);
    const resistances = highs.filter(x => x > price).sort((a, b) => a - b);
    return {
      price,
      support: supports[0] ?? null,
      resistance: resistances[0] ?? null,
      recentHigh: Math.max(...high.slice(-lookback)),
      recentLow: Math.min(...low.slice(-lookback))
    };
  }

  function detectBreakout(rows, levels) {
    if (!rows || rows.length < 5 || !levels || !levels.resistance) return null;
    const closes = rows.map(r => r.c);
    const last = closes[closes.length - 1];
    const prev = closes[closes.length - 2];
    const res = levels.resistance;

    if (prev <= res * 1.002 && last > res * 1.003) {
      return {
        type: "breakout_up",
        direction: "long",
        level: res,
        price: last,
        strength: ((last - res) / res) * 100
      };
    }
    return null;
  }

  async function scanSymbol(symbol) {
    try {
      const hist = await api(`/.netlify/functions/market?action=history&symbol=${encodeURIComponent(symbol)}&range=3mo&interval=1d`);
      const rows = hist.data?.rows || hist.data || [];
      if (!rows.length) return null;

      const levels = calcSupportResistance(rows);
      if (!levels) return null;

      const breakout = detectBreakout(rows, levels);
      if (!breakout) return null;
      if (breakout.strength < 0.15) return null;

      const entry = breakout.price;
      const stop = entry * (1 - state.settings.initialStopPct / 100);

      return {
        id: `${symbol}-${Date.now()}`,
        symbol,
        direction: "long",
        type: "كسر مقاومة",
        entrySuggested: entry,
        stopInitial: stop,
        resistance: levels.resistance,
        support: levels.support,
        strength: breakout.strength,
        time: new Date().toISOString(),
        note: `كسر المقاومة عند ${fmt(levels.resistance)}. وقف أولي ${state.settings.initialStopPct}%`
      };
    } catch (e) {
      console.warn("scan error", symbol, e);
      return null;
    }
  }

  async function runScan() {
    const out = $("asstSignals");
    if (!out) return;
    out.innerHTML = "<p class='small'>جارٍ فحص الإشارات...</p>";

    const results = [];
    for (const sym of state.settings.symbols) {
      const sig = await scanSymbol(sym);
      if (sig) results.push(sig);
    }

    state.lastSignals = results;
    save();
    renderSignals();
  }

  function openTradeFromSignal(signal, actualEntry) {
    const entry = Number(actualEntry);
    if (!(entry > 0)) {
      alert("أدخل سعر دخول صحيح");
      return;
    }

    const trade = {
      id: "T-" + Date.now(),
      symbol: signal.symbol,
      direction: "long",
      entry,
      initialStop: entry * (1 - state.settings.initialStopPct / 100),
      currentStop: entry * (1 - state.settings.initialStopPct / 100),
      highest: entry,
      trailActive: false,
      status: "OPEN",
      openedAt: new Date().toISOString(),
      signalNote: signal.note || ""
    };

    state.openTrades.push(trade);
    state.lastSignals = state.lastSignals.filter(s => s.id !== signal.id);
    save();
    renderAll();
  }

  function manualOpenTrade() {
    const symbol = ($("asstManualSymbol")?.value || "SPY").toUpperCase();
    const entry = Number($("asstManualEntry")?.value);
    if (!(entry > 0)) {
      alert("أدخل سعر دخول صحيح");
      return;
    }

    const trade = {
      id: "T-" + Date.now(),
      symbol,
      direction: "long",
      entry,
      initialStop: entry * (1 - state.settings.initialStopPct / 100),
      currentStop: entry * (1 - state.settings.initialStopPct / 100),
      highest: entry,
      trailActive: false,
      status: "OPEN",
      openedAt: new Date().toISOString(),
      signalNote: "دخول يدوي"
    };

    state.openTrades.push(trade);
    save();
    renderAll();
    if ($("asstManualEntry")) $("asstManualEntry").value = "";
  }

  async function updateOpenTrades() {
    if (!state.openTrades.length) return;

    for (const trade of state.openTrades) {
      try {
        const q = await api(`/.netlify/functions/market?action=quote&symbol=${encodeURIComponent(trade.symbol)}`);
        const price = q.data?.price ?? q.data?.c ?? null;
        if (!(price > 0)) continue;

        trade.lastPrice = price;
        trade.lastUpdate = new Date().toISOString();

        if (price > trade.highest) trade.highest = price;

        const profitPct = ((price - trade.entry) / trade.entry) * 100;

        if (!trade.trailActive && profitPct >= state.settings.trailActivatePct) {
          trade.trailActive = true;
        }

        if (trade.trailActive) {
          const trailStop = trade.highest * (1 - state.settings.trailDistancePct / 100);
          trade.currentStop = Math.max(trade.currentStop, trailStop);
        }

        if (price <= trade.currentStop) {
          trade.exitSignal = true;
          trade.exitReason = trade.trailActive ? "كسر الوقف المتحرك" : "كسر وقف الخسارة الأولي";
        } else {
          trade.exitSignal = false;
          trade.exitReason = null;
        }

        trade.profitPct = profitPct;
      } catch (e) {
        console.warn("update trade error", trade.symbol, e);
      }
    }
    save();
    renderOpenTrades();
  }

  function closeTrade(id, exitPrice) {
    const trade = state.openTrades.find(t => t.id === id);
    if (!trade) return;

    const exit = Number(exitPrice);
    if (!(exit > 0)) {
      alert("أدخل سعر إغلاق صحيح");
      return;
    }

    trade.exit = exit;
    trade.pnlPct = ((exit - trade.entry) / trade.entry) * 100;
    trade.status = "CLOSED";
    trade.closedAt = new Date().toISOString();

    state.openTrades = state.openTrades.filter(t => t.id !== id);
    state.closedTrades.unshift(trade);
    if (state.closedTrades.length > 50) state.closedTrades = state.closedTrades.slice(0, 50);
    save();
    renderAll();
  }

  function renderSignals() {
    const root = $("asstSignals");
    if (!root) return;

    if (!state.lastSignals.length) {
      root.innerHTML = "<p class='small'>لا توجد إشارات كسر مقاومة حالياً. اضغط «فحص الإشارات».</p>";
      return;
    }

    root.innerHTML = state.lastSignals.map(sig => `
      <div class="card" style="margin-bottom:12px">
        <div class="row"><span><b>${esc(sig.symbol)}</b> · ${esc(sig.type)}</span><span class="positive">${fmt(sig.strength, 2)}%</span></div>
        <div class="row"><span>سعر الدخول المقترح</span><b>${fmt(sig.entrySuggested)}</b></div>
        <div class="row"><span>وقف الخسارة الأولي (5%)</span><b class="negative">${fmt(sig.stopInitial)}</b></div>
        <div class="row"><span>المقاومة المكسورة</span><b>${fmt(sig.resistance)}</b></div>
        <p class="small">${esc(sig.note)}</p>
        <div class="fields" style="margin-top:10px">
          <div class="field">
            <label>سعر دخولك الفعلي</label>
            <input type="number" step="0.01" id="entry-${esc(sig.id)}" placeholder="${fmt(sig.entrySuggested)}">
          </div>
        </div>
        <button data-open="${esc(sig.id)}">تم الدخول — ابدأ المتابعة</button>
      </div>
    `).join("");

    root.querySelectorAll("[data-open]").forEach(btn => {
      btn.onclick = () => {
        const sig = state.lastSignals.find(s => s.id === btn.dataset.open);
        if (!sig) return;
        const input = $("entry-" + sig.id);
        const price = input?.value || sig.entrySuggested;
        openTradeFromSignal(sig, price);
      };
    });
  }

  function renderOpenTrades() {
    const root = $("asstOpenTrades");
    if (!root) return;

    if (!state.openTrades.length) {
      root.innerHTML = "<p class='small'>لا توجد صفقات مفتوحة حالياً.</p>";
      return;
    }

    root.innerHTML = state.openTrades.map(t => {
      const profitClass = (t.profitPct || 0) >= 0 ? "positive" : "negative";
      const trailStatus = t.trailActive
        ? `<span class="positive">مفعّل</span> · الوقف الحالي: <b>${fmt(t.currentStop)}</b>`
        : `<span class="muted">ينتظر ربح ${state.settings.trailActivatePct}%</span>`;

      const alertBox = t.exitSignal
        ? `<div class="notice" style="margin-top:10px;border-color:#ff7d86;background:#3a1a1a;color:#ffb4b8">
             <b>

             تنبيه متابعة:</b> ${esc(t.exitReason)}
           </div>`
        : "";
      const priceLine = t.lastPrice ? '<div class="row"><span>آخر سعر من المصدر</span><b>' + fmt(t.lastPrice) + '</b></div>' : "";
      return '<div class="card" style="margin-bottom:12px"><div class="row"><b>' + esc(t.symbol) + '</b><span class="' + profitClass + '">' + pct(t.profitPct) + '</span></div>' +
        '<div class="row"><span>الدخول / الوقف الأولي</span><b>' + fmt(t.entry) + ' / ' + fmt(t.initialStop) + '</b></div>' +
        '<div class="row"><span>حالة الوقف المتحرك</span><b>' + trailStatus + '</b></div>' + priceLine + alertBox +
        '<div class="field"><label>سعر الإغلاق الافتراضي بعد التحقق</label><input id="close-' + esc(t.id) + '" type="number" step="0.01" placeholder="أدخل سعر الإغلاق"></div>' +
        '<button class="secondary" data-close="' + esc(t.id) + '">إغلاق سجل المحاكاة</button></div>';
    }).join("");
    root.querySelectorAll("[data-close]").forEach(btn => { btn.onclick = () => closeTrade(btn.dataset.close, $("close-" + btn.dataset.close)?.value); });
  }
  function renderClosedTrades() {
    const root = $("asstClosedTrades"); if (!root) return;
    if (!state.closedTrades.length) { root.innerHTML = "<p class='small'>لا توجد سجلات مغلقة بعد.</p>"; return; }
    root.innerHTML = state.closedTrades.slice(0,10).map(t => '<div class="row"><span>' + esc(t.symbol) + ' · ' + new Date(t.closedAt).toLocaleString("ar-SA") + '</span><b class="' + ((t.pnlPct||0)>=0?"positive":"negative") + '">' + pct(t.pnlPct) + '</b></div>').join("");
  }
  function renderSettings() {
    const root = $("asstSettings"); if (!root) return;
    root.innerHTML = '<div class="row"><span>الرموز</span><b>' + esc(state.settings.symbols.join("، ")) + '</b></div><div class="row"><span>الوقف الأولي</span><b>' + fmt(state.settings.initialStopPct) + '%</b></div><div class="row"><span>تفعيل الوقف المتحرك بعد ربح</span><b>' + fmt(state.settings.trailActivatePct) + '%</b></div><div class="row"><span>مسافة الوقف المتحرك</span><b>' + fmt(state.settings.trailDistancePct) + '%</b></div><p class="small">متابعة تعليمية افتراضية فقط؛ لا يتم إرسال أوامر إلى وسيط.</p>';
  }
  function renderAll(){renderSignals();renderOpenTrades();renderClosedTrades();renderSettings();}
  function bind(){ $("asstScan")?.addEventListener("click",runScan); $("asstRefreshTrades")?.addEventListener("click",updateOpenTrades); $("asstManualOpen")?.addEventListener("click",manualOpenTrade); renderAll(); runScan(); setInterval(updateOpenTrades,CONFIG.pollIntervalMs); }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind,{once:true});else bind();
})();
