import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.js';
import {brakingCue,proximity,distanceBoards,guideSpeed,lineSpan} from '../src/race-guide.js';

test('The guide follows a diagonal line up a bank and through a yaw wrap',()=>{
  const a={x:0,z:0,y:1,nx:1,nz:0,line:-1,bank:.05};
  const b={...a,z:-6,y:2,line:1};
  const arrow=lineSpan(a,b);
  assert.equal(arrow.yaw,Math.atan2(2,6));
  assert(Math.abs(arrow.pitch-Math.atan2(.9,Math.hypot(6,2)))<1e-8);
  const reverse=lineSpan(b,a);
  assert(Math.abs(arrow.yaw-reverse.yaw-Math.PI)<1e-8);
  assert.equal(reverse.pitch,-arrow.pitch);
});

test('Wear, wing damage and dirty air lower the indicated corner speed without calling for a lift on the straight',()=>{
  const g={state:'race',player:{distance:0,speed:60},track:{curvatureAt:s=>s>=100?.025:0},
    pace:s=>Math.max(30,Math.min(80,80-.5*s))};
  const clean=brakingCue(g);
  for(const penalty of [{damage:.75},{tow:1},{wear:.65}]){
    g.player={distance:0,speed:60,...penalty};
    assert.equal(guideSpeed(g,-30),80);
    assert(guideSpeed(g,100)<30);
    assert(brakingCue(g).kmh<clean.kmh);
    assert(brakingCue(g).distance<=clean.distance);
  }
});

test('Braking boards count down to the first turn of a chicane, including the right-left at Monza',()=>{
  for(let round=1;round<=24;round++){
    const source=new URL('../public/season/'+String(round).padStart(2,'0')+'.json',import.meta.url);
    const track=new Circuit(JSON.parse(readFileSync(source)));
    const signs=distanceBoards(track);
    assert(signs.length>=6);
    for(const sign of signs){
      assert(sign.at>=0&&sign.at<track.length);
      if(sign.metres===50)continue;
      const next=signs.find(b=>b.side===sign.side&&b.metres===sign.metres-50&&
        Math.abs((b.at-sign.at+track.length)%track.length-50)<.001);
      assert(next,'missing '+(sign.metres-50)+' at round '+round);
    }
    if(round===16){
      assert.deepEqual(signs.slice(0,4).map(b=>b.metres),[200,150,100,50]);
      assert(signs[0].at>600&&signs[0].at<700&&signs[0].side===-1);
    }
  }
});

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
