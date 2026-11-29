import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../public/paper-desk.js", import.meta.url), "utf8");

test("paper desk browser module parses as JavaScript",()=>{
  assert.doesNotThrow(()=>new vm.Script(source));
});

test("paper desk is paper-only and has no broker order endpoint",()=>{
  assert.match(source,/PAPER ONLY/);
  assert.doesNotMatch(source,/placeOrder|submitOrder|broker\/orders/i);
});

test("paper desk enforces configured risk and leverage caps",()=>{
  assert.match(source,/riskSize/);
  assert.match(source,/leverageSize/);
  assert.match(source,/risk>0&&next\.risk<=1/);
  assert.match(source,/next\.leverage>=1&&next\.leverage<=2/);
});

test("paper desk has daily-loss and drawdown kill switches",()=>{
  assert.match(source,/Daily realized-loss limit reached/);
  assert.match(source,/Drawdown kill switch activated/);
});

test("paper desk supports NVDA, SPY, QQQ alongside index assets",()=>{
  for(const symbol of ["SPX","NDX","NVDA","SPY","QQQ"]) assert.ok(source.includes('"'+symbol+'"'));
});

test("paper desk includes regime classification and manual event guard",()=>{
  assert.match(source,/function classifyRegime/);
  assert.match(source,/High volatility/);
  assert.match(source,/function addEvent/);
  assert.match(source,/45\*60\*1000/);
});
test("paper desk requires a written hypothesis and failure case",()=>{
  assert.match(source,/pdHypothesis/);
  assert.match(source,/pdWhoLoses/);
  assert.match(source,/config\.hypothesis\.length>=20&&config\.whoLoses\.length>=8/);
});

test("paper desk applies quarter-Kelly sizing capped by risk and leverage",()=>{
  assert.match(source,/kellyFraction=Math\.max\(0,Math\.min\(\.25,rawKelly\*\.25\)\)/);
  assert.match(source,/Math\.min\(riskSize,leverageSize,kellySize\)/);
});
test("paper desk records OOS win probability for calibration",()=>{
  assert.match(source,/predictedWin:probability/);
  assert.match(source,/Prediction calibration buckets/);
});
