import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {instanceTiles} from '../src/track-mesh.js';

const transform=(x,y,z,angle,w,h,d)=>new T.Matrix4().compose(
  new T.Vector3(x,y,z),new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),angle),new T.Vector3(w,h,d));
const matrices=[transform(27,2,22,.65,9,5,.4),transform(37,3,28,-1,6,7,6),transform(371,13,29,1.2,7,3,2)];
const tints=[0x153352,0xe66429,0xffeccc].map(hex=>new T.Color(hex));
const from=(attribute,i)=>new T.Vector3().fromBufferAttribute(attribute,i);

test('Software scenery retains every face, normal and tint of the GPU instances',()=>{
  const scene=new T.Group(),unit=new T.BoxGeometry(),mat=new T.MeshLambertMaterial();
  instanceTiles(scene,unit,mat,matrices,tints,true,150,'box');
  assert.equal(scene.children.length,2);assert(mat.vertexColors);
  let id=0;
  for(const {geometry:g} of scene.children){
    const n=unit.attributes.position.count;
    for(let i=0;i<g.attributes.position.count;i+=n,id++){
      const normal=new T.Matrix3().getNormalMatrix(matrices[id]);
      for(let k=0;k<n;k++){
        const p=from(unit.attributes.position,k).applyMatrix4(matrices[id]);
        const v=from(unit.attributes.normal,k).applyNormalMatrix(normal);
        assert(p.distanceTo(from(g.attributes.position,i+k))<.00003);
        assert(v.distanceTo(from(g.attributes.normal,i+k))<1e-6);
        assert(from(g.attributes.color,i+k).distanceTo(new T.Vector3().setFromColor(tints[id]))<1e-6);
      }
      for(let k=0;k<unit.index.count;k++)assert.equal(g.index.getX(i/n*unit.index.count+k),i+unit.index.getX(k));
    }
  }
  assert.equal(id,matrices.length);
});

test('Batched trees billboard around the same roots and retain a conservative culling radius',()=>{
  const scene=new T.Group(),unit=new T.PlaneGeometry(),mat=new T.MeshBasicMaterial();
  instanceTiles(scene,unit,mat,matrices,tints,false,600,'tree');
  const g=scene.children[0].geometry;
  matrices.forEach((m,id)=>{
    const [w,h]=new T.Vector3().setFromMatrixScale(m).toArray();
    const root=new T.Vector3().setFromMatrixPosition(m);
    for(let k=0;k<4;k++){
      const p=from(g.attributes.position,id*4+k),x=g.attributes.spread.getX(id*4+k);
      assert.equal(p.x,root.x);assert.equal(p.z,root.z);
      assert(Math.abs(p.y-root.y-h*unit.attributes.position.getY(k))<1e-5);
      assert(Math.abs(x-w*unit.attributes.position.getX(k))<1e-5);
      for(const a of [0,Math.PI/2,Math.PI,4.5]){
        assert(g.boundingSphere.containsPoint(p.clone().add(new T.Vector3(x*Math.cos(a),0,x*Math.sin(a)))));
      }
    }
  });
  const regular=new T.Group();
  instanceTiles(regular,unit,new T.MeshBasicMaterial(),matrices,tints,true,600);
  assert(regular.children[0].isInstancedMesh);assert(regular.children[0].castShadow);
});
