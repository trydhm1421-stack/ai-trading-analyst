import test from "node:test";
import assert from "node:assert/strict";
import {SYMBOLS} from "../netlify/functions/_lib/providers.mjs";

test("paper desk market universe has Yahoo Finance mappings",()=>{
  assert.equal(SYMBOLS.SPX.symbol,"^GSPC");
  assert.equal(SYMBOLS.NDX.symbol,"^NDX");
  assert.equal(SYMBOLS.VIX.symbol,"^VIX");
  assert.equal(SYMBOLS.NVDA.symbol,"NVDA");
  assert.equal(SYMBOLS.SPY.symbol,"SPY");
  assert.equal(SYMBOLS.QQQ.symbol,"QQQ");
});

test("all paper desk assets include display names and Arabic labels",()=>{
  for(const key of ["SPX","NDX","VIX","NVDA","SPY","QQQ"]){
    assert.ok(SYMBOLS[key]?.name, key+" should have a provider display name");
    assert.ok(SYMBOLS[key]?.ar, key+" should have an Arabic display label");
  }
});
