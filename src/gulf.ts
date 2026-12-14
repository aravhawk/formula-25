import type {CanvasMap,Outward} from './scenery.ts';
import type {Circuit,Point3} from './circuit.ts';
import type {CourseClearance} from './course-clearance.ts';
import type {SceneSolids} from './solids.ts';
import * as T from 'three';
import {instanceTiles,Surface} from './track-mesh.ts';
import {groundHeight,type TerrainGrid} from './terrain.ts';
import {seaLevel} from './harbour.ts';

// A bowed backbone supports the two rows of pinnae on each date frond.
// Leave an opaque strip at the edge of the atlas for the trunk.
function frondMap(canvasMap:CanvasMap){
  const map=canvasMap(256,512,c=>{
    c.fillStyle='#fff';c.fillRect(245,0,11,512);
    const blade=(x:number,y:number,ex:number,ey:number,width:number)=>{
      c.beginPath();c.moveTo(x-width,y);c.quadraticCurveTo((x+ex)*.5-width,y+7,ex,ey);
      c.quadraticCurveTo((x+ex)*.5+width,y+12,x+width,y);c.fill();
    };
    blade(120,510,120,0,6);
    for(let i=0;i<66;i++){
      const t=i/66,y=470-430*t;
      for(const side of [-1,1]){
        const length=Math.pow(Math.sin(t*Math.PI),.5)*(.92+.11*Math.cos(42*i+side));
        c.fillStyle=i%4?'#e8f1e1':'#c4cc9f';
        blade(120,y,120+side*110*length,y-38-88*length,10);
      }
    }
  });
  map.anisotropy=4;
  return map;
}

function palm(){
  const xyz:number[]=[],tones:number[]=[],uv:number[]=[],index:number[]=[];
  function row(a:Point3,b:Point3,v:number,colour:number[],join:boolean,bark=false){
    const n=xyz.length/3;
    xyz.push(...a,...b);tones.push(...colour,...colour);
    uv.push(bark?.98:.02,v,bark?.99:.92,v);
    if(join)index.push(n-2,n,n-1,n-1,n,n+1);
  }
  const trunk=(n:number,y:number,r:number):Point3=>[.17*y*y+r*Math.cos(n*Math.PI/4),y,r*Math.sin(n*Math.PI/4)];
  for(let i=0;i<8;i++){
    for(let j=0;j<=9;j++){
      const y=-.12+j*.102,r=j===0?.028:j===9?.037:.017;
      const tone=new T.Color(j<3?0x815435:j===8?0x594533:0x9a8264);
      tone.multiplyScalar(.7+.25*Math.cos(i));
      row(trunk(i,y,r),trunk(i+1,y,r),.5,tone.toArray(),j>0,true);
    }
  }
  for(let i=0;i<26;i++){
    const a=i*2.40,dx=Math.sin(a),dz=Math.cos(a);
    const tilt=i/25,span=(.32+.05*Math.cos(i))*(1-.56*tilt**3);
    const colour=new T.Color().lerpColors(new T.Color(0x655634),new T.Color(0xb0ba64),tilt);
    for(let j=0;j<=5;j++){
      const t=j/5,spread=.079*(.97-.34*tilt);
      const y=.765+t*(.24+tilt*.26)-(.44-.18*tilt)*t*t;
      const x=.109+span*t*dx,z=span*t*dz;
      row([x+spread*dz,y,z-spread*dx],[x-spread*dz,y,z+spread*dx],t,
        colour.clone().multiplyScalar(.32+.7*t).toArray(),j>0);
    }
  }
  const g=new T.BufferGeometry();
  for(const [key,array,n] of [['position',xyz,3],['color',tones,3],['uv',uv,2]] as const)g.setAttribute(key,new T.Float32BufferAttribute(array,n));
  g.setIndex(index);g.computeVertexNormals();
  return g;
}

export function palms(course:T.Group,track:Circuit,grid:TerrainGrid,random:()=>number,clearance:CourseClearance,venues:CourseClearance,solids:SceneSolids,software:boolean,canvasMap:CanvasMap){
  const matrices=[],tints=[],pose=new T.Object3D(),sea=seaLevel(track.event);
  for(const side of [-1,1]){
    for(let s=0;s<track.length;s+=12+random()*12){
      const nearPits=s<260||s>track.length-520;
      if(!nearPits&&Math.sin(s*.012+side*2)+Math.sin(s*.029)<.22)continue;
      const back=nearPits?25+random()*9:8+random()*22;
      for(let i=0;i<(nearPits?2:3);i++){
        const at=s+8.3*i;
        const [x,,z]=track.position(at,side*(track.wallAt(at,side)+back+random()*5));
        const y=groundHeight(grid,x,z),h=(nearPits?14:10)+random()*6;
        if(sea!==null&&y<sea||clearance.intersects(x,z,0,10,10,y-1,y+h)||
          venues.intersects(x,z,0,8,8,y-1,y+h))continue;
        pose.position.set(x,y,z);pose.scale.setScalar(h);pose.rotation.y=6.28*random();
        pose.updateMatrix();matrices.push(pose.matrix.clone());
        tints.push(new T.Color().setScalar(.62+.43*random()));
        solids?.box(x,y+h*.38,z,0,.44,h*.76,.44);
        venues.reserve(x,z,0,4,4,y-1,y+h);
      }
    }
  }
  const mat=new T.MeshLambertMaterial({map:frondMap(canvasMap),side:T.DoubleSide,vertexColors:true,alphaTest:.31,
    alphaToCoverage:true,emissive:0x090802});
  instanceTiles(course,palm(),mat,matrices,tints,!software&&track.event.light!=='night',320);
}

// Ring balconies, window mullions, rooftop canopy and illuminated red
// bands make the Sakhir tower readable on the run onto the pit straight.
export function sakhirTower(course:T.Group,track:Circuit,venues:CourseClearance,solids:SceneSolids,outward:Outward){
  const station=-210,across=outward(station,62,28,28);
  if(across===null)return;
  const [x,y,z]=track.position(station,across);
  venues.reserve(x,z,0,28,28,y-10,y+51);
  solids?.box(x,y+17,z,0,18,42,18);
  const bands=new Surface(course,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  const cream=new T.Color(0xcdbdad),red=new T.Color(0xff2512).multiplyScalar(2.95);
  const dark=new T.Color(0x232532),steel=new T.Color(0x9597a0),roof=new T.Color(0xffe6b8);
  const p=(i:number,h:number,r:number):Point3=>[x+r*Math.cos(i*Math.PI/24),y+h,z+r*Math.sin(i*Math.PI/24)];
  function ring(h:number,r:number,top:number,end:number,tone:T.Color|((index:number)=>T.Color)){
    for(let i=0;i<48;i++){
      const t=typeof tone==='function'?tone(i):tone;
      bands.quad(p(i,h,r),p(i+1,h,r),p(i+1,top,end),p(i,top,end),t);
    }
  }
  ring(-11,9.5,10,9.5,steel);
  for(let j=0;j<7;j++){
    const h=10+3.95*j,r=11+.32*j;
    ring(h,9.2,h+.45,r,dark);
    ring(h+.45,r,h+.91,r,cream);
    ring(h+.91,r,h+1.27,r,red);
    ring(h+1.27,r,h+1.73,r-.15,steel);
    ring(h,9.52,h+3.95,9.52,i=>{
      const c=new T.Color(i%3?0xffcf87:0x78b5dc);
      return c.multiplyScalar(.14+1.04*Math.sin(i*103+j*71)**2);
    });
    for(let i=0;i<48;i++)bands.quad(p(i,h,9.6),p(i+.12,h,9.6),p(i+.12,h+3.95,9.6),p(i,h+3.95,9.6),dark);
  }
  ring(37.6,10,38,14,steel);ring(38,14,38.53,14,red);
  ring(38.53,14,42,5.5,roof);ring(42,5.5,45,0,cream);
  ring(45,.32,50,.14,steel);ring(50,.23,50.58,.23,red);
  bands.finish();
}

// Repeated peaks in the tensioned-fabric roofs above the spectator tiers.
export function canopies(course:T.Group){
  const fabric=new Surface(course,new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true,
    emissive:0x3b2b20}));
  const warm=new T.Color(0xffefdd),shadow=new T.Color(0x948585);
  const stand=(place:(along:number,across:number,height:number)=>Point3,len:number,side:number)=>{
    const bays=Math.round(len/16);
    for(let i=0;i<bays;i++){
      const along=len*((i+.5)/bays-.5);
      const p=(a:number,k:number):Point3=>{
        const c=Math.cos(a),s=Math.sin(a),extent=k/Math.max(Math.abs(c),Math.abs(s));
        return place(along+extent*c*len*.50/bays,side*(2.4+extent*s*6.58),
          8.46+6.9*(1-k)**2+.78*Math.abs(Math.sin(2*a))*k);
      };
      for(let j=0;j<16;j++)for(let k=0;k<5;k++){
        const a=j*Math.PI/8,b=(j+1)*Math.PI/8,r=k/5,t=(k+1)/5;
        fabric.quad(p(a,r),p(a,t),p(b,t),p(b,r),k<4?warm:shadow);
      }
    }
  };
  return {stand,finish:()=>fabric.finish()};
}
