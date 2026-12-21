import test from 'node:test';
import assert from 'node:assert/strict';
import { TouchDrill, profile, isController } from '../src/touchtuning.js';
import { TUNING, evaluatePunch } from '../src/hitdetect.js';
test('six prompted forward strokes use the weaker hand median and ignore spikes', () => {
  const d = new TouchDrill(); let result;
  for (const [i,v] of [1,3,1,3,8,3].entries()) {
    assert.equal(d.hand, i%2?'R':'L');
    for (let j=0;j<20;j++) d.sample(1/72,0,0);
    d.sample(1/72,v,v); result=d.sample(1/72,-1,1);
    if (i<5) assert.equal(result,undefined);
  }
  assert.equal(result.minSpeed,0.65);
  const pos={x:0,y:0,z:0}, target={pos,hand:'L',kind:'jab'}, glove={pos,hand:'L',vel:{x:0,y:0,z:-1}};
  assert.equal(evaluatePunch(target,glove,result).hit,true);
  assert.equal(evaluatePunch(target,glove).hit,false);
});
test('unarmed swings, tracking loss, return motion and noise do not count', () => {
  const d=new TouchDrill(); d.sample(0.02,2,2);
  for(let i=0;i<20;i++) d.sample(0.02,0,0);
  d.sample(0.02,-2,2); d.sample(0.02,1,1); d.sample(0,0,0); d.sample(0.02,0,0);
  assert.deepEqual(d.peaks,[]);
});
test('stored values are bounded and optical hands never use controller tuning', () => {
  for(const v of [null,'','bad',0,2]) assert.equal(profile(v),TUNING);
  const s={gamepad:{},targetRayMode:'tracked-pointer'};
  assert.equal(isController(s),true); assert.equal(isController({...s,hand:{}}),false);
  assert.equal(profile('0.8').minSpeed,0.8);
});
