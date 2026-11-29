import test from "node:test";
import assert from "node:assert/strict";
import {sma,ema,rsi,macd,atr,realizedVol,correlation,supportResistance} from "../lib/indicators.mjs";

test("SMA produces null warmup and correct rolling average",()=>{assert.deepEqual(sma([1,2,3,4],3),[null,null,2,3]);});
test("EMA initializes from first period average",()=>{const x=ema([1,2,3,4],3);assert.equal(x[2],2);assert.ok(x[3]>2);});
test("RSI returns 100 for monotonic gains",()=>{assert.equal(rsi(Array.from({length:16},(_,i)=>i+1),14).at(-1),100);});
test("MACD output arrays align with input",()=>{const m=macd(Array.from({length:60},(_,i)=>100+i));assert.equal(m.line.length,60);assert.equal(m.hist.length,60);});
test("ATR calculates after warmup",()=>{const h=[11,12,13,14],l=[9,10,11,12],c=[10,11,12,13];assert.equal(atr(h,l,c,2)[2],2);});
test("realized volatility is null with insufficient observations",()=>{assert.equal(realizedVol([1,2,3],20),null);});
test("correlation identifies identical series",()=>{assert.equal(correlation([1,2,3,4,5],[2,4,6,8,10]),1);});
test("support resistance handles insufficient history",()=>{assert.equal(supportResistance([1],[0],[.5]),null);});

test("RSI returns 50 for a completely flat series",()=>{assert.equal(rsi(Array(20).fill(100),14).at(-1),50);});
test("RSI returns 100 for monotonic gains",()=>{assert.equal(rsi(Array.from({length:20},(_,i)=>100+i),14).at(-1),100);});
test("support resistance does not throw on short history",()=>{assert.equal(supportResistance([1,2],[0,1],[.5,1.5]),null);});
