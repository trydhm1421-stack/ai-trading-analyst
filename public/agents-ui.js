/* نظام الوكلاء الستة — الحارثي
   SCOUT / ANALYST / SKEPTIC / RISK / EXECUTOR / LOGGER
   وقف 10% + متحرك 5% — تعليمي فقط
*/
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const fmt = (n,d=2) => n==null || !Number.isFinite(Number(n)) ? "—" : Number(n).toLocaleString("en-US",{maximumFractionDigits:d});

  async function loadAgents() {
    try {
      const r = await fetch("/.netlify/functions/agents?action=status");
      const j = await r.json();
      if (j.ok) {
        const root = $("asstSettings");
        if (root) {
          root.innerHTML = `<div class="row"><span>الوكلاء</span><b>${j.agents.join(" · ")}</b></div>
            <div class="row"><span>وقف الخسارة</span><b>${(j.settings.stopPct*100).toFixed(0)}%</b></div>
            <div class="row"><span>تفعيل المتحرك بعد</span><b>${(j.settings.trailActivate*100).toFixed(0)}%</b></div>
            <div class="row"><span>مسافة المتحرك</span><b>${(j.settings.trailDist*100).toFixed(0)}%</b></div>
            <p class="small">${j.notice || ""}</p>`;
        }
      }
    } catch(e) {}
  }

  async function scanAgents() {
    const out = $("asstSignals");
    if (!out) return;
    out.innerHTML = "<p class='small'>جارٍ فحص الوكلاء...</p>";
    try {
      const r = await fetch("/.netlify/functions/agents?action=scan&symbol=SPY");
      const j = await r.json();
      if (j.ok && j.alerts?.length) {
        out.innerHTML = j.alerts.map(a => `<div class="card"><div class="row"><b>${a.agent}</b><span>${a.symbol}</span></div><p>${a.message}</p><div class="small">${new Date(a.time).toLocaleString("ar-SA")}</div></div>`).join("");
      } else {
        out.innerHTML = "<p class='small'>لا توجد إشارات حالياً.</p>";
      }
    } catch(e) {
      out.innerHTML = "<p class='small'>تعذر الفحص: " + e.message + "</p>";
    }
  }

  function bind() {
    $("asstScan")?.addEventListener("click", scanAgents);
    loadAgents();
    // تحديث تلقائي للخيارات كل 20 ثانية عند التبويب
    let optTimer = null;
    const obs = new MutationObserver(() => {
      const tab = document.querySelector("[data-tab='options'].active");
      if (tab && !optTimer) {
        optTimer = setInterval(() => {
          const btn = $("loadOptions");
          if (btn) btn.click();
        }, 20000);
      } else if (!tab && optTimer) {
        clearInterval(optTimer);
        optTimer = null;
      }
    });
    obs.observe(document.body, {attributes:true, subtree:true, attributeFilter:["class"]});
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
