import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/sim/circuit.ts';
import {setupCircuit} from '../src/sim/racing.ts';
import {PORTAL_IN,PORTAL_OUT,shelter,surfaceWater} from '../src/sim/surface.ts';

const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const events=json('calendar');
const circuit=e=>setupCircuit(new Circuit(json(String(e.round).padStart(2,'0'))),e);

test('Monaco has a gradual change of surface water at both portals on every lap',()=>{
  const track=circuit(events[7]),L=track.length,water=.88;
  for(const lap of [-1,0,2]){
    const start=(lap+PORTAL_IN)*L,end=(lap+PORTAL_OUT)*L;
    assert.equal(shelter(track,start-1),0);
    assert(Math.abs(shelter(track,start+8)-.5)<1e-9);
    const inside=surfaceWater(track,start+22,water);
    assert(inside>0&&inside<water*.2);
    assert.equal(surfaceWater(track,end-24,water),inside);
    assert(Math.abs(shelter(track,end-8)-.5)<1e-9);
    assert.equal(surfaceWater(track,end+1,water),water);
    assert.equal(surfaceWater(track,end-5,0),0);
  }
  const other=circuit(events[0]);
  assert.equal(surfaceWater(other,other.length*.45,water),water);
});
