import type {Circuit,Point3} from './circuit.ts';
import type {CourseClearance} from './course-clearance.ts';
import type {CourseBox,CanvasMap} from './scenery.ts';
import type {GrandPrix} from './racing.ts';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {instanceTiles} from './track-mesh.ts';
import {boardColors} from './track-detail.ts';
import {shelter} from './surface.ts';
import {mod} from './data.ts';
import {obstruction} from './race-control.ts';

// A timing bridge needs both feet outside the rails, including another
// section of the lap passing above or below it. Keep the actual sector gate
// fixed and move only the supports to clear a bend.
export function timingGates(track:Circuit,clearance:CourseClearance,venues:CourseClearance){
  const gates=[];
  for(const [i,s] of track.sectors.entries()){
    if(shelter(track,s)||s<280||s>track.length-300)continue;
    const f=track.at(s);
    const support=(side:number)=>{
      for(let n=0;n<5;n++){
        const o=side*(track.wallAt(s,side)+1.55+1.4*n);
        const [x,y,z]=track.position(s,o);
        if(!clearance.intersects(x,z,f.yaw,1.05,2.4,y-2,y+8)&&
           !venues.intersects(x,z,f.yaw,1.05,2.4,y-2,y+8))return o;
      }
    };
    const left=support(-1),right=support(1);
    if(left==null||right==null)continue;
    const span=right-left+1;
    if(!Number.isFinite(span)||span>51)continue;
    const centre=(left+right)*.5;
    const [x,y,z]=track.position(s,centre);
    if(clearance.intersects(x,z,f.yaw,span,2.6,y+5.26,y+8.4))continue;
    gates.push({s,sector:i+2,left,right,span,centre});
  }
  return gates;
}

export function bridges(course:T.Group,track:Circuit,clearance:CourseClearance,venues:CourseClearance,box:CourseBox,canvasMap:CanvasMap){
  const e=track.event,tone=boardColors[e.round-1],steel='#a6b0b6',dark='#28333d';
  for(const {s,sector,left,right,span,centre} of timingGates(track,clearance,venues)){
    const f=track.at(s),height=6.44;
    for(const o of [left,right]){
      const [x,y,z]=track.position(s,o);
      venues.reserve(x,z,f.yaw,1.05,2.4,y-2,y+8);
      box(s,o,.23,.84,2.46,2.02,'#969b98');
      for(const dz of [-.68,.68])box(s+dz,o,3.97,.36,6.1,.33,steel);
      for(let i=0;i<6;i++)box(s,o,1.6+i*.85,.21,.125,1.51,dark);
    }
    box(s,centre,height,span,1.75,1.81,dark);
    for(const y of [5.52,7.32,8.02])box(s,centre,y,span+.15,.085,.16,steel);
    for(let i=0;i<=span/1.75;i++)box(s,centre-span/2+i*1.75,7.68,.059,.73,.072,steel);
    for(const side of [-1,1]){
      box(s,side*4.23,5.32,.39,.49,.44,'#171e25');
      box(s-.23,side*4.23,5.27,.19,.19,.08,'#505b61');
    }
    const map=canvasMap(2048,128,c=>{
      c.fillStyle=tone;c.fillRect(0,0,2048,128);
      c.fillStyle='#101a23';c.fillRect(0,0,521,128);c.fillRect(1527,0,521,128);
      for(const x of [531,1459])for(let i=0;i<3;i++){
        c.fillStyle='#fff4';c.beginPath();
        const u=x+i*23;c.moveTo(u,0);c.lineTo(u+15,0);c.lineTo(u-36,128);c.lineTo(u-51,128);c.fill();
      }
      c.fillStyle='#fafafa';c.textAlign='center';
      c.font='italic 800 85px "Saira",sans-serif';c.fillText(e.city.toUpperCase(),1024,94,840);
      c.font='italic 800 74px "Saira",sans-serif';
      for(const x of [260,1787])c.fillText('SECTOR '+sector,x,91,401);
    });
    map.anisotropy=8;
    const panel=new T.Mesh(new T.PlaneGeometry(span,1.72),new T.MeshBasicMaterial({map,color:0xe3e8e8}));
    panel.position.set(...track.position(s,centre,height));
    panel.position.x-=f.nz*.93;panel.position.z+=f.nx*.93;panel.rotation.y=-f.yaw;course.add(panel);
  }
}

// A common wind direction across the venue, with phase changing along a
// row of poles. Displacement falls to zero at the hoist.
export function flags(course:T.Group,track:Circuit,anchors:Point3[],map:T.Texture|null,software:boolean){
  if(!map||!anchors.length)return;
  const time={value:0};
  const mat=new T.MeshBasicMaterial({map,side:T.DoubleSide,color:track.event.light==='night'?0x8b96ad:0xd9dddf});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.windTime=time;
    shader.vertexShader='uniform float windTime; varying float fold;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      vec3 transformed=vec3(position);
      float u=uv.x;
      float t=windTime*5.3+dot(instanceMatrix[3].xz,vec2(.16,.29));
      float wave=u*7.6-.29*uv.y-t;
      transformed.z+=u*(.36*sin(wave)+.084*sin(2.64*wave+.91*t));
      transformed.x-=.085*u*(1.+sin(wave+1.57));
      transformed.y+=u*(.13*sin(.85*wave+.7*uv.y)-.18);
      fold=.86+.14*cos(wave)+.055*cos(wave*2.64+.91*t);
    `);
    shader.fragmentShader='varying float fold;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      diffuseColor.rgb*=fold;
    `);
  };
  const pose=new T.Object3D(),wind=.83*track.event.round;
  const list=anchors.map(([x,y,z],i)=>{
    pose.position.set(x,y,z);pose.rotation.y=wind+.16*Math.sin(i*4);
    pose.updateMatrix();return pose.matrix.clone();
  });
  const cloth=new T.PlaneGeometry(2.52,1.89,software?6:15,software?2:4).translate(1.26,-.945,0);
  instanceTiles(course,cloth,mat,list,null,false,420);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)return (clock:number)=>{time.value=clock;};
}

function marshal(){
  const parts:T.BufferGeometry[]=[],orange=0xff511b,boots=0x23242a,reflector=0xeae9d0;
  function part(shape:T.BufferGeometry,x:number,y:number,z:number,color:number){
    const tint=new T.Color(color),array=new Float32Array(shape.attributes.position.count*3);
    for(let i=0;i<array.length;i+=3)tint.toArray(array,i);
    shape.setAttribute('color',new T.BufferAttribute(array,3));parts.push(shape.translate(x,y,z));
  }
  const body=(x:number,y:number,z:number,w:number,h:number,d:number,color:number)=>part(new T.SphereGeometry(1,9,6).scale(w,h,d),x,y,z,color);
  for(const side of [-1,1]){
    part(new T.BoxGeometry(.164,.137,.29),.115*side,.07,.021,boots);
    part(new T.CylinderGeometry(.111,.085,.78,8),.115*side,.51,0,orange);
    part(new T.CylinderGeometry(.098,.098,.068,8),.115*side,.27,0,reflector);
    part(new T.CapsuleGeometry(.084,.4,3,8).rotateX(-.43),side*.267,1.124,.095,orange);
    body(.26*side,.88,.212,.068,.1,.073,boots);
  }
  body(0,1.14,0,.27,.425,.201,orange);
  part(new T.CylinderGeometry(.26,.26,.077,10).scale(1,1,.81),0,1.26,0,reflector);
  body(0,1.62,0,.152,.172,.16,boots);
  body(0,1.678,.019,.166,.143,.18,reflector);
  body(0,1.624,.106,.14,.064,.119,0x384556);
  const geometry=mergeGeometries(parts);parts.forEach(part=>part.dispose());return geometry;
}

export function marshalPosts(course:T.Group,track:Circuit,clearance:CourseClearance,venues:CourseClearance,box:CourseBox,canvasMap:CanvasMap){
  const list=[],boards:{s:number;matrix:T.Matrix4;signal?:string}[]=[],pose=new T.Object3D(),orange='#eb591d',dark='#293641';
  for(let s=261,index=0;s<track.length-340;s+=248,index++){
    if(shelter(track,s))continue;
    const f=track.at(s),side=Math.abs(f.curvature)>.0016?-Math.sign(f.curvature):index%2?1:-1;
    const o=side*(track.wallAt(s,side)+3.61);
    const [x,y,z]=track.position(s,o);
    if(clearance.intersects(x,z,f.yaw,4.6,6.8,y-3,y+5)||venues.intersects(x,z,f.yaw,4.6,6.8,y-3,y+5))continue;
    venues.reserve(x,z,f.yaw,4.6,6.8,y-3,y+5);
    box(s,o,-.68,2.46,3.7,4.4,'#6a7479');
    box(s,o,1.17,2.69,.19,4.6,dark);
    box(s,o,3.64,3.12,.21,4.99,orange);
    box(s,o,3.48,3.04,.17,4.91,dark);
    box(s,o+side*1.1,2.38,.12,2.3,4.39,'#78888a');
    for(const dz of [-2,2])box(s+dz,o-side*1.13,2.34,.093,2.3,.093,dark);
    box(s,o-side*1.28,1.73,.14,.86,4.44,orange);
    box(s,o-side*1.28,2.25,.065,.067,4.41,'#abb1b0');
    // Place the light panel on the approaching face of the post.
    pose.position.set(x-2.42*f.nz-side*.48*f.nx,y+2.72,z+2.42*f.nx-side*.48*f.nz);
    pose.rotation.y=-f.yaw-side*.25;pose.updateMatrix();
    boards.push({s,matrix:pose.matrix.clone()});
    for(const along of [-.83,.87]){
      pose.position.set(x+f.nz*along,y+1.27,z-f.nx*along);
      pose.rotation.y=-f.yaw-side*(1.07+.38*along);pose.updateMatrix();list.push(pose.matrix.clone());
    }
  }
  if(list.length)instanceTiles(course,marshal(),new T.MeshLambertMaterial({vertexColors:true}),list,null,true,395);
  if(!boards.length)return;
  const map=canvasMap(120,96,c=>{
    c.fillStyle='#232629';c.fillRect(0,0,120,96);
    c.fillStyle='white';
    for(let x=5;x<115;x+=5)for(let y=5;y<91;y+=5)c.fillRect(x,y,4,4);
  });
  const lamp=new T.InstancedMesh(new T.PlaneGeometry(1.36,1.09),
    new T.MeshBasicMaterial({map,toneMapped:false}),boards.length);
  boards.forEach((b,i)=>lamp.setMatrixAt(i,b.matrix));
  lamp.computeBoundingSphere();course.add(lamp);
  const colors={off:0x242932,yellow:0xffca0e,green:0x37ff84,blue:0x248bff};
  const tint=new T.Color();
  return (game:GrandPrix)=>{
    const incident=game.players.some(c=>c.incident);
    let changed=false;
    for(const [i,b] of boards.entries()){
      let signal:keyof typeof colors='off';
      if(incident&&obstruction(game,b.s)<Infinity)signal='yellow';
      else if(incident&&game.players.some(c=>c.incident&&mod(b.s-c.distance,track.length)<240))signal='green';
      else if(game.flag==='blue'&&mod(b.s-game.player.distance,track.length)<165)signal='blue';
      if(signal===b.signal)continue;
      b.signal=signal;changed=true;
      lamp.setColorAt(i,tint.setHex(colors[signal]).multiplyScalar(signal==='off'?1:2.6));
    }
    if(changed)lamp.instanceColor!.needsUpdate=true;
  };
}
