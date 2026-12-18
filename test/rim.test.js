import test from 'node:test';
import assert from 'node:assert/strict';
import {Drive,FIXED_STEP} from '../src/sim/physics.ts';
import {RB21} from '../src/sim/data.ts';
import {Circuit} from '../src/sim/circuit.ts';
import {setupCircuit} from '../src/sim/racing.ts';
import {readFileSync} from 'node:fs';

const near=(a,b)=>assert(Math.abs(a-b)<.015,a+' vs '+b);
test('In direct mode a calibrated rim keeps a fixed steering ratio at racing speed',()=>{
  const json=x=>JSON.parse(readFileSync(new URL('../src/tracks/'+x+'.json',import.meta.url)));
  const track=setupCircuit(new Circuit(json('16')),json('calendar')[15]);
  const angle=(speed,wheel)=>{
    const d=new Drive(track,RB21);d.speed=speed;d.assists.steer=false;
    for(let k=0;k<10;k++)d.step(FIXED_STEP,{wheel,steer:.2});
    return d.delta;
  };
  assert.equal(angle(12,true),angle(87,true));near(angle(87,true),.08);
  assert(angle(87,false)<angle(12,false));
});
