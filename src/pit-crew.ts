import type {Point3} from './circuit.ts';
import type {Drive} from './physics.ts';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {clamp} from './data.ts';
import {pitBay,jackHeight,wheelTravel} from './pit-lane.ts';

// A kneeling mechanic and an upright front-jack operator, modelled in
// metres. Bake each suit, helmet and tool into one vertex-coloured mesh.
function mechanic(jack=false){
  const parts:T.BufferGeometry[]=[],navy=0x172949,black=0x10141f,red=0xdf2036,gold=0xffbb32;
  const add=(g:T.BufferGeometry,color:number)=>{
    const tint=new T.Color(color),n=g.attributes.position.count,attr=new Float32Array(n*3);
    for(let i=0;i<n;i++)tint.toArray(attr,3*i);
    g.setAttribute('color',new T.BufferAttribute(attr,3));
    parts.push(g);
  };
  const shape=(x:number,y:number,z:number,w:number,h:number,d:number,ink:number)=>add(new T.SphereGeometry(1,16,12).scale(w,h,d).translate(x,y,z),ink);
  const bar=(a:Point3,b:Point3,r:number,ink:number)=>{
    const start=new T.Vector3(...a),axis=new T.Vector3(...b).sub(start),length=axis.length();
    const g=new T.CapsuleGeometry(r,length,3,10);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize()));
    add(g.translate(...start.addScaledVector(axis,length/2).toArray()),ink);
  };
  const waist=jack?.79:.45;
  for(const side of [-1,1]){
    const knee:Point3=[side*.21,jack?.43:.15,.19];
    const boot:Point3=[side*.19,.09,jack?-.15*side:-.3];
    bar([side*.12,waist,0],knee,.107,navy);bar(knee,boot,.094,navy);
    shape(knee[0],knee[1],knee[2]+.064,.088,.103,.069,black);
    shape(boot[0],.086,boot[2]+.06,.083,.081,.175,black);
    shape(boot[0],.038,boot[2]+.07,.088,.025,.172,0x353947);
  }
  shape(0,waist+.25,.091,.238,.392,.172,navy);
  shape(0,waist+.44,.15,.276,.16,.165,navy);
  shape(0,waist+.474,.17,.268,.079,.154,red);
  shape(0,waist+.22,.093,.237,.058,.181,black);
  for(const side of [-1,1]){
    const hand:Point3=[side*(jack?.15:.062),jack?.84:.38,.61];
    const elbow:Point3=[side*.279,waist+.18,.31];
    bar([side*.211,waist+.431,.165],elbow,.087,navy);
    bar(elbow,hand,.075,navy);
    shape(side*.265,waist+.376,.212,.064,.042,.087,gold);
    shape(...hand,.068,.065,.082,black);
  }
  const h=waist+.68;
  shape(0,h,.206,.156,.181,.187,black);
  shape(0,h+.035,.21,.158,.151,.186,navy);
  shape(0,h+.12,.22,.125,.065,.143,gold);
  shape(0,h+.08,.258,.141,.028,.149,red);
  shape(0,h+.014,.303,.147,.069,.115,0x070c15);
  shape(0,h+.041,.314,.119,.011,.106,0x7ca4bb);
  shape(0,h-.085,.267,.131,.052,.128,navy);
  for(const side of [-1,1])shape(side*.149,h-.011,.189,.024,.069,.066,black);
  if(jack){
    bar([-.24,.84,.61],[.24,.84,.61],.028,0xa7adb1);
    bar([0,.84,.61],[0,.09,1.06],.034,black);
    add(new T.BoxGeometry(.43,.095,.61).translate(0,.074,1.11),red);
    for(const side of [-1,1])bar([side*.2,.1,1.09],[side*.24,.1,1.09],.094,black);
  }else{
    bar([0,.41,.55],[0,.41,.82],.069,0x444757);
    bar([0,.41,.75],[0,.41,.84],.062,gold);
  }
  const g=mergeGeometries(parts);parts.forEach(p=>p.dispose());return g;
}

export class PitCrew{
  group:T.Group;
  wheels:T.Mesh[];
  jack:T.Mesh;
  signal:T.Mesh<T.CircleGeometry,T.MeshBasicMaterial>;
  shadow:T.Mesh;
  constructor(scene:T.Scene){
    this.group=new T.Group();this.group.visible=false;scene.add(this.group);
    const suit=new T.MeshStandardMaterial({vertexColors:true,roughness:.58,metalness:.06});
    const person=(g:T.BufferGeometry)=>{
      const model=new T.Mesh(g,suit);model.castShadow=model.receiveShadow=true;
      this.group.add(model);return model;
    };
    const crouched=mechanic();
    this.wheels=Array.from({length:4},()=>person(crouched));
    this.jack=person(mechanic(true));
    const mat=new T.MeshBasicMaterial({color:0xfa2f1a,toneMapped:false});
    const signal=this.signal=new T.Mesh(new T.CircleGeometry(.118,20),mat);
    signal.position.set(.25,1.92,-4.6);this.group.add(signal);
    const rail=new T.MeshStandardMaterial({color:0x2b3441,metalness:.17});
    const beam=(x:number,y:number,width:number,height:number)=>{
      const bar=new T.Mesh(new T.BoxGeometry(width,height,.085),rail);
      bar.position.set(x,y,-4.76);this.group.add(bar);
    };
    beam(1.98,1.06,.075,2.12);beam(1.02,2.1,2.01,.065);beam(.25,1.94,.41,.39);
    this.shadow=new T.Mesh(new T.PlaneGeometry(3.9,9.6).rotateX(-Math.PI/2),
      new T.MeshBasicMaterial({transparent:true,color:0x101927,opacity:.22,depthWrite:false}));
    this.shadow.position.y=.043;this.shadow.layers.set(1);this.group.add(this.shadow);
  }
  update(d:Drive){
    const {pit,circuit}=d;
    this.group.visible=!!pit&&d.distance-pit.entry<pit.stopAt+26;
    if(!this.group.visible||!pit)return;
    const marker=pit.entry+pit.stopAt,f=circuit.at(marker);
    this.group.position.set(...circuit.position(marker,pitBay(circuit),.02));
    this.group.rotation.set(Math.atan(f.grade),-f.yaw,-Math.atan(f.bank),'YXZ');
    const hold=pit.hold,duration=pit.duration??2.55;
    const retreat=pit.serviced?1:clamp((hold-duration+.48)/.4,0,1);
    const ready=clamp((d.distance-marker+6)/5,0,1)*(1-retreat);
    this.signal.material.color.set(pit.moving?0x54ff93:0xff3623);
    this.jack.position.set(1.26*retreat,0,-3.75-.27*retreat);
    this.jack.rotation.set(-jackHeight(pit)*.73,.52*retreat,0);
    this.wheels.forEach((person,index)=>{
      const side=index%2?1:-1,reach=wheelTravel(pit,index);
      // Fold the guns away from the approaching front wing and departing
      // rear tyres. The crew on the garage side has less room to step back.
      const clear=1-ready,end=index<2?1:-1;
      person.position.set(side*(1.84+(side<0?.4:.07)*clear+reach*.55),0,(index<2?-1.8:1.77)+end*clear*.59);
      person.rotation.set(.12*ready+reach*.23,-side*(Math.PI/2-end*clear*.86),0,'YXZ');
    });
  }
}
