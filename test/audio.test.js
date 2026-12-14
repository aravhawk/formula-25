import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CYCLE_HZ,pressureWave} from '../src/exhaust.ts';
import {normalizeLevels,levels,gainFor,saveLevels} from '../src/levels.ts';
import {soundCheck} from '../src/mixer.ts';
import {Circuit} from '../src/circuit.ts';
import {setupCircuit} from '../src/racing.ts';
import {passingCars} from '../src/audio.ts';

function amplitude(samples,hz,rate){
  let x=0,y=0;
  for(let i=0;i<samples.length;i++){
    const a=i*2*Math.PI*hz/rate;
    x+=Math.cos(a)*samples[i];y+=Math.sin(a)*samples[i];
  }
  return 2*Math.hypot(x,y)/samples.length;
}

test('Firing order stays in tune at common audio sample rates with no DC or loop discontinuity',()=>{
  for(const rate of [24000,44100,48000,96000]){
    const exhaust=pressureWave(rate),intake=pressureWave(rate,true);
    for(const wave of [exhaust,intake]){
      const average=wave.reduce((s,v)=>s+v,0)/wave.length;
      const rms=Math.sqrt(wave.reduce((s,v)=>s+v*v,0)/wave.length);
      assert(Math.abs(average)<1e-6);assert(rms>.40&&rms<.42);
      assert(Math.abs(wave[0]-wave.at(-1))<.05);
      assert(amplitude(wave,6*CYCLE_HZ,rate)>.22);
    }
    assert(amplitude(intake,3*CYCLE_HZ,rate)>amplitude(exhaust,3*CYCLE_HZ,rate));
    // Successive banks are similar in pitch but individual firings differ.
    const offset=Math.round(rate/CYCLE_HZ);
    assert(exhaust.some((v,i)=>i>offset&&Math.abs(v-exhaust[i-offset])>.4));
  }
});

test('Audio channel levels stay independent, survive partial preferences and allow true silence',()=>{
  assert.deepEqual(normalizeLevels({master:190,traffic:-1,surface:54,engine:NaN,unknown:1}),
    {master:100,traffic:0,surface:55,engine:100,menu:100});
  const initial={...levels};
  try{
    saveLevels({engine:0,traffic:50});
    assert.equal(gainFor('engine'),0);assert.equal(gainFor('menu'),1);
    assert(gainFor('traffic')>.3&&gainFor('traffic')<.5);
    saveLevels(null);assert(Object.values(levels).every(v=>v===100));
  }finally{saveLevels(initial);}
});

test('The garage sound check uses the selected lap trace and moves a rival past the driver',()=>{
  const json=x=>JSON.parse(readFileSync(new URL('../public/season/'+x+'.json',import.meta.url)));
  const events=json('calendar');
  for(const event of events){
    const track=setupCircuit(new Circuit(json(String(event.round).padStart(2,'0'))),event);
    const demo=soundCheck(track,.39),start=demo(0);
    const d=start.player;
    assert.equal(d.speed,track.telemetrySpeed[0]/3.6);
    assert(start.ai[0].distance>d.distance);
    let first=Infinity,closest=Infinity;
    for(let i=0;i<240;i++){
      const g=demo(i/30),car=passingCars(g,d)[0];
      if(i===0)first=car.range;
      closest=Math.min(closest,car.range);
      assert(car.pan<0&&Number.isFinite(car.pitch));assert(d.engineRPM>=3900&&d.engineRPM<=13350);
    }
    assert(closest<first/5);assert(start.ai[0].distance<d.distance);
  }
});
