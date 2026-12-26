import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {architecture} from '../src/architecture.ts';
import {SceneSolids} from '../src/solids.ts';
import {Circuit,surfaceY} from '../src/circuit.ts';
import {setupCircuit} from '../src/racing.ts';
import {terrainGrid} from '../src/terrain.ts';
import {CourseClearance} from '../src/course-clearance.ts';
import {timingGates} from '../src/venue.ts';
import {marinaBay} from '../src/skyline.ts';
import {PORTAL_IN,PORTAL_OUT,shelter,surfaceWater} from '../src/surface.ts';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const events=json('calendar');
const circuit=e=>setupCircuit(new Circuit(json(String(e.round).padStart(2,'0'))),e);

test('Scenery cannot occupy the outside of a hairpin or the low edge of a banked turn',()=>{
  for(const [round,i,side] of [[8,307,1],[15,198,-1]]){
    const t=circuit(events[round-1]),roads=new CourseClearance(t),s=i*t.step;
    const [x,y,z]=t.position(s,side*(t.wallAt(s,side)-1));
    assert(roads.intersects(x,z,t.frames[i].yaw,.12,.12,y,y+.1),t.event.city);
    assert(!roads.intersects(x,z,t.frames[i].yaw,.12,.12,y+8,y+9),t.event.city);
  }
});

test('Sector bridges span each timing point with both supports clear of every ribbon of track',()=>{
  for(const e of events){
    const t=circuit(e),roads=new CourseClearance(t),reserved=new CourseClearance();
    const gates=timingGates(t,roads,reserved);
    assert.deepEqual(gates.map(g=>g.s),t.sectors,e.city);
    for(const {s,left,right,centre,span} of gates){
      const f=t.at(s);
      for(const o of [left,right]){
        const [x,y,z]=t.position(s,o);
        assert(!roads.intersects(x,z,f.yaw,1.05,2.4,y-2,y+8));
        reserved.reserve(x,z,f.yaw,1.05,2.4,y-2,y+8);
      }
      const [x,y,z]=t.position(s,centre);
      assert(!roads.intersects(x,z,f.yaw,span,2.6,y+5.26,y+8.4));
    }
    // A grandstand already occupying the default anchor moves the support.
    for(const gate of timingGates(t,roads,reserved)){
      const original=gates.find(g=>g.s===gate.s);
      assert(gate.left<original.left&&gate.right>original.right);
    }
  }
});

test('Marina Bay keeps the SkyPark, seats it on three towers and removes map extrusions of the wheel',()=>{
  const source=json('buildings-18'),blocks=marinaBay(source);
  assert.equal(source.length-blocks.length,28-3);
  assert(blocks.some(([base,height])=>base===193&&height===207));
  for(const [base,height,,[ring]] of blocks.slice(-3)){
    assert.equal(base,0);assert(height>=193&&height<207);
    assert(ring.every(Number.isFinite));assert(ring[0]<ring[2]&&ring[4]>ring[6]);
  }
});

test('Austin, Las Vegas and Yas Marina replace mapped blocks and leave the course clear',()=>{
  for(const [round,removed,structures] of [[19,1,1],[22,1,1],[24,4,3]]){
    const track=circuit(events[round-1]),footprints=json('buildings-'+round);
    const roads=new CourseClearance(track),texture=new T.Texture();
    const media={footprints,buildings:[null,null,texture]};
    for(const low of [false,true]){
      const group=new T.Group(),reserved=new CourseClearance(),solids=new SceneSolids();
      const site=architecture(group,track,media,terrainGrid(track,low),reserved,solids);
      assert.equal(footprints.length-site.footprints.length,removed);
      const boxes=new Set([...solids.cells.values()].flat());
      assert.equal(boxes.size,structures);
      for(const {x,z,s,c,w,l,y,h} of boxes){
        const params=[x,z,Math.atan2(s,c),w*2,l*2,y-h,y+h];
        assert(reserved.intersects(...params));
        assert(!roads.intersects(...params),'Blocked course in round '+round);
      }
      if(round===24){
        assert(!reserved.intersects(212,277,0,12,10,0,7));
        assert(reserved.intersects(212,277,0,12,10,11,16));
      }
      assert(group.children.length>=structures);
      for(const {geometry,material} of group.children){
        const count=geometry.attributes.position.count;
        for(const a of Object.values(geometry.attributes)){
          assert.equal(a.count,count);
          assert(a.array.every(Number.isFinite));
        }
        assert(geometry.index.array.every(i=>i<count));
        geometry.dispose();material.dispose();
      }
    }
    texture.dispose();
  }
});

test('The terrain stays below the road at both rails on every track, even at low detail',()=>{
  for(const e of events){
    const track=circuit(e);
    for(const low of [false,true]){
      const {x0,z0,dx,dz,columns,heights}=terrainGrid(track,low);
      for(let i=0;i<track.points.length*2;i++){
        const s=i*track.step/2,f=track.at(s);
        for(const offset of [-f.leftWall,0,f.rightWall]){
          const x=f.x+f.nx*offset,z=f.z+f.nz*offset;
          const index=Math.floor((x-x0)/dx)+columns*Math.floor((z-z0)/dz);
          const terrain=Math.max(heights[index],heights[index+1],heights[index+columns],heights[index+columns+1]);
          if(!(surfaceY(f,offset)-terrain>=1))assert.fail(e.city+' terrain at '+s.toFixed(1)+' m');
        }
      }
    }
  }
});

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
