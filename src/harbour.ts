import type {RaceEvent} from './data.ts';
import type {Circuit,Point3} from './circuit.ts';
import type {CanvasMap} from './scenery.ts';
import * as T from 'three';
import {Surface} from './track-mesh.ts';
import {groundHeight,type TerrainGrid} from './terrain.ts';
import {CourseClearance} from './course-clearance.ts';

// The track data is relative to the lowest point of each lap. Only add a
// sea plane at coastal venues with water below that datum in the terrain.
export const seaLevel=(event:RaceEvent)=>[5,8,17,18,24].includes(event.round)?-2.35:null;

export function harbour(course:T.Group,track:Circuit,grid:TerrainGrid,clearance:CourseClearance,canvasMap:CanvasMap,water:number){
  const level=seaLevel(track.event);
  if(level===null)return;
  const night=track.event.light==='night';
  const waves=canvasMap(512,512,c=>{
    c.fillStyle='#658897';c.fillRect(0,0,512,512);
    let seed=47;
    const noise=()=>((seed=Math.imul(16807,seed)>>>0)/4294967296);
    for(let i=0;i<14000;i++){
      const x=noise()*512,y=noise()*512,w=2+noise()*19;
      c.fillStyle=noise()<.42?'#a2cef26a':'#15364d5a';
      c.fillRect(x,y,w,.5+noise()*2);
      if(x+w>512)c.fillRect(x-512,y,w,1.5);
    }
  });
  waves.wrapS=waves.wrapT=T.RepeatWrapping;waves.repeat.set(90,115);waves.anisotropy=4;
  const sea=new T.Mesh(new T.PlaneGeometry(6400,6400).rotateX(-Math.PI/2),
    new T.MeshPhongMaterial({map:waves,color:night?0x355b87:water?0xacc1d2:0x78d4dc,
      specular:0x889db8,shininess:38,bumpMap:waves,bumpScale:.12}));
  sea.position.y=level;course.add(sea);
  if(track.event.round!==8)return;
  const occupied=new CourseClearance();
  const fleet=new Surface(course,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,metalness:.17,roughness:.4}),210);
  const white=new T.Color(0xe3e6e3),tint=new T.Color(0x95a0aa),glass=new T.Color(0x214157);
  const navy=new T.Color(0x172b39),wood=new T.Color(0x996e52);
  const berth=(station:number,off:number,scale:number)=>{
    const f=track.at(station),a=scale;
    const x=f.x-f.nx*off,z=f.z-f.nz*off,yaw=f.yaw+Math.PI/2;
    if(groundHeight(grid,x,z)>level+.5||
       clearance.intersects(x,z,yaw,11*a,36*a,level,level+16*a)||
       occupied.intersects(x,z,yaw,11*a,36*a,level,level+16*a))return;
    occupied.reserve(x,z,yaw,11*a,36*a,level,level+16*a);
    const p=(u:number,y:number,v:number):Point3=>[x+a*(f.nz*u-f.nx*v),level+a*y,z-a*(f.nx*u+f.nz*v)];
    const box=(u:number,y:number,v:number,w:number,h:number,d:number,color:T.Color)=>{
      const l=u-w/2,r=u+w/2,b=v-d/2,t=v+d/2;
      for(const side of [l,r])fleet.quad(p(side,y,b),p(side,y,t),p(side,y+h,t),p(side,y+h,b),color);
      for(const end of [b,t])fleet.quad(p(l,y,end),p(r,y,end),p(r,y+h,end),p(l,y+h,end),color);
      fleet.quad(p(l,y+h,b),p(r,y+h,b),p(r,y+h,t),p(l,y+h,t),color);
    };
    const hull=station%3?white:navy;
    const outline=[[-3.8,-15],[3.8,-15],[4.4,1],[3.9,8],[2.6,12],[0,16],[-2.6,12],[-3.9,8],[-4.4,1]];
    outline.forEach(([l,b],i)=>{
      const [r,t]=outline[(i+1)%outline.length];
      fleet.quad(p(l*.84,-.4,b*.89),p(r*.84,-.4,t*.89),p(r,2.5,t),p(l,2.5,b),hull);
      fleet.quad(p(l,2.5,b),p(r,2.5,t),p(r,2.76,t),p(l,2.76,b),tint);
      fleet.quad(p(l,2.76,b),p(r,2.76,t),p(0,2.76,0),p(0,2.76,0),wood);
    });
    const decks=station%4===0?3:2;
    for(let i=0;i<decks;i++){
      const y=2.76+i*2.32,w=7.6-i*.95,d=20-i*5;
      box(0,y,0,w,.72,d,white);box(0,y+.72,0,w-.15,1.23,d-.37,glass);
      box(0,y+1.95,-1,w+.32,.37,d+2.7,white);
      for(const side of [-1,1])for(let k=0;k<4;k++)
        box(side*(w*.5-.09),y+.72,(k-1.5)*d*.25,.16,1.23,.16,tint);
    }
    const mast=2.76+decks*2.32;
    box(0,mast,0,.44,3.5,.75,white);box(0,mast+2,0,4.2,.21,.37,white);
    for(const side of [-1,1]){
      box(side*1.56,mast+2.15,0,.85,.72,.85,white);
      box(side*.77,mast,0,.083,4.8,.083,navy);
    }
  };
  for(let s=1945;s<2790;s+=17)berth(s,39+9*Math.sin(.63*s),1+.23*Math.cos(s));
  for(let s=2041;s<2650;s+=24)berth(s,91+10*Math.sin(s),1.2+.28*Math.cos(.52*s));
  fleet.finish();
}
