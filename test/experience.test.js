import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {formatTime} from '../src/data.ts';
import {GrandPrix,setupCircuit,STEP} from '../src/racing.ts';
import {passingCars} from '../src/audio.ts';
import {proximity} from '../src/race-guide.ts';
import {DriverView,lenses} from '../src/driver-view.ts';
import {recordCrossing,interval,qualifyingField} from '../src/timing.ts';
import {surfaceAt} from '../src/surface.ts';
import {CourseClearance} from '../src/course-clearance.ts';
import {comparison} from '../src/hud.ts';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const events=json('calendar'),australia=events[0];
const melbourne=setupCircuit(new Circuit(json('01')),australia);
const race=options=>new GrandPrix(melbourne,australia,3,'race',2,options);

test('A mirror check reports the following driver and counts a lapped car without changing the forward gap',()=>{
  const g=race({}),d=g.player;
  g.state='race';g.raceTime=20;
  const i=g.order.indexOf(d),ahead=g.order[i-1],behind=g.order[i+1];
  d.distance=5300;ahead.distance=5330;behind.distance=5285;
  d.speed=behind.speed=ahead.speed=50;
  assert.equal(comparison(g).label,ahead.id+'  +0.600');
  assert.equal(comparison(g,true).label,behind.id+'  −0.300');
  behind.distance-=g.track.length;
  assert.equal(comparison(g,true).label,behind.id+'  −1 LAP');
  g.order=[ahead,d];assert.equal(comparison(g,true).label,'Last car');
  assert.equal(comparison(g).label,ahead.id+'  +0.600');
});

test('Timing rolls milliseconds through the minute and handles missing times',()=>{
  assert.equal(formatTime(59.9998),'1:00.000');
  assert.equal(formatTime(3599.9998),'1:00:00.000');
  assert.equal(formatTime(6312.107),'1:45:12.107');
  assert.equal(formatTime(-120.003),'−2:00.003');
  for(const time of [Infinity,null,undefined,NaN])assert.equal(formatTime(time),'—');
});

test('Race intervals follow interpolated crossing times under braking and across the timing line',()=>{
  const length=5278,behind={distance:5281,oldDistance:5279,speed:40};
  const ahead={distance:5283,oldDistance:5279,speed:80};
  recordCrossing(behind,6.1,.2);recordCrossing(ahead,5.35,.2);
  ahead.distance+=43;ahead.speed=7;
  assert(Math.abs(interval(behind,ahead,6.2,length)-.8)<1e-8);
  // No recorded gate is available on a standing start.
  assert.equal(interval({distance:-28,speed:20},{distance:-12,speed:20},0,length),.8);
  assert.equal(interval({distance:length-4,speed:20},{distance:12,speed:20},0,length),.8);
});

test('The selected difficulty and rain change qualifying pace, preserving the recorded spread',()=>{
  const field={AAA:80,BBB:82,CCC:null},dry=race({}),rain=race({weather:'rain'});
  const targets=(g,level)=>qualifyingField(g.track,g.referencePace,field,level,g.water);
  const easy=targets(dry,'rookie'),mid=targets(dry,'race'),expert=targets(dry,'expert');
  assert(easy.AAA>mid.AAA&&mid.AAA>expert.AAA);
  assert(targets(rain,'race').AAA>mid.AAA);
  assert(Math.abs(mid.BBB/mid.AAA-82/80)<1e-10);assert(!('CCC' in mid));
  assert.equal(qualifyingField(dry.track,dry.referencePace,{},'race',0),null);
});

test('Lens choice and speed never move the driver out of the seat',()=>{
  const d=race({}).player;
  Object.assign(d,{distance:630,heading:.18,lateralG:-3.5,longitudinalG:-3.8,speed:76,yawRate:.54});
  const road=melbourne.at(d.distance),[x,y,z]=melbourne.position(d.distance,d.offset);
  const normal=new DriverView(true).update(d,0);
  for(const lens of Object.keys(lenses)){
    const eye=new DriverView(true,lens).update(d,0);
    for(const key of ['x','y','z','yaw','pitch','roll'])assert.equal(eye[key],normal[key]);
    assert(Math.hypot(eye.x-x,eye.z-z)<.5);assert(Math.abs(eye.y-y-.91)<.10);
    assert(Math.abs(eye.yaw-road.yaw-d.heading)<.09);
    const angle=eye.fov;
    d.speed=0;eye.update(d,.1);assert.equal(angle,eye.fov);
  }
  const steady=new DriverView(false,'invalid').update(d,0);
  assert.equal(steady.fov,59);assert.equal(steady.cellX,0);assert.equal(steady.cellY,0);
});

test('Head loads settle equally at 30–120 Hz and reset on a replay seek',()=>{
  const run=fps=>{
    const d=race({}).player,eye=new DriverView(true);
    eye.update(d,0);
    Object.assign(d,{yawRate:.61,longitudinalG:-3.85,lateralG:2.6});
    for(let i=0;i<fps/3;i++)eye.update(d,1/fps);
    const response=eye.lookIn;assert(response>.067&&response<.079);
    d.yawRate=0;eye.update(d,0);assert.equal(eye.lookIn,0);
    return response;
  };
  const a=run(30);
  for(const rate of [60,90,120])assert(Math.abs(a-run(rate))<1e-8);
});

test('Even in a spin the sightline follows the chassis with no orbit or phase lag',()=>{
  const d=race({}).player,eye=new DriverView(true);
  d.distance=256;const f=melbourne.at(d.distance);
  for(const side of [-1,1]){
    d.offset=side*(melbourne.wallAt(d.distance,side)-1.25);
    const [x,,z]=melbourne.position(d.distance,d.offset);
    for(let i=0;i<121;i++){
      d.heading=-side*i*Math.PI/60;eye.update(d,i?1/60:0);
      assert.equal(eye.yaw,f.yaw+d.heading);
      assert(Math.abs(Math.hypot(eye.x-x,eye.z-z)-.42)<1e-8);
    }
  }
});

test('After a spin the side warning and engine both follow the cockpit across the timing line',()=>{
  const d={distance:1,offset:0,speed:4,heading:0,bodyYaw:Math.PI};
  const g={track:melbourne,state:'race',player:d,ai:[{distance:melbourne.length-2,offset:3,speed:40}]};
  // The rendered pose already includes body yaw, even when sliding backwards.
  const [left,right]=passingCars(g,{...d,heading:d.heading+d.bodyYaw});
  assert.deepEqual(proximity(g),[2,0]);
  assert(left.pan<0);assert.equal(right,null);
});

test('Reversing toward slower traffic behind raises the closing warning and engine pitch',()=>{
  const d={distance:20,offset:0,speed:0,heading:0,bodyYaw:0,reverse:true};
  const g={track:melbourne,state:'race',player:d,ai:[{distance:12,offset:3,speed:3}]};
  const stationary=passingCars(g,d)[1].pitch;
  d.speed=4;
  assert.deepEqual(proximity(g),[0,1]);
  assert(passingCars(g,d)[1].pitch>stationary);
});

test('Passing engines pan to the nearby side and rise in pitch on approach',()=>{
  const d={distance:5275,speed:30,offset:0},near={distance:3,speed:60,offset:2};
  const g={track:melbourne,state:'race',ai:[near,{distance:5295,offset:-2,speed:42},{distance:300,offset:1,speed:80}]};
  const [left,right]=passingCars(g,d);assert(left.pan<0&&right.pan>0);assert(right.range<7);
  near.distance=5269;
  assert(passingCars(g,d)[1].pitch>right.pitch);
  g.ai=[];assert.deepEqual(passingCars(g,d),[null,null]);
});

test('Paved city verges, painted aprons, grass and gravel have distinct contact surfaces',()=>{
  const street=setupCircuit(new Circuit(json('18')),events[17]);
  const straight={curvature:0,rightWall:22,leftWall:22};
  assert.equal(surfaceAt(street,straight,street.width+.45),'runoff');
  assert.equal(surfaceAt(melbourne,straight,melbourne.width+.45),'grass');
  assert.equal(surfaceAt(melbourne,straight,melbourne.width+3),'gravel');
  const bend={...straight,curvature:.013};
  assert.equal(surfaceAt(melbourne,bend,melbourne.width+.45),'kerb');
  assert.equal(surfaceAt(melbourne,bend,melbourne.width+1.15),'runoff');
  assert.equal(surfaceAt(melbourne,{...bend,pitApron:true},melbourne.width+3),'runoff');
});

test('Mapped buildings cannot cut through reserved spectator stands or pit garages',()=>{
  const venues=new CourseClearance();
  venues.reserve(18,-23,.42,14,33,-1,8);
  assert(venues.intersects(0,-23,Math.PI/2,.12,150,-3,40));
  assert(!venues.intersects(0,-23,Math.PI/2,.12,150,11,40));
  assert(!venues.intersects(145,-23,Math.PI/2,20,40,0,5));
});

test('The field has several tyre strategies and a close rival opens its wing only in dry conditions',()=>{
  const g=new GrandPrix(melbourne,australia,australia.laps);
  assert(new Set(g.ai.map(car=>car.tyre)).size>=2);
  assert(new Set(g.ai.map(car=>car.pitLap)).size>=3);
  for(const weather of ['dry','rain']){
    const session=race({weather}),c=session.ai[0],ahead=session.ai[1];
    const [start,end]=melbourne.zones[0];
    const distance=melbourne.length+(start+end)/2;
    for(const [i,car] of [c,ahead].entries())Object.assign(car,{distance:distance+i*20,speed:62,completed:1,offset:0,longitudinalG:0});
    session.decide();assert.equal(c.eligible,weather==='dry');
    if(weather==='rain')assert.equal(c.drs,false);
    else assert(c.drs);
  }
});

test('Braking from 337 km/h takes longer on a full tank and stays near the Monza reference',()=>{
  const monza=setupCircuit(new Circuit(json('16')),events[15]);
  const times=[3,events[15].laps].map(laps=>{
    const d=new GrandPrix(monza,events[15],laps).player;
    Object.assign(d,{speed:337/3.6,distance:300,offset:0});d.tyres.temp.fill(95);d.updateGear();
    let peak=0;
    for(let i=0;i<600&&d.speed>89/3.6;i++){d.step(STEP,{brake:1});peak=Math.max(peak,-d.longitudinalG);}
    assert(d.distance-300>120&&d.distance-300<150);
    assert(peak>4.4&&peak<5.8);
    return d.elapsed;
  });
  assert(times[0]>2.33&&times[1]>times[0]&&times[1]<2.94);
});
