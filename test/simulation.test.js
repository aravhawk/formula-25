import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {setupCircuit,FlyingLap,STEP} from '../src/racing.ts';
import {presets,assistsFor} from '../src/driving.ts';
import {clamp,mod} from '../src/data.ts';
import {lineCurvature} from '../src/pace.ts';
import {wrap} from '../src/physics.ts';
import {control} from './driver.js';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const events=json('calendar');
const circuit=e=>setupCircuit(new Circuit(json(String(e.round).padStart(2,'0'))),e);

// Test operator for a calibrated rim at 60 Hz. Follow the tangent of
// the driving line, which may run diagonally across the track centre.
// Only the three axes, shift paddles and two deployment buttons are used.
function driver(g){
  const d=g.player,t=g.track,curve=lineCurvature(t),wet=g.water?.69:1;
  const thresholds=[0,102,126,157,194,232,267,307,400];
  let pedal=0,pressure=1,nextShift=0;
  return ()=>{
    const ref=control(g,{skill:.97,preview:.36,speedLook:.38,brakeGain:4});
    const v=d.speed,f=t.at(d.distance),k=curve[Math.floor(mod(d.distance+v*.09,t.length)/t.step)%curve.length];
    const heading=Math.atan2(t.at(d.distance+5).line-t.at(d.distance-5).line,10*(1-f.curvature*f.line));
    const aim=heading+Math.atan2(f.line-d.offset,Math.max(6,v*.36));
    const angle=Math.atan(3.58*k)*(1+v*v*.00035)+1.24*wrap(aim-d.heading-d.bodyYaw)-.085*(d.yawRate-v*k);
    // Ease both pedals under corner load. Lift after a loss of grip,
    // and take a little over a third of a second to squeeze the throttle.
    const turn=Math.max(Math.abs(d.lateralG),Math.abs(d.yawRate)*v*.105,v*v*Math.abs(k)*.092);
    const grip=wet*(2+.0007*v*v),left=Math.sqrt(Math.max(0,1-(turn/grip)**2));
    const authority=wet*(.245+.695*(v/84)**2.1);
    pressure=Math.min(authority,Math.max(.11,pressure+(.92-d.tyres.lock*24)/60));
    const brake=Math.min(ref.brake,pressure*(1-.65*(1-left)));
    const base=Math.min(1,wet*(.55+.39*(v/32)**1.75));
    const accel=base*Math.min(1,left*1.04,Math.max(0,1.2-Math.abs(d.delta)*3.6));
    const recovery=Math.min(1,1.78-13*Math.abs(d.slipR),1.13-Math.abs(d.bodyYaw)*9,1.05-d.wheelspin*3);
    pedal=Math.min(Math.min(accel,ref.throttle)*Math.max(0,recovery),pedal+1/(.36*60));
    if(g.raceTime>nextShift){
      const speed=v*3.6/(wet<1?.91:1);
      if(speed>thresholds[d.gear]&&d.gear<8&&d.shift(1))nextShift=g.raceTime+.19;
      else if(d.gear>1&&speed<thresholds[d.gear-1]*.86&&d.shift(-1))nextShift=g.raceTime+.13;
    }
    return {wheel:true,steer:clamp(angle/.4,-1,1),throttle:pedal,brake,drs:true,boost:true};
  };
}

test('Suzuka keeps the bridge above the lower road at the crossover',()=>{
  const track=new Circuit(json('03'));
  const lower=track.at(2520),upper=track.at(4895);
  assert(Math.hypot(upper.x-lower.x,upper.z-lower.z)<3);
  assert(upper.y-lower.y>6);
});

test('Wet flying starts account for the last corner and practice starts from rest',()=>{
  const e=events[12],t=circuit(e),dry=new FlyingLap(t,e),rain=new FlyingLap(t,e,{weather:'rain',manualStart:true});
  assert.equal(dry.player.speed,dry.pace(0));
  assert(rain.player.speed<rain.pace(0)-4);
  assert(!rain.launch);assert(rain.player.gear>1);
  assert(Math.sign(rain.player.heading)===Math.sign(t.at(5).line-t.at(-5).line));
  for(const g of [dry,rain]){
    g.startPractice();
    assert.equal(g.player.speed,0);assert.equal(g.player.gear,1);assert.equal(g.player.yawRate,0);
  }
});

test('Assisted steering links short key presses without driving the car hands-free',()=>{
  for(const round of [1,6,8,14,16,22,24]){
    const e=events[round-1],t=circuit(e),handsOff=new FlyingLap(t,e);
    handsOff.player.assists.brake=true;
    for(let i=0;i<200/STEP&&handsOff.state!=='finished'&&!handsOff.player.contacts;i++)
      handsOff.tick(STEP,{digital:true,steer:0,throttle:1});
    assert(handsOff.player.contacts>0,e.city+' steered itself');
    for(const weather of ['dry','rain'])for(const brake of [false,true]){
      const g=new FlyingLap(t,e,{weather}),d=g.player;
      d.assists.brake=brake;
      let input,turn=0;
      for(let i=0;i<210/STEP&&g.state!=='finished';i++){
        // Quantise the reference driver's steering to left, centre and
        // right at 12 Hz. Pedals can also only be fully down or released.
        if(i%10===0){
          const ref=control(g,{skill:.92,preview:.5});
          turn+=ref.steer;
          const steer=Math.abs(turn)>.39?Math.sign(turn):0;
          turn-=steer;
          input={digital:true,steer,throttle:brake?1:Number(ref.throttle>.2),brake:brake?0:Number(ref.brake>.2)};
        }
        g.tick(STEP,input);
      }
      assert.equal(g.state,'finished',e.city);
      assert.equal(d.contacts,0,e.city+' '+weather+' brake assist '+brake);
    }
  }
});

for(const weather of ['dry','rain']){
  test('All 24 circuits can be driven with a direct wheel, manual gears and all aids off in '+weather,()=>{
    for(const e of events){
      const g=new FlyingLap(circuit(e),e,{weather}),d=g.player,operate=driver(g);
      d.manual=true;d.assists=assistsFor(presets.Simulation);
      let inputs,changes=0,last=d.gear,slide=0;
      for(let i=0;i<200/STEP&&g.state!=='finished';i++){
        if(i%2===0)inputs=operate();
        g.tick(STEP,inputs);
        if(last!==d.gear){last=d.gear;changes++;}
        slide=Math.max(slide,Math.abs(d.bodyYaw));
      }
      assert.equal(g.state,'finished',e.city);
      assert.equal(g.invalid,'',e.city+' '+g.invalid);
      assert(d.directWheel&&d.manual&&changes>15,e.city+' shifts '+changes);
      assert(slide<.45,e.city+' slide '+slide);
    }
  });
}
