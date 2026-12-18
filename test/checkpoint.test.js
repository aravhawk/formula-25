import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GrandPrix,FlyingLap,setupCircuit,STEP} from '../src/sim/racing.ts';
import {Circuit} from '../src/sim/circuit.ts';
import {captureGame,restoreGame} from '../src/sim/checkpoint.ts';

const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event);
const drive={throttle:.85,steer:.06,boost:true};

test('A grid save keeps the slot, fitted tyres and unmeasured telemetry through lights out',()=>{
  // Version 1 saves omit readings that have not been sampled. Emitting
  // empty class fields for them would change the structured clone.
  for(const slot of [0,9,19]){
    const race=()=>new GrandPrix(track,event,3,'race',slot,{weather:'clearing',tyre:'WET'});
    const g=race(),snapshot=structuredClone(captureGame(g)),restored=race();
    assert.equal(snapshot.cars[slot].id,g.player.id);
    assert.equal(snapshot.cars[slot].state.tyre,'WET');
    assert(!Object.hasOwn(snapshot.race,'intervalAhead'));
    assert(!Object.hasOwn(snapshot.race,'drsIn'));
    for(const {state} of snapshot.cars){
      assert(!Object.hasOwn(state,'oldDistance'));
      assert(!Object.hasOwn(state,'oldOffset'));
    }
    restoreGame(restored,snapshot);
    assert.equal(restored.players[slot],restored.player);
    assert(!restored.ai.includes(restored.player));
    for(let i=0;i<720;i++){g.tick(STEP,drive);restored.tick(STEP,drive);}
    assert.equal(restored.state,'race');
    assert(restored.players.every(car=>Number.isFinite(car.oldDistance)&&Number.isFinite(car.oldOffset)));
    assert.deepEqual(captureGame(restored),captureGame(g));
  }
});

test('Recovery of all 20 cars gives identical subsequent physics, timing and race order',async()=>{
  const game=new GrandPrix(track,event,3,'race',2);
  for(let i=0;i<1371;i++)game.tick(STEP,drive);
  const data={game:structuredClone(captureGame(game))};
  const restored=new GrandPrix(track,event,3,'race',2);
  restoreGame(restored,data.game);
  assert.deepEqual(captureGame(restored),captureGame(game));
  for(let i=0;i<600;i++){game.tick(STEP,drive);restored.tick(STEP,drive);}
  assert.deepEqual(captureGame(restored),captureGame(game));
  assert(restored.order.includes(restored.player));
});

test('Pit service resumes on the same tick and issues its compound once',()=>{
  const game=new GrandPrix(track,event,3);game.state='race';
  game.player.distance=track.length-250;game.player.speed=21;game.requestPit();
  for(let i=0;i<8000&&!(game.player.pit?.hold>.1);i++)game.tick(STEP);
  assert(game.player.pit.hold>.1);
  const resumed=new GrandPrix(track,event,3);restoreGame(resumed,structuredClone(captureGame(game)));
  for(let i=0;i<360;i++){game.tick(STEP);resumed.tick(STEP);}
  assert.equal(resumed.player.stops,1);assert.deepEqual(captureGame(resumed),captureGame(game));
});
