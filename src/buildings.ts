import type {Circuit,Point3} from './circuit.ts';
import type {WorldMedia} from './world.ts';
import type {SceneSolids} from './solids.ts';
import type {BuildingFootprint} from './assets.ts';
import * as T from 'three';
import {clamp} from './data.ts';
import {Surface} from './track-mesh.ts';
import {groundHeight,type TerrainGrid} from './terrain.ts';
import {CourseClearance} from './course-clearance.ts';
import {treeGrove,ridgeHaze} from './landscape.ts';

function terrainHeight(terrain:Circuit['terrain'],x:number,z:number){
  const [x0,z0,x1,z1]=terrain.bounds;
  const col=clamp((x-x0)/(x1-x0)*(terrain.columns-1),0,terrain.columns-1);
  const row=clamp((z-z0)/(z1-z0)*(terrain.rows-1),0,terrain.rows-1);
  const i=Math.floor(col),j=Math.floor(row),t=col-i,u=row-j,w=terrain.columns;
  const h=(a:number,b:number)=>terrain.heights[Math.min(b,terrain.rows-1)*w+Math.min(a,w-1)];
  return (h(i,j)*(1-t)+h(i+1,j)*t)*(1-u)+(h(i,j+1)*(1-t)+h(i+1,j+1)*t)*u;
}

export function mappedBuildings(course:T.Group,track:Circuit,media:WorldMedia,solids:SceneSolids,clearance:CourseClearance,venues:CourseClearance,grid:TerrainGrid){
  const night=track.event.light==='night',monaco=track.event.round===8;
  const visible:BuildingFootprint[]=[];
  const piers:T.Matrix4[]=[];
  const walls=[0,1].map(i=>{
    const map=media.buildings[(night?2:0)+i];
    const material=new T.MeshLambertMaterial({map,side:T.DoubleSide,vertexColors:true,
      emissiveMap:night?map:null,emissive:night?0xffecd3:0,emissiveIntensity:i===0?1.08:.62});
    material.onBeforeCompile=shader=>{
      ridgeHaze(shader);
      if(!night)return;
      shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        vec2 unit=floor(vMapUv*vec2(6.,10.));
        float room=fract(sin(dot(unit,vec2(46.71,7.91)))*728.34);
        float floorLight=fract(sin(unit.y*1.91)*91.77);
        float lit=smoothstep(.24,.73,room*.76+floorLight*.24);
        float warm=step(.29,fract(floorLight*37.21));
        vec3 cool=vec3(.36,.78,1.52)*dot(totalEmissiveRadiance,vec3(.42,.46,.12));
        totalEmissiveRadiance=mix(cool,totalEmissiveRadiance,warm)*(.082+lit*1.31)*vColor.rgb;
      `);
    };
    return new Surface(course,material,300);
  });
  const roofs=new Surface(course,new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true}),300);
  const outlines=new Surface(course,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}),350);
  roofs.material.onBeforeCompile=outlines.material.onBeforeCompile=ridgeHaze;
  const led=[0xffc674,0x779fea,0x95e8fa,0xf36652].map(t=>new T.Color(t).multiplyScalar(2.1));
  for(const [index,[bottom,height,station,rings]] of media.footprints.entries()){
    const road=track.points[station];
    const contours=rings.map(r=>{
      const vs=[];for(let i=0;i<r.length;i+=2)vs.push(new T.Vector2(r[i],r[i+1]));return vs;
    });
    const outer=contours[0];if(outer.length<3)continue;
    const center=outer.reduce((a,v)=>a.add(v),new T.Vector2()).divideScalar(outer.length);
    const dist=Math.hypot(road[0]-center.x,road[2]-center.y);
    const blend=clamp((dist-20)/95,0,1);
    const terrain=terrainHeight(track.terrain,center.x,center.y);
    const base=road[1]*(1-blend)+terrain*blend-1.1,top=base+height;
    const bottomAt=(a:T.Vector2,b:T.Vector2)=>bottom?base+bottom:Math.min(base-6,groundHeight(grid,a.x,a.y)-1,groundHeight(grid,b.x,b.y)-1);
    if(contours.some(ring=>ring.some((a,i)=>{
      const b=ring[(i+1)%ring.length];
      const x=(a.x+b.x)/2,z=(a.y+b.y)/2,yaw=Math.atan2(b.x-a.x,a.y-b.y),length=a.distanceTo(b);
      const y=bottomAt(a,b);
      return clearance.intersects(x,z,yaw,.12,length,y,top)||venues.intersects(x,z,yaw,.12,length,y,top);
    })))continue;
    visible.push(media.footprints[index]);
    const mat=walls[(monaco?index%5===0:index%3!==0)?1:0];
    const tone=monaco?[0xfff9ee,0xeac9b6,0xebeeed,0xdfe9f5,0xffeabc][index%5]:0xffffff;
    const tint=new T.Color(tone).multiplyScalar((night?.59:.79)+.29*Math.sin(index*9)**2);
    const shade=tint.clone().multiplyScalar(night?.68:.51);
    const lit=night&&((height>74&&index%3===1)||track.event.round===18&&bottom===193);
    for(const ring of contours){
      for(let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length],wide=a.distanceTo(b);
        if(wide<.04)continue;
        // Sink the foundation into the coarse terrain mesh on hillsides.
        const y=bottomAt(a,b);
        solids?.edge(a.x,a.y,b.x,b.y,y,top);
        const rise=(top-y)/(monaco?21:28);
        mat.quad([a.x,y,a.y],[b.x,y,b.y],[b.x,top,b.y],[a.x,top,a.y],tint,
          wide/(monaco?27:35),rise,-rise,null,[shade,shade,tint,tint]);
        // Support the upper concourse around the Yas Marina hairpin.
        // Do not place a column in runoff or through a spectator stand.
        if(track.event.round===24&&bottom>0){
          const bays=Math.ceil(wide/14);
          for(let j=0;j<bays;j++){
            const post=a.clone().lerp(b,(j+.5)/bays);
            const ground=Math.min(base,groundHeight(grid,post.x,post.y)-1);
            if([clearance,venues].some(zone=>zone.intersects(post.x,post.y,0,1.6,1.6,ground,y)))continue;
            const pose=new T.Matrix4().makeScale(1.04,y-ground,1.04);
            piers.push(pose.setPosition(post.x,(ground+y)/2,post.y));
          }
        }
        if(lit)outlines.quad([a.x,top,a.y],[b.x,top,b.y],[b.x,top+.67,b.y],[a.x,top+.67,a.y],led[index%4]);
        if(monaco&&dist<120&&wide>4&&height>5){
          // Thin projecting balcony slabs break up near facades in profile.
          const dx=(b.y-a.y)*.65/wide,dz=(a.x-b.x)*.65/wide;
          for(let h=top;h>Math.max(base+2,top-45);h-=3){
            roofs.quad([a.x-dx,h,a.y-dz],[b.x-dx,h,b.y-dz],[b.x+dx,h,b.y+dz],[a.x+dx,h,a.y+dz],tint);
          }
        }
      }
    }
    const triangles=T.ShapeUtils.triangulateShape(outer,contours.slice(1)),vertices=contours.flat();
    const roofTint=new T.Color(monaco?(index%3===0?0xad7d67:0xb6afa3):night?0x353742:0x9a9b94);
    for(const tri of triangles){
      const [a,b,c]=tri.map((i):Point3=>[vertices[i].x,top,vertices[i].y]);
      roofs.quad(a,b,c,c,roofTint);
      if(bottom>0){
        a[1]=b[1]=c[1]=base+bottom;
        roofs.quad(c,b,a,a,shade);
      }
    }
  }
  if(monaco)terraces(course,track,media,grid,clearance,venues,visible,walls[0],roofs);
  const first=course.children.length;
  for(const batch of [...walls,roofs])batch.finish();
  for(let i=first;i<course.children.length;i++)course.children[i].castShadow=true;
  if(piers.length){
    const posts=new T.InstancedMesh(new T.CylinderGeometry(.64,.48,1,10),
      new T.MeshLambertMaterial({color:0xbababa}),piers.length);
    piers.forEach((m,i)=>posts.setMatrixAt(i,m));
    posts.computeBoundingSphere();posts.castShadow=posts.receiveShadow=true;course.add(posts);
  }
  outlines.finish();
  return visible;
}

// The detailed street map ends a few hundred metres from the racing line.
// Populate exposed banks above the harbour without building over any
// surveyed block, spectator area, seawall or stretch of the road below.
function terraces(course:T.Group,track:Circuit,media:WorldMedia,grid:TerrainGrid,clearance:CourseClearance,venues:CourseClearance,mapped:BuildingFootprint[],walls:Surface,roofs:Surface){
  const occupied=new CourseClearance();
  for(const [,,,[ring]] of mapped){
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(let i=0;i<ring.length;i+=2){
      x0=Math.min(x0,ring[i]);x1=Math.max(x1,ring[i]);z0=Math.min(z0,ring[i+1]);z1=Math.max(z1,ring[i+1]);
    }
    occupied.reserve((x0+x1)/2,(z0+z1)/2,0,x1-x0,z1-z0,-100,500);
  }
  const grove:T.Matrix4[][]=[[],[]],pose=new T.Object3D();
  const palette=[0xffeadb,0xfff7f1,0xc6d2e0,0xe5d0b9,0xdbc0af].map(t=>new T.Color(t));
  const roof=[0xab6248,0x896c5d,0xcebfa7,0xac9e93].map(t=>new T.Color(t));
  let seed=9631;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const [x0,z0,x1,z1]=track.bounds;
  for(let row=z0-835;row<z1+840;row+=25)for(let col=x0-840;col<x1+840;col+=29){
    const x=col+rand()*15,z=row+rand()*14,y=groundHeight(grid,x,z);
    if(y<4||y>340||clearance.intersects(x,z,0,87,87,-40,400)||
        venues.intersects(x,z,0,34,34,-40,400)||occupied.intersects(x,z,0,18,18,-40,400))continue;
    const dx=groundHeight(grid,x+11,z)-groundHeight(grid,x-11,z);
    const dz=groundHeight(grid,x,z+11)-groundHeight(grid,x,z-11);
    const slope=Math.hypot(dx,dz);
    if(y>174||slope>13||rand()<.22){
      for(let i=0;i<4;i++){
        const px=x+rand()*14-7,pz=z+rand()*14-7,h=6+rand()*10;
        const pine=i%2===0;
        pose.position.set(px,groundHeight(grid,px,pz)+.39*h,pz);
        pose.scale.set(h*(pine?.33:.87),h,1);pose.updateMatrix();grove[i%2].push(pose.matrix.clone());
      }
      continue;
    }
    const angle=Math.atan2(-dx,dz),w=14+rand()*17,d=11+rand()*8;
    if(occupied.intersects(x,z,angle,w+1,d+1,-40,400))continue;
    occupied.reserve(x,z,angle,w,d,-40,400);
    const point=(i:number,j:number)=>[x+i*w*Math.cos(angle)*.5-j*d*Math.sin(angle)*.5,z+i*w*Math.sin(angle)*.5+j*d*Math.cos(angle)*.5];
    const corners=[point(-1,-1),point(1,-1),point(1,1),point(-1,1)];
    const base=y-slope-5,top=y+9+rand()*(y>80?13:23);
    const tint=palette[Math.floor(rand()*palette.length)];
    for(let i=0;i<4;i++){
      const [ax,az]=corners[i],[bx,bz]=corners[(i+1)%4];
      const rise=(top-base)/21;
      walls.quad([ax,base,az],[bx,base,bz],[bx,top,bz],[ax,top,az],tint,(i%2?d:w)/27,rise,-rise);
    }
    const [a,b,c,last]=corners.map(([x,z]):Point3=>[x,top,z]);
    roofs.quad(a,b,c,last,roof[Math.floor(rand()*roof.length)]);
  }
  grove.forEach((list,i)=>treeGrove(course,list,media.kit.circuit['canopy'+i],0x97a89c,false,550));
}
