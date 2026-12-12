import test from 'node:test';
import assert from 'node:assert/strict';
import {brakingCue,proximity} from '../src/race-guide.js';

test('Traffic wraps over the line and an overlap outranks a closing car',()=>{
  const game={state:'race',track:{length:5000},player:{distance:2,offset:0,speed:45},
    ai:[{distance:4999,offset:-2,speed:40},{distance:-8,offset:-3,speed:50},
        {distance:-6,offset:3,speed:52}]};
  assert.deepEqual(proximity(game),[2,1]);
  game.ai[0].pit={};
  game.ai[2].speed=40;
  assert.deepEqual(proximity(game),[1,0]);
});
test('Braking prompts count down and clear once the apex speed is reached',()=>{
  const game={state:'race',player:{distance:0,speed:60},pace:s=>Math.max(30,80-.5*s)};
  assert.deepEqual(brakingCue(game),{distance:30,kmh:108});
  game.player.distance=35;
  assert.equal(brakingCue(game).distance,0);
  game.player.speed=30;
  assert.equal(brakingCue(game),null);
  game.player.speed=70;
  game.player.pit={};
  assert.equal(brakingCue(game),null);
});
