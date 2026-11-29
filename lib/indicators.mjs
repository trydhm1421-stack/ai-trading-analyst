export const isNum = (x) => typeof x === "number" && Number.isFinite(x);
export function sma(values, period) {
  if (!Number.isInteger(period) || period < 1) throw new Error("period must be a positive integer");
  const out = Array(values.length).fill(null); let sum = 0;
  for (let i = 0; i < values.length; i++) { sum += values[i]; if (i >= period) sum -= values[i - period]; if (i >= period - 1) out[i] = sum / period; }
  return out;
}
export function ema(values, period) {
  if (!Number.isInteger(period) || period < 1) throw new Error("period must be a positive integer");
  const out = Array(values.length).fill(null), k = 2 / (period + 1); let prev = null;
  for (let i = 0; i < values.length; i++) { if (i < period - 1) continue; if (prev === null) prev = values.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period; else prev = values[i] * k + prev * (1 - k); out[i] = prev; }
  return out;
}
export function rsi(values, period = 14) {
  const out = Array(values.length).fill(null); if (values.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) { const d = values[i] - values[i - 1]; if (d >= 0) gain += d; else loss -= d; }
  gain /= period; loss /= period; out[period] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) { const d = values[i] - values[i - 1]; gain = (gain * (period - 1) + Math.max(d, 0)) / period; loss = (loss * (period - 1) + Math.max(-d, 0)) / period; out[i] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss); }
  return out;
}
export function macd(values, fast = 12, slow = 26, signal = 9) {
  const ef = ema(values, fast), es = ema(values, slow), line = values.map((_, i) => ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null);
  const first = line.findIndex(x => x !== null), sig = Array(values.length).fill(null);
  if (first >= 0) { const sub = ema(line.slice(first), signal); sub.forEach((v, i) => sig[first + i] = v); }
  return { line, signal: sig, hist: line.map((v, i) => v !== null && sig[i] !== null ? v - sig[i] : null) };
}
export function atr(high, low, close, period = 14) {
  const n = close.length, tr = Array(n).fill(null), out = Array(n).fill(null);
  for (let i = 0; i < n; i++) tr[i] = i === 0 ? high[i] - low[i] : Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1]));
  if (n <= period) return out;
  let a = tr.slice(1, period + 1).reduce((x, y) => x + y, 0) / period; out[period] = a;
  for (let i = period + 1; i < n; i++) out[i] = a = (a * (period - 1) + tr[i]) / period;
  return out;
}
export function returns(values) { return values.slice(1).map((v, i) => values[i] ? v / values[i] - 1 : null); }
export const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
export function stdev(a) { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); }
export function realizedVol(closes, period = 20) { if (closes.length < period + 1) return null; const r = returns(closes.slice(-(period + 1))).map(x => Math.log(1 + x)).filter(isNum); const sd = stdev(r); return sd === null ? null : sd * Math.sqrt(252) * 100; }
export function correlation(a, b) {
  const n = Math.min(a.length, b.length); if (n < 5) return null;
  const x = a.slice(-n), y = b.slice(-n), mx = mean(x), my = mean(y); let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) { xy += (x[i]-mx)*(y[i]-my); xx += (x[i]-mx)**2; yy += (y[i]-my)**2; }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null;
}
export function percentileRank(arr, value) { return arr.length ? arr.filter(x => x < value).length / arr.length * 100 : null; }
export function median(arr) { if (!arr.length) return null; const s = [...arr].sort((a,b)=>a-b), m = Math.floor(s.length/2); return s.length % 2 ? s[m] : (s[m-1]+s[m])/2; }
export function supportResistance(high, low, close, { lookback=120, w=3 }={}) {
  const n = close.length; if (n < Math.max(2*w+1, 3)) return null;
  const start = Math.max(w, n-lookback), highs=[], lows=[];
  for (let i=start; i<n-w; i++) { let h=true,l=true; for(let j=i-w;j<=i+w;j++) if(j!==i){ if(high[j]>=high[i])h=false; if(low[j]<=low[i])l=false; } if(h)highs.push(high[i]); if(l)lows.push(low[i]); }
  const price=close[n-1], supports=lows.filter(x=>x<price).sort((a,b)=>b-a), resistances=highs.filter(x=>x>price).sort((a,b)=>a-b);
  const ph=high[n-2],pl=low[n-2],pc=close[n-2],pivot=(ph+pl+pc)/3;
  return {support:supports[0]??null,support2:supports[1]??null,resistance:resistances[0]??null,resistance2:resistances[1]??null,pivot,r1:2*pivot-pl,s1:2*pivot-ph,recentHigh:Math.max(...high.slice(-lookback)),recentLow:Math.min(...low.slice(-lookback))};
}
export function slopePct(values, period=10) {
  const v=values.slice(-period); if(v.length<period || v.some(x=>!isNum(x)))return null;
  const n=v.length,xm=(n-1)/2,ym=mean(v);let num=0,den=0;
  for(let i=0;i<n;i++){num+=(i-xm)*(v[i]-ym);den+=(i-xm)**2;}
  return den && v[n-1] ? num/den/v[n-1]*100 : null;
}
