import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/sim/circuit.ts';
import {GrandPrix,setupCircuit} from '../src/sim/racing.ts';
import {rivalRide} from '../src/sim/suspension.ts';
const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event);

test('Rival suspension separates brake dive from contact height and steers the inside wheel further',()=>{
  const f={curvature:.025},car={speed:31,distance:53,offset:0,pitchLoad:0};
  const pose=()=>rivalRide(track,car,f,{contacts:[],steer:[]});
  const free=pose();
  assert(free.steer[1]>free.steer[0]&&free.steer[0]>0);
  assert(free.roll>0);
  car.pitchLoad=-3;
  const braking=pose();
  assert(braking.pitch<free.pitch-.01);
  assert.deepEqual(braking.contacts,free.contacts);
  car.offset=track.width-.25;
  const kerb=pose();
  assert(kerb.contacts[1]>.04&&kerb.contacts[3]>.04);
  assert(kerb.contacts[0]<.004&&kerb.contacts[2]<.004);
  assert(kerb.roll>free.roll);
  car.offset=0;car.bodyYaw=.15;f.curvature=0;
  assert.deepEqual(pose().steer,[0,0]);
});
