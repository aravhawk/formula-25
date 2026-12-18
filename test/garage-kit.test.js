import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {graphicsTier} from '../src/graphics.ts';
import {wheelAngle} from '../src/interior.ts';

test('The generated kit keeps compressed, three-dimensional parts at the runtime pivots',()=>{
  for(const [name,parts] of Object.entries({
    driver:['carbon','paint','hoop','pillar','wheelCarbon','wheelGrip','wheelSuit','metal','wheelStitch'],
    rival:['shell0','shell1','shell2','pod0','pod1','diffuser'],
    circuit:['canopy0','canopy1','canopy2','module','impact','rocks']
  })){
    const bytes=readFileSync(new URL('../public/models/'+name+'.glb',import.meta.url));
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    const {nodes,meshes,accessors}=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    for(const part of parts){
      const node=nodes.find(n=>n.name===part);
      assert(node,part);
      const primitive=meshes[node.mesh].primitives[0];
      assert(primitive.extensions.KHR_draco_mesh_compression);
      const {min,max}=accessors[primitive.attributes.POSITION];
      assert(min.every((v,i)=>v<max[i]));
      if(part==='hoop')assert(min[1]>.75&&max[1]>1.1);
      if(part==='wheelGrip')assert(min[0]<-.13&&max[0]>.13);
    }
  }
});

test('Auto honours mobile and software budgets, explicit choices retain their effects',()=>{
  const tier=name=>graphicsTier(name,false,false);
  assert.deepEqual(graphicsTier('auto',false,true),tier('performance'));
  assert.deepEqual(tier('auto'),tier('high'));
  assert.equal(graphicsTier('auto',true,false).pixels,285000);
  assert.equal(graphicsTier('ultra',true,false).shadow,3840);
  const names=['performance','medium','high','ultra','extreme'];
  for(let i=1;i<names.length;i++)assert(tier(names[i]).pixels>tier(names[i-1]).pixels);
});

test('Gloves and controls follow the same bounded steering angle with stick or wheel',()=>{
  for(const directWheel of [true,false]){
    const angle=steerAngle=>wheelAngle({directWheel,suspension:{steerAngle}});
    assert.equal(angle(0),0);
    assert(angle(.1)>0&&angle(.1)<angle(.35));
    assert.equal(angle(.4),-angle(-.4));
    assert(angle(.9)<=1.92);
  }
});

import {Temporal} from '../src/temporal.ts';
import {PerspectiveCamera,WebGLRenderTarget} from 'three';

test('Temporal history swaps buffers, restores projection and drops samples after a cut or resize',()=>{
  const resolve=new Temporal(''),camera=new PerspectiveCamera(59,16/9,.09,3400);
  const original=camera.projectionMatrix.clone(),frame=new WebGLRenderTarget(16,9);
  resolve.resize(16,9);
  for(const reset of [true,false,false,true]){
    resolve.begin(camera,reset);
    assert(!camera.projectionMatrix.equals(original));
    const target=resolve.accumulate(camera,frame);
    assert(camera.projectionMatrix.equals(original));
    assert.notEqual(resolve.uniforms.previous.value,target.texture);
    assert.equal(resolve.uniforms.trust.value,reset?0:1);
  }
  resolve.resize(32,18);
  assert.equal(resolve.samples,0);
  resolve.dispose();frame.dispose();
});
