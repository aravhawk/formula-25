import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {GrandPrix,FlyingLap,STEP,setupCircuit} from '../src/racing.ts';
import {energyFlow,motorRequest,STORE,RECOVERY_LIMIT} from '../src/power-unit.ts';
import {captureGame,restoreGame} from '../src/checkpoint.ts';
import {control} from './driver.js';
import {setupFor,wetGrip} from '../src/setup.ts';
import {waterFilm} from '../src/surface.ts';
import {roadWheelAngle,HALF_TRACK,WHEELBASE,treadVelocity} from '../src/suspension.ts';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const event=json('calendar')[15],track=setupCircuit(new Circuit(json('16')),event);
const race=(options,laps=3)=>new GrandPrix(track,event,laps,'race',2,options);
function straight(speed,options,laps=1){
  const d=race(options,laps).player;
  Object.assign(d,{distance:300,offset:0,speed,heading:0});d.assists.steer=false;d.updateGear();
  return d;
}
function step(d,frames,inputs){
  for(let i=0;i<frames;i++)d.step(STEP,inputs);
  return d;
}

test('Front wheels share a turning centre with their own steering angles and tread speeds',()=>{
  for(const steer of [-.4,-.03,.03,.4]){
    const left=roadWheelAngle(steer,0),right=roadWheelAngle(steer,1);
    const centre=WHEELBASE/Math.tan(steer);
    assert(right>left);
    assert(Math.abs(WHEELBASE/Math.tan(left)-HALF_TRACK-centre)<1e-10);
    assert(Math.abs(WHEELBASE/Math.tan(right)+HALF_TRACK-centre)<1e-10);
  }
  const d=straight(0);
  assert(d.toggleReverse());
  step(d,168,{throttle:1,wheel:true,steer:1});
  assert(d.speed>2&&d.heading<0&&d.yawRate<0);
  assert.equal(d.suspension.steerAngle,.4);
  const inside=treadVelocity(d,d.delta,1),outside=treadVelocity(d,d.delta,0);
  assert(outside<inside&&inside<0);
  assert(d.suspension.rotation[0]>0);
});

test('The reference driver unwinds the heading error while backing away from either side',()=>{
  for(const side of [-1,1]){
    const game=race(),d=game.player;
    game.state='race';
    Object.assign(d,{distance:300,offset:0,heading:side*.55,speed:0});
    assert(d.toggleReverse());
    for(let i=0;i<3/STEP&&d.reverse;i++)d.step(STEP,control(game));
    assert(!d.reverse&&Math.abs(d.heading)<.25);
    assert(d.distance<298);
  }
});

test('Fuel load costs acceleration and burns in proportion to engine load',()=>{
  const light=straight(40),heavy=straight(40,{},event.laps),coast=straight(40);
  assert(heavy.fuel>95&&heavy.fuel<=109);
  const start=light.fuel;
  for(const d of [light,heavy])step(d,240,{throttle:1});
  step(coast,240,{});
  assert(light.speed>heavy.speed+1);
  assert(light.fuel<coast.fuel&&coast.fuel<start);
});

test('The tach follows both rear contact patches while the automatic shift map ignores a spinning wheel',()=>{
  const d=straight(23);
  const normal=d.engineRPM;
  d.tyres.spinning[0]=1;d.updateGear();
  assert.equal(d.engineRPM,normal);
  d.tyres.spinning[2]=.8;d.updateGear();
  assert(d.engineRPM>normal+2000&&d.gear===1);
  d.tyres.spinning.fill(0);d.tyres.locked[3]=1;d.updateGear();
  assert(d.engineRPM<normal*.55);
  d.tyres.locked[2]=1;d.updateGear();
  assert.equal(d.engineRPM,3900);
});

test('Short shifting out of a slow wet corner can beat holding first, but too tall a gear bogs down',()=>{
  const run=gear=>{
    const d=straight(17,{weather:'rain'});
    Object.assign(d,{gear,manual:true,throttle:1});
    d.assists.tc=0;d.updateGear();
    step(d,70,{throttle:1});
    return d;
  };
  const low=run(1),short=run(3),tall=run(8);
  assert(low.wheelspin>.4&&short.wheelspin<.2);
  assert(short.speed>low.speed+.6&&short.speed>tall.speed+1);
  const spin=low.wheelspin;
  low.step(STEP,{});
  assert(low.wheelspin>spin*.5);
  step(low,36,{});
  assert(low.wheelspin<.01);
});
test('Wing trim trades straight line speed for cornering load',()=>{
  const speed=straight(70,{wing:'speed'}),grip=straight(70,{wing:'grip'});
  for(const d of [speed,grip])step(d,240,{throttle:1});
  assert(speed.speed>grip.speed+1);
  const lateral=wing=>{
    const d=straight(70,{wing});
    for(let i=0;i<65;i++){d.step(STEP,{steer:.52,throttle:.4});d.offset=0;d.distance=300;}
    return d.lateralG;
  };
  assert(lateral('grip')>lateral('speed')+.25);
});
test('A sustained lockup heats and scars the loaded wheels until service',()=>{
  const lock=straight(60),clean=straight(60);
  lock.assists.abs=false;
  for(const d of [lock,clean])step(d,180,{brake:1});
  assert(lock.tyres.flat[0]>.05&&lock.tyres.wear[0]>clean.tyres.wear[0]);
  assert(lock.tyres.temp[0]>clean.tyres.temp[0]);
  assert(clean.tyres.disc[0]>clean.tyres.disc[2]);
  const disc=lock.tyres.disc[0];lock.tyres.reset('INTER');
  assert(lock.tyres.wear.every(v=>!v)&&lock.tyres.flat.every(v=>!v));
  assert.equal(lock.tyres.disc[0],disc);
});
test('Brake migration shifts brake demand between the two axles',()=>{
  const rear=straight(60,{bias:56}),front=straight(60,{bias:65});
  for(const d of [rear,front])step(d,9,{brake:.32});
  assert(front.fx[0]<rear.fx[0]&&front.fx[3]>rear.fx[3]);
});
test('The hybrid system cannot deploy or recover more than its lap budgets',()=>{
  const d=straight(70);
  d.throttle=1;d.shiftCut=0;
  for(let i=0;i<5000;i++)energyFlow(d,STEP,motorRequest(d,STEP,true),540);
  assert(d.energy<1e-9&&Math.abs(d.deployed-STORE)<1e-7);
  d.braking=1;d.throttle=0;
  for(let i=0;i<2600;i++)energyFlow(d,STEP,0,-200);
  assert.equal(d.harvested,RECOVERY_LIMIT);assert(Math.abs(d.energy-.5)<1e-7);
  d.throttle=1;d.braking=0;energyFlow(d,STEP,motorRequest(d,STEP,true),540);assert(!d.boost);
  d.deployed=0;d.harvested=0;energyFlow(d,STEP,motorRequest(d,STEP,true),540);assert(d.boost);
  d.throttle=0;d.braking=1;
  energyFlow(d,STEP,0,-20);assert(Math.abs(d.harvestKW-16.6)<1e-8);
  energyFlow(d,STEP,0,0);assert.equal(d.harvestKW,0);
});
test('Locked rear wheels cannot send power back to the battery',()=>{
  const d=straight(37,{bias:56});
  d.energy=.2;d.assists.abs=false;
  step(d,18,{brake:1});
  assert(d.tyres.locked[2]>.999&&d.tyres.locked[3]>.999);
  assert.equal(d.harvestKW,0);
  const stored=d.energy;
  step(d,12,{brake:1});assert.equal(d.energy,stored);
});
test('Tyres match standing water, a wet pit stop waives the dry compound rule, and DRS stays closed',()=>{
  assert(wetGrip('SOFT',.9,80)<wetGrip('SOFT',.9,25));
  assert(wetGrip('INTER',.88,74)<wetGrip('WET',.88,74));
  assert.deepEqual(setupFor({weather:'snow',wing:'bad',tyre:'',bias:2}),setupFor({}));
  for(const [weather,tyre] of [['damp','INTER'],['rain','WET']]){
    const g=race({weather},event.laps),d=g.player;
    assert(g.players.every(c=>c.tyre===tyre));assert(g.classification().every(c=>c.penalty===0));
    d.completed=2;d.distance=track.length*2+track.zones[0][0]+5;d.speed=68;g.ai[0].distance=d.distance+22;
    g.decide();assert.equal(g.drsReady,false);
  }
  assert(race({},event.laps).classification().every(c=>c.penalty===30));
});
test('Braking and wet-weather car control have distinct stopping distances',()=>{
  function stop(options){
    const d=straight(72,options);
    for(let i=0;i<900&&d.speed>.5;i++)d.step(STEP,{brake:1});
    assert(d.speed<.5);return d.distance-300;
  }
  assert(stop({weather:'rain'})>stop({})*1.24);
  assert(stop({weather:'rain',tyre:'MEDIUM'})>stop({weather:'rain'})*1.35);
});
test('The puddle pattern repeats across laps, preserves mean water depth and loads each wheel separately',()=>{
  for(const depth of [.39,.88]){
    let sum=0,min=1,max=0;
    for(let i=0;i<5000;i++){
      const [x,,z]=track.position(track.length*i/5000,.81);
      const film=waterFilm(x,z,depth);
      sum+=film;min=Math.min(film,min);max=Math.max(film,max);
      assert.equal(waterFilm(x,z,0),0);
    }
    assert(Math.abs(sum/5000-depth)<.009);assert(min<depth*.94&&max>depth*1.08);
  }
  const d=straight(70,{weather:'rain',tyre:'MEDIUM'});
  d.offset=3.5;
  let split=false;
  for(let s=300;s<=360;s++){
    d.distance=s;d.tyres.update(d,0);
    const first=Array.from(d.tyres.coefficient);
    d.distance+=track.length;d.tyres.update(d,0);
    assert(first.every((v,i)=>Math.abs(v-d.tyres.coefficient[i])<1e-9));
    if(Math.abs(first[0]-first[1])>.04)split=true;
  }
  assert(split);
});
test('Rain, brake wear and deployment round-trip exactly and earlier saves retain wear',()=>{
  const fresh=()=>race({weather:'damp',wing:'speed',bias:56});
  const a=fresh();a.state='race';
  for(let i=0;i<620;i++)a.tick(STEP,{throttle:1,boost:true});
  const b=fresh();restoreGame(b,structuredClone(captureGame(a)));
  for(const g of [a,b])for(let i=0;i<130;i++)g.tick(STEP,{brake:.4});
  assert.deepEqual(captureGame(a),captureGame(b));
  const earlier=structuredClone(captureGame(a)),player=earlier.cars.find(c=>c.id==='YOU');
  delete player.tyres.wear;delete player.tyres.flat;delete player.tyres.disc;
  const restored=fresh();restoreGame(restored,earlier);
  assert(restored.player.tyres.wear.every(x=>x===a.player.wear));
  restored.tick(STEP,{});assert(Number.isFinite(restored.player.speed));
});
test('A wet flying lap is slower than the equivalent dry lap and the reference driver stays on track',()=>{
  const results=['dry','damp','rain'].map(weather=>{
    const g=new FlyingLap(track,event,{weather});
    for(let i=0;i<18000&&g.state!=='finished';i++)g.tick(STEP,control(g));
    assert.equal(g.state,'finished');assert.equal(g.player.contacts,0);
    return g.player.lapTimes[0];
  });
  assert(results[2]>results[1]&&results[1]>results[0]);
});

test('Releasing the brakes in reverse stops heating the discs after a forward stop',()=>{
  const d=straight(8);
  step(d,120,{brake:1});
  assert.equal(d.speed,0);
  assert(d.fx.every(f=>f<0));
  assert(d.toggleReverse());
  step(d,240,{throttle:1});
  assert.equal(d.braking,0);
  assert.equal(d.speed,5);
  const hot=d.tyres.disc.slice();
  step(d,120,{throttle:1});
  assert(d.tyres.disc.every((temp,i)=>temp<hot[i]));
  step(d,6,{brake:1});
  assert(d.fx.every(f=>f<0));
});
