import type {Circuit} from './circuit.ts';
import type {BuildingFootprint} from './assets.ts';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The map represents the observation wheel as a series of vertical slices.
// Its apparent floors are the lower and upper edges of the rim. The same
// tile contains the SkyPark deck but omits the three buildings below it.
export function marinaBay(footprints:BuildingFootprint[]){
  const blocks:BuildingFootprint[]=[],deck=footprints.find(([base,height])=>base===193&&height===207);
  for(const part of footprints){
    const [base,height,,[[x,z]]]=part;
    const slice=x>-211&&x<-60&&z>95&&z<215&&height>=116&&height<=165&&
      (Math.abs(base+height-180)<=1||base===0&&height===165);
    if(!slice)blocks.push(part);
  }
  if(!deck)return blocks;
  // Sample each side of the curved outline at the ends of the three towers.
  const [,,station,[edge]]=deck;
  const section=(z:number)=>{
    const ends=[];
    for(let i=0;i<edge.length;i+=2){
      const j=(i+2)%edge.length;
      if((edge[i+1]>z)===(edge[j+1]>z))continue;
      ends.push(edge[i]+(edge[j]-edge[i])*(z-edge[i+1])/(edge[j+1]-edge[i+1]));
    }
    return [Math.min(...ends)+1,Math.max(...ends)-1];
  };
  for(const [a,b] of [[684,752],[783,848],[874,928]]){
    const [l,r]=section(a),[u,v]=section(b);
    blocks.push([0,196,station,[[l,a,r,a,v,b,u,b]]]);
  }
  return blocks;
}

// The A-frame and axle stay anchored while the rim rotates. Two batches
// keep the spokes, rim lighting and individual capsules to two draw calls.
export function observationWheel(course:T.Group,track:Circuit){
  const night=track.event.round===18;
  if(!night&&track.event.round!==3)return;
  const stage=new T.Group(),s=track.length*.18;
  const centre:[number,number,number]=night?[-135.4,90,156.1]:track.position(s,-120,30);
  stage.position.set(...centre);
  stage.rotation.y=night?.655:-track.at(s).yaw+.5;
  const radius=night?74:25,count=night?28:40;
  stage.scale.setScalar(radius);course.add(stage);
  const pieces:T.BufferGeometry[]=[];
  function add(g:T.BufferGeometry,x:number,y:number,z:number,hex:T.ColorRepresentation,strength=1){
    const tint=new T.Color(hex).multiplyScalar(strength);
    const colors=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3)tint.toArray(colors,i);
    g.setAttribute('color',new T.BufferAttribute(colors,3));pieces.push(g.translate(x,y,z));
  }
  const material=night?new T.MeshBasicMaterial({vertexColors:true}):new T.MeshLambertMaterial({vertexColors:true});
  function batch(){
    const mesh=new T.Mesh(mergeGeometries(pieces),material);
    pieces.forEach(g=>g.dispose());pieces.length=0;
    stage.add(mesh);return mesh;
  }
  for(const side of [-1,1])for(const face of [-1,1]){
    add(new T.CylinderGeometry(.017,.033,1.45,8).rotateZ(side*.32).rotateX(-face*.13),
      side*.213,-.62,face*.207,night?0x618aca:0xd5d9d7);
  }
  add(new T.CylinderGeometry(.066,.066,.35,12).rotateX(Math.PI/2),0,0,0,night?0xcbebff:0xc92e2c,night?2:1);
  batch();
  for(const sign of [-1,1]){
    add(new T.TorusGeometry(.985,.009,6,112),0,0,.024*sign,night?0x88b8ff:0xc83930,night?2.8:1);
    for(let i=0;i<count;i++){
      const a=i*Math.PI*2/count;
      add(new T.BoxGeometry(.004,.99,.004).rotateX(sign*.081).rotateZ(a),
        -.485*Math.sin(a),.485*Math.cos(a),sign*.064,night?0x8a98f4:0xe8dfcf);
    }
  }
  for(let i=0;i<count;i++){
    const a=i*Math.PI*2/count,x=-1.014*Math.sin(a),y=1.014*Math.cos(a);
    add(new T.SphereGeometry(1,9,6).scale(.033,.033,.075),x,y,0,night?0x192459:[0xc82b38,0xf09818,0x239b83,0x579fe1][i%4]);
    for(const sign of [-1,1])
      add(new T.TorusGeometry(.027,.006,4,12),x,y,sign*.044,night?0xff74ba:0x952e2e,night?3:1);
  }
  const rotor=batch();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)return (clock:number)=>{
    // Static course objects have matrix updates switched off.
    rotor.matrix.makeRotationZ(clock*(night?.0035:.008));
    rotor.matrixWorld.multiplyMatrices(stage.matrixWorld,rotor.matrix);
  };
}
