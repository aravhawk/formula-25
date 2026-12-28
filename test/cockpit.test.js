import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {Surface} from '../src/track-mesh.ts';
import {GrandPrix,setupCircuit,STEP} from '../src/racing.ts';
import {readings} from '../src/instruments.ts';
import {armPose,sleeveJoints} from '../src/cockpit.ts';
import {Replay} from '../src/replay.ts';
import {lightingPlan} from '../src/floodlights.ts';
import {rivalRide} from '../src/suspension.ts';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event);

test('Steering lock moves the elbows continuously without stretching either arm or slipping off the wheel',()=>{
  for(const side of [-1,1]){
    const resting=armPose(side,0);
    let last;
    for(let i=-192;i<=192;i++){
      const angle=i/100,{shoulder,elbow,wrist}=armPose(side,angle);
      assert.deepEqual(shoulder,resting.shoulder);
      assert(Math.abs(wrist.distanceTo(elbow)-555)<1e-8);
      assert(Math.abs(elbow.distanceTo(shoulder)-630)<1e-8);
      const cuff=resting.wrist.clone().applyAxisAngle(new T.Vector3(0,0,1),angle);
      assert(wrist.distanceTo(cuff)<1e-8);
      assert(elbow.y>wrist.y&&elbow.z>0&&elbow.z<shoulder.z);
      if(last)assert(elbow.distanceTo(last)<6);
      last=elbow;
    }
  }
});

test('Both sleeves bend inside the cockpit crop without folding their texture over itself',()=>{
  const area=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const center=({left,right})=>new T.Vector2(left.x+right.x,left.y+right.y).multiplyScalar(.5);
  for(const side of [-1,1])for(let i=-192;i<=192;i++){
    const rows=sleeveJoints(side,i/100);
    for(let j=1;j<rows.length;j++){
      const {left:a,right:b}=rows[j-1],{left:c,right:d}=rows[j];
      assert(area(a,b,c)>0&&area(d,c,b)>0);
    }
    const cuff=center(rows[0]),bend=center(rows[9]),shoulder=center(rows.at(-1));
    assert(shoulder.y>217+480,'upper arm continues below a tall phone crop');
    if(i*side<=-100){
      assert(bend.y<217+150&&Math.abs(bend.x-384)<600);
      assert(cuff.sub(bend).normalize().dot(shoulder.sub(bend).normalize())>-.85,'visible elbow bend');
    }
  }
});

test('Digital countersteer limits hand speed, direct rims retain their ratio and replay preserves both',()=>{
  const g=new GrandPrix(track,event),d=g.player,s=d.suspension,r=new Replay();
  g.state='race';
  d.delta=.4;s.step(d,STEP);
  assert.equal(s.steerAngle,.4);assert.equal(s.handwheelAngle,12*STEP);
  r.record(g);
  d.delta=-.4;s.step(d,STEP);
  assert.equal(s.handwheelAngle,0);
  d.directWheel=true;d.delta=-.2;s.step(d,STEP);
  assert.equal(s.handwheelAngle,-.96);
  g.raceTime=1;r.record(g);
  const scene=r.scene(g);
  assert.equal(r.seek(scene,0).suspension.handwheelAngle,12*STEP);
  assert.equal(r.seek(scene,1).suspension.handwheelAngle,-.96);
});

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

test('Each floodlit lap has a continuous stagger of lamps with the light source inside its housing',()=>{
  for(const event of json('calendar').filter(e=>e.light!=='day')){
    const circuit=setupCircuit(new Circuit(json(String(event.round).padStart(2,'0'))),event);
    const {towers,spacing}=lightingPlan(circuit);
    assert(spacing>33&&spacing<35);
    for(const [i,t] of towers.entries()){
      const next=towers[(i+1)%towers.length];
      assert.equal(t.side,-next.side);
      assert(Math.abs((next.s-t.s+circuit.length)%circuit.length-spacing)<1e-6);
      assert(Math.abs(t.head)>circuit.wallAt(t.s,t.side));
      assert.deepEqual(t.centre.toArray(),circuit.position(t.s,t.head,t.h));
    }
  }
});

test('A replay stores all three wheel pages, including temperatures, energy, gear and the DRS cue',()=>{
  const g=new GrandPrix(track,event,3,'race',7),d=g.player,r=new Replay();
  g.state='race';g.drsReady=true;
  Object.assign(d,{fuel:4.6,gear:4,manual:true,deployed:2800,harvested:400,speed:60});
  d.tyres.temp=[87,93,98,101];d.tyres.wear.set([.12,.08,.16,.15]);
  const original=[0,1,2].map(page=>readings(d,g,page));
  assert.deepEqual(original[0].slice(1,6),['4',216,0,'P8  L1','DRS RDY']);
  assert.deepEqual(original[1].slice(8),[87,88,93,92,98,84,101,85]);
  assert.deepEqual(original[2].slice(8),['4.6',30,20]);
  r.record(g);
  g.raceTime=1;d.completed=1;d.fuel=3.4;g.drsReady=false;d.gear=6;
  d.tyres.reset('HARD');r.record(g);
  const scene=r.scene(g);
  for(const page of [0,1,2])assert.deepEqual(readings(r.seek(scene,0),scene,page),original[page]);
  assert.deepEqual(readings(r.seek(scene,1),scene,1),readings(d,g,1));
});

test('A wet pit apron on either side of a track quad never shortens its vertex attributes',()=>{
  const scene=new T.Group(),batch=new Surface(scene,new T.MeshBasicMaterial());
  const strip=[[-2,0,0],[2,0,0],[2,0,1],[-2,0,1]],tint=new T.Color(0xffffff);
  batch.quad(...strip,tint);
  batch.quad(...strip,tint,1,1,0,null,null,[-2,2,2,-2]);
  batch.quad(...strip,tint);
  batch.finish();
  const g=scene.children[0].geometry;
  for(const attr of Object.values(g.attributes))assert.equal(attr.count,12);
  assert.deepEqual([...g.attributes.lineOffset.array],[12,12,12,12,-2,2,2,-2,12,12,12,12]);
});
