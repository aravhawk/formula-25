import type {DriverView} from './driver-view.ts';
import type {WorldMedia} from './world.ts';
import type {SceneSolids} from './solids.ts';
import type {WetRoad} from './wet-road.ts';
import {clearingSky,panorama} from './clearing-sky.ts';
import {floodlights} from './floodlights.ts';
import {palms,canopies,sakhirTower} from './gulf.ts';
import {surfaceY,type Circuit,type Point3,type RoadSample} from './circuit.ts';
import * as T from 'three';
import {clamp,mod,colors} from './data.ts';
import {CourseClearance} from './course-clearance.ts';
import {Surface,instanceTiles} from './track-mesh.ts';
import {woodland,buildingShade,tracksideTrees,vergeGrass,ridgeHaze} from './landscape.ts';
import {architecture} from './architecture.ts';
import {mappedBuildings} from './buildings.ts';
import {raceBoards,rubberDeposits,runoffMap,trackLighting,startGantry} from './track-detail.ts';
import {hasKerb,KERB_WIDTH,APRON_WIDTH,gravelRounds,shelter} from './surface.ts';
import {monacoGallery} from './monaco.ts';
import {terrainGrid} from './terrain.ts';
import {harbour} from './harbour.ts';
import {pitStrip,type GrandPrix} from './racing.ts';
import {distanceBoards} from './race-guide.ts';
import {pitBay,boxStation,PIT_LINE,PIT_LIMIT,PIT_EXIT,exitStripe} from './pit-lane.ts';
import {bridges,marshalPosts,flags} from './venue.ts';
import {observationWheel,marinaBay} from './skyline.ts';

export type CanvasMap=typeof canvasMap;
export type CourseBox=(station:number,offset:number,y:number,width:number,height:number,depth:number,tint:T.ColorRepresentation)=>void;
export type Fits=(station:number,offset:number,width:number,depth:number,y?:number,height?:number)=>boolean;
export type Outward=(station:number,offset:number,width:number,depth:number)=>number|null;
type Stand=(station:number,side:number,length:number)=>void;
type TrackLabel=(station:number,offset:number,h:number,text:string,w:number,height:number,bg?:string,fg?:string)=>void;

export function canvasMap(w:number,h:number,draw:(ctx:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;draw(canvas.getContext('2d')!);
  const t=new T.CanvasTexture(canvas);t.colorSpace=T.SRGBColorSpace;return t;
}
function random(seed:number){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
class Ribbon {
  pos:number[]=[];
  col:number[]=[];
  uv:number[]=[];
  index:number[]=[];
  quad(a:Point3,b:Point3,c:Point3,d:Point3,color:T.Color,u=1,v=1,offset=0){
    const n=this.pos.length/3;
    this.pos.push(...a,...b,...c,...d);
    for(let i=0;i<4;i++)this.col.push(color.r,color.g,color.b);
    this.uv.push(0,offset,u,offset,u,v+offset,0,v+offset);
    this.index.push(n,n+1,n+3,n+1,n+2,n+3);
  }
  mesh(material:T.Material){
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.pos,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.col,3));g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.index);g.computeVertexNormals();return new T.Mesh(g,material);
  }
}
const pt=(f:RoadSample,o:number,h=0):Point3=>[f.x+f.nx*o,surfaceY(f,o)+h,f.z+f.nz*o];
const color=(hex:T.ColorRepresentation)=>new T.Color(hex);
export function scenery(scene:T.Scene,track:Circuit,media:WorldMedia,software:boolean,solids:SceneSolids,ultra=false,water=0,wetRoad:WetRoad|null=null,changing=false){
  const e=track.event,L=track.length,w=track.width,rand=random(2025+e.round*81);
  const urban=track.urban;
  const sand=['desert','dunes'].includes(e.land),night=e.light==='night',dusk=e.light==='dusk';
  function skyMap(water:number){
    if(!night&&!dusk&&!water)return media.sky;
    const sky=canvasMap(2048,1024,c=>{
      const grad=c.createLinearGradient(0,80,0,545);
      const shades=night?['#020411','#101628','#464b63']:water?['#1e2d40','#69798a','#c2c8cb']:['#254365','#948899','#ffbd84'];
      shades.forEach((v,i)=>grad.addColorStop(i/2,v));
      c.fillStyle=grad;c.fillRect(0,0,2048,1024);
      c.globalCompositeOperation=water?'luminosity':'soft-light';c.globalAlpha=night?.18:water?.35:.78;
      c.drawImage(media.sky.image,0,0,2048,1024);c.globalAlpha=1;c.globalCompositeOperation='source-over';
      if(night){
        for(const [x,shade] of [[120,'#ffab64'],[790,'#f89472'],[1420,'#5e8ad3']] as const){
          c.save();c.translate(x,525);c.scale(1,.21);
          const halo=c.createRadialGradient(0,0,0,0,0,370);
          halo.addColorStop(0,shade+'a1');halo.addColorStop(.58,shade+'2f');halo.addColorStop(1,shade+'00');
          c.fillStyle=halo;c.fillRect(-370,-370,740,740);c.restore();
        }
      }
      if(water&&!night){c.fillStyle='rgba(55,69,83,'+water*.28+')';c.fillRect(0,0,2048,1024);}
    });sky.mapping=T.EquirectangularReflectionMapping;return sky;
  }
  const sky=skyMap(water);
  const forest=e.land==='forest'||e.land==='island';
  const azimuth=({7:-1.22,13:2.64,16:1.09} as Record<number,number>)[e.round]??-1;
  const sunlight=new T.Vector3(57*Math.sin(azimuth),dusk?12:forest?21:36,-57*Math.cos(azimuth));
  scene.background=sky;
  // Keep the panorama's bright bank of clouds on the sunward side.
  scene.backgroundRotation.y=.59-Math.atan2(sunlight.z,sunlight.x);
  scene.fog=new T.FogExp2(night?0x3e465b:water?0xa1aeb7:dusk?0xe3b393:0xc4d0d8,
    (night?.00139:forest?.00177:.00136)+water*(night?.0022:.003));
  const hemisphere=new T.HemisphereLight(night?0xbacdfc:water?0xe1ecfb:0xc8deff,night?0x363d4e:0x928879,night?(software?1.64:1.07):water?1.98:1.27);
  scene.add(hemisphere);
  const sun=new T.DirectionalLight(night?0xe2ebff:water?0xd5e1e9:dusk?0xffb06f:forest?0xffd099:0xffe2bc,
    night?(software?1.8:.82):water?1.5-.95*water:dusk?4.28:forest?5.84:4.1);
  sun.position.copy(sunlight);scene.add(sun,sun.target);
  sun.castShadow=!software&&!night&&water<.8;
  if(sun.castShadow){Object.assign(sun.shadow.camera,{left:-54,right:54,top:65,bottom:-52,near:-120,far:210});
    sun.shadow.camera.updateProjectionMatrix();
    // The renderer refreshes the map on the frames World asks for.
    sun.shadow.autoUpdate=false;sun.shadow.needsUpdate=true;sun.shadow.normalBias=.026;sun.shadow.bias=-.00018;}
  scene.environment=software?null:(night||dusk||water?sky:media.hdr);
  scene.environmentIntensity=night?.46:dusk?.56:water?.61:.34;
  const course=new T.Group();course.userData.cpu=media.cpu;scene.add(course);
  const surface=(hex:T.ColorRepresentation)=>new T.Color(hex),white=surface('#deddd6'),red=surface('#bc3938');
  const grass=surface(sand?'#f3d2a7':urban?'#aaaca1':'#a7d58f');
  const edging=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  const roadOptions={map:media.asphalt,vertexColors:true,color:water?0x999fa6:0xb8bdc3};
  const roadMat=software?new T.MeshPhongMaterial({...roadOptions,shininess:water?70:6,specular:water?0x444950:0x080909}):
    new T.MeshStandardMaterial({...roadOptions,bumpMap:media.asphalt,bumpScale:water?.021:.012,roughness:water?.48:.86,envMapIntensity:water?.55:.09});
  wetRoad?.bind(roadMat);
  if(roadMat instanceof T.MeshStandardMaterial){
    const wet=roadMat.onBeforeCompile.bind(roadMat);
    roadMat.customProgramCacheKey=()=>wetRoad?'aggregate-wet':'aggregate-dry';
    roadMat.onBeforeCompile=(shader,renderer)=>{
      wet(shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        vec2 fine=vMapUv*vec2(7.41,6.83),coarse=vMapUv*vec2(.38,.19);
        float gravel=texture2D(map,fine).g;
        float patching=texture2D(map,coarse).g;
        float pressed=smoothstep(.49,.82,vColor.g);
        diffuseColor.rgb*=clamp(.74+gravel*1.54+patching*.92,.68,1.4);
      `).replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        roughnessFactor=clamp(roughnessFactor+.18*(pressed-.63)+.21*(gravel-patching),.16,.96);
        float textureHeight=.4*gravel+.12*patching;
        normal=perturbNormalArb(-vViewPosition,normal,
          vec2(dFdx(textureHeight),dFdy(textureHeight))*roughnessFactor,faceDirection);
      `);
    };
  }
  if(!night&&!changing)panorama(scene,sky,sky,sunlight,water);
  const weather=changing?clearingSky(scene,sky,night?sky:skyMap(0),sun,hemisphere,roadMat,{water,night,dusk,forest,software}):null;
  const terrainMat=new T.MeshLambertMaterial({map:urban?media.asphalt:sand?media.concrete:media.grass,vertexColors:true,side:T.DoubleSide});
  const road=new Surface(course,roadMat,240),trim=new Surface(course,edging,220),runoff=new Surface(course,terrainMat,240);
  const strip=(batch:Surface,a:RoadSample,b:RoadSample,l:number,r:number,h:number,ink:T.Color,v:number,s=0)=>batch.quad(pt(a,l,h),pt(a,r,h),pt(b,r,h),pt(b,l,h),ink,Math.abs(r-l)/5,v,s);
  const railColor=surface(urban?'#a6afbb':'#b6bcc0'),metalDark=surface('#687276');
  const green=surface([4,6,24].includes(e.round)?'#438fa5':'#468161');
  const kerbColors=({1:['#316934','#d7bf50'],10:['#c53536','#ece9e3'],12:['#252930','#ededeb'],22:['#e04452','#eaeaea'],24:['#398cb7','#e6e6df']} as Record<number,string[]>)[e.round];
  function roadShade(s:number,o:number,rubber:number,f:RoadSample){
    const pool=night?.81+.19*(.5+.5*Math.cos(s*2*Math.PI/lamps!.spacing+o*.085))**2:1;
    const shoulder=(urban?.96:1)*(1-.21*shelter(track,s));
    const edge=1-.29*clamp((Math.abs(o)-w+1.25)/1.25,0,1);
    const patch=1+.05*Math.sin(s*.091)+.026*Math.sin(s*.33+o*.37);
    const level=(.93-rubber*.34)*pool*shoulder*edge*patch*(1-(software?.57:.17)*shadow(f.x+f.nx*o,f.z+f.nz*o));
    return new T.Color().setRGB(level*.97,level*.99,level);
  }
  const rails=new Surface(course,edging,240);
  const barrier=(map:T.Texture)=>new Surface(course,new T.MeshLambertMaterial({map,side:T.DoubleSide}),240);
  const concrete=barrier(media.concrete),steel=barrier(media.guardrail);
  const boards=raceBoards(course,e),deposits=rubberDeposits(course),lighting=trackLighting(course);
  // Small detail is drawn only as far as it can be resolved from the cockpit.
  const reach=(far:number,usual:number)=>software?0:ultra?far:usual;
  trim.range=reach(700,520);deposits.range=reach(420,320);boards.range=reach(800,650);
  for(const wall of [rails,concrete,steel])wall.range=reach(1100,800);
  const limit=(frame:RoadSample,side:number)=>side>0?frame.rightWall:frame.leftWall;
  const railAt=(frame:RoadSample,side:number)=>side*limit(frame,side);
  const gravel=surface(sand?'#c8ae86':'#c2a98a'),asphalt=surface('#989b9c');
  const paint=runoffMap(media.asphalt,e.round),painted=paint!==media.asphalt;
  const apron=new Surface(course,new T.MeshLambertMaterial({map:paint,vertexColors:true,side:T.DoubleSide}));
  const clearance=new CourseClearance(track),venues=new CourseClearance();
  // Where two parts of a street circuit share a boundary, one part's barrier must not block the other's road.
  const blocked=(s:number,p:Point3,q:Point3)=>clearance.crosses(track,s,p[0],p[1],p[2])||clearance.crosses(track,s,q[0],q[1],q[2])||clearance.crosses(track,s,(p[0]+q[0])/2,(p[1]+q[1])/2,(p[2]+q[2])/2);
  const batches=new Map<T.ColorRepresentation,T.Matrix4[]>(),temp=new T.Object3D();
  // Scenery is placed by offset from one part of the lap, which can put it inside the rails of another part.
  const fits=(s:number,o:number,width:number,depth:number,y=1,height=2)=>{
    const f=track.at(s),[x,middle,z]=pt(f,o,y);
    return !clearance.intersects(x,z,f.yaw,width,depth,middle-height/2,middle+height/2);
  };
  // The nearest offset, moving away from the road, where a footprint stands clear of the whole lap.
  const outward=(s:number,o:number,width:number,depth:number)=>{
    for(const side=Math.sign(o)||1;Math.abs(o)<150;o+=side*3)if(fits(s,o,width,depth))return o;
    return null;
  };
  const box=(s:number,o:number,y:number,width:number,height:number,depth:number,tint:T.ColorRepresentation)=>{
    const f=track.at(s);temp.position.set(...pt(f,o,y));temp.rotation.set(0,-f.yaw,0);temp.scale.set(width,height,depth);temp.updateMatrix();
    // Anything that would still stand inside the rails is left out, picture and solid together.
    if(height>.1&&!fits(s,o,width,depth,y,height))return;
    // Fence posts stand behind the rail, which already stops the car.
    if(height>.1&&Math.min(width,depth)>.1)solids?.box(temp.position.x,temp.position.y,temp.position.z,f.yaw,width,height,depth);
    if(!batches.has(tint))batches.set(tint,[]);batches.get(tint)!.push(temp.matrix.clone());
  };
  const lamps=night||dusk?floodlights(scene,course,track,box,fits,software,canvasMap):null;
  const sample=track.points.filter((_,i)=>i%10===0);
  function space(s:number,o:number,r:number){
    const f=track.at(s),[x,,z]=pt(f,o);
    return !sample.some(p=>(p[0]-x)**2+(p[2]-z)**2<r*r);
  }
  const dem=track.terrain,extentX=dem.bounds[2]-dem.bounds[0],extentZ=dem.bounds[3]-dem.bounds[1];
  const grid=terrainGrid(track,software);
  const ground=new T.PlaneGeometry(extentX,extentZ,grid.columns-1,grid.rows-1).rotateX(-Math.PI/2);
  const vp=ground.attributes.position;
  for(let i=0;i<vp.count;i++){
    vp.setXYZ(i,grid.x0+(i%grid.columns)*grid.dx,grid.heights[i],grid.z0+Math.floor(i/grid.columns)*grid.dz);
  }
  ground.computeVertexNormals();
  const terrain=new T.Mesh(ground,new T.MeshLambertMaterial({map:media.land,color:night?0x677584:0xe4e1d8}));
  // Blend the satellite colour with fine surface detail at track level.
  // The tops of high hills rise out of the densest part of the haze.
  terrain.material.onBeforeCompile=shader=>{
    ridgeHaze(shader);
    if(!software){
      shader.uniforms.detailMap={value:sand?media.concrete:media.grass};
      shader.fragmentShader='uniform sampler2D detailMap;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec3 grain=texture2D(detailMap,vMapUv*451.).rgb;
        float closeUp=1.-smoothstep(150.,740.,length(vViewPosition));
        vec3 detail=clamp(grain*2.5+.56,.53,1.39);
        diffuseColor.rgb*=mix(vec3(1.),detail,closeUp);
      `);
    }
  };
  terrain.receiveShadow=true;
  if(wetRoad)terrain.layers.set(1);
  course.add(terrain);
  harbour(course,track,grid,clearance,canvasMap,water);
  const signs=new Map();
  const label=(s:number,o:number,h:number,text:string,width:number,height:number,bg='#14212a',fg='#faf9ef')=>{
    const key=text+bg+fg;
    if(!signs.has(key)){
      const res=Math.max(96,Math.round(512*height/width));
      const tex=canvasMap(512,res,c=>{
        c.fillStyle=bg;c.fillRect(0,0,512,res);c.fillStyle=fg;c.textAlign='center';
        c.strokeStyle=fg;c.lineWidth=7;c.strokeRect(9,9,494,res-18);
        c.font='800 '+Math.round(res*.78)+'px "Saira",sans-serif';c.fillText(text,256,res*.77,456);
      });
      tex.anisotropy=4;
      signs.set(key,new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map:tex})));
    }
    const m=signs.get(key).clone();
    const f=track.at(s);m.position.set(...pt(f,o,h));m.rotation.y=-f.yaw;course.add(m);
    // The blank metal backs of the boards are visible in the mirrors.
    box(s+.045,o,h,width,height,.074,'#737d83');
    box(s+.12,o,h/2,.085,h,.09,'#667075');
  };
  // Grid boxes, timing gantry, garages and the painted speed-limit line in the pits.
  for(let i=0;i<20;i++){const s=-8*(i+1),o=i%2?2.45:-2.45;
    box(s+2.52,o,.033,2.6,.022,.14,'#e3e3ce');
    for(const side of [-1,1])box(s+2.03,o+side*1.24,.035,.095,.026,1.11,'#e3e3ce');}
  for(let i=0;i<36;i++)for(let j=0;j<2;j++)box(j*.36,((i+.5)/36-.5)*w*2,.024,2*w/36,.011,.36,(i+j)%2?'#f3f3e6':'#23262b');
  const gridLights=startGantry(course,track,box);
  for(const [start] of track.zones){
    if(start>1)strip(trim,track.at(start),track.at(start+.18),-w,w,.016,white,1);
  }
  for(const {at} of track.detectors){
    strip(trim,track.at(at),track.at(at+.08),-w,w,.011,surface('#282b30'),1);
  }
  const pitStart=track.at(-PIT_LINE);
  strip(trim,pitStart,track.at(-PIT_LINE+.36),w+.25,w+6.6,.037,white,1);
  strip(trim,track.at(PIT_EXIT),track.at(PIT_EXIT+.36),exitStripe(track,PIT_EXIT),w,.028,white,1);
  label(-PIT_LINE,pitStart.rightWall+.75,1.78,String(Math.round(PIT_LIMIT*3.6)),1.5,1.2,'#bb1d21');
  for(const team of new Set(e.grid.map(car=>car.team))){
    const s=boxStation(e,team),o=pitBay(track);
    for(const side of [-1,1]){
      box(s,o+side*1.55,.027,.10,.012,6.8,'#e5e7e1');
      for(const axle of [-1.77,1.8])box(s+axle,o+side*1.21,.028,.75,.015,.12,'#ffe475');
    }
    box(s+3.35,o,.026,3.20,.014,.12,'#e5e7e1');
    box(s+3.67,o,.024,3.20,.014,.47,colors[team]);
  }
  const facadeFace=new Surface(course,new T.MeshBasicMaterial({map:media.pit,side:T.DoubleSide,color:night?0xa5bad2:water?0xb8c1ca:0xdfdfdc}));
  const crowdMat=new T.MeshBasicMaterial({map:media.crowd,side:T.DoubleSide,color:night?0x999fb0:water?0x9da2ab:0xb8b9b8});
  const balconies=new Surface(course,crowdMat);
  for(let s=-252;s<96;s+=18){
    if(!space(s,w+19,w+4)||!fits(s,w+19,10.1,18.05,3.9,7.8))continue;
    const a=track.at(s-9),b=track.at(s+9),o=w+14.45,f=track.at(s);
    const [x,y,z]=pt(f,w+16);
    venues.reserve(x,z,f.yaw,19,20,y-1,y+9);
    box(s,w+19,3.9,8.8,7.8,17.95,'#999ea0');
    facadeFace.quad(pt(a,o,.04),pt(b,o,.04),pt(b,o,7.9),pt(a,o,7.9),white,.50,1,0,
      [(s+252)/36,0,(s+270)/36,0,(s+270)/36,1,(s+252)/36,1]);
    box(s,w+18.2,8.04,10.1,.27,18.05,'#a9b5bb');
    box(s,w+13.3,3.74,1.94,.23,18,'#87959f');
    box(s,w+13.04,8.05,.22,.52,18,'#353d47');
    box(s,w+12.5,4.09,.14,.53,18,'#192539');
    if(night||dusk)box(s,w+12.48,3.61,.11,.08,17.4,'light');
    for(let j=-8.7;j<9;j+=6)box(s+j,w+14.16,1.82,.48,3.55,.32,'#636973');
    box(s,w+8.9,1.32,1.4,2.6,5.9,'#35404a');
    box(s,w+8.5,2.63,2.6,.14,6.2,'#78858f');
    if(e.round===8){
      // The swimming pool section sees the harbour side of the paddock.
      const edge=w+23.49;
      const p=(d:number,h:number,offset=0):Point3=>{
        const [x,y,z]=pt(f,edge+offset,h);
        return [x+f.nz*d,y,z-f.nx*d];
      };
      concrete.quad(p(-9.3,-9),p(9.3,-9),p(9.3,0),p(-9.3,0),white,2,3);
      facadeFace.quad(p(-9.3,0),p(9.3,0),p(9.3,7.87),p(-9.3,7.87),white,.5,1);
      for(const h of [2.52,5.27]){
        box(s,edge+.51,h,1.61,.25,18.28,'#d4d2cc');
        balconies.quad(p(-9.2,h+.14,.9),p(9.2,h+.14,.9),p(9.2,h+1.97,.9),p(-9.2,h+1.97,.9),white,1.25,.19,(s%4)*.17);
        box(s,edge+1.28,h+.96,.06,.065,18.36,'#ece6e0');
      }
      box(s,edge+.56,7.96,2.5,.31,18.4,'#c8c7be');
      boards.quad(p(-9,1.12,1.03),p(9,1.12,1.03),p(9,2.41,1.03),p(-9,2.41,1.03),white,1,1);
    }
  }
  facadeFace.finish();balconies.finish();
  const gulf=[4,5,23,24].includes(e.round);
  const tents=gulf?canopies(course):null;
  const masts:Point3[]=[];
  const spectators:T.Matrix4[]=[],jerseys:T.Color[]=[];
  const crowdRand=random(457);
  const trusses:T.Matrix4[]=[];
  function stand(s:number,side:number,len:number){
    const f=track.at(s);
    let o=side*(limit(f,side)+13);
    while(Math.abs(o)<105){
      const [x,y,z]=pt(f,o);
      if(!clearance.intersects(x,z,f.yaw,18,len+4,y-1,y+9))break;
      o+=side*5;
    }
    if(Math.abs(o)>=105)return;
    const [x,y,z]=pt(f,o);
    venues.reserve(x,z,f.yaw,21,len+5,y-1,y+9);
    // A single rigid stand. Following the bend with its supports would put
    // the posts inside the road on the opposite side of a tight corner.
    const place=(along:number,across:number,height:number):Point3=>{
      const [x,y,z]=pt(f,o+across,height);
      return [x+f.nz*along,y,z-f.nx*along];
    };
    const part=(along:number,across:number,y:number,width:number,height:number,depth:number,tint:T.ColorRepresentation)=>{
      temp.position.set(...place(along,across,y));temp.rotation.set(0,-f.yaw,0);
      temp.scale.set(width,height,depth);temp.updateMatrix();
      solids?.box(temp.position.x,temp.position.y,temp.position.z,f.yaw,width,height,depth);
      if(!batches.has(tint))batches.set(tint,[]);batches.get(tint)!.push(temp.matrix.clone());
    };
    const seating=new Ribbon();
    // Upright rows prevent spectators stretching lengthwise at a grazing angle.
    for(let i=0;i<8;i++){
      const across=side*(-5+i*1.29),y=.87+i*.74;
      seating.quad(place(-len/2,across,y),place(len/2,across,y),place(len/2,across+side*.32,y+1.27),place(-len/2,across+side*.32,y+1.27),white,len/13,.145,i*.117);
      part(0,across+side*.61,y-.05,1.35,.13,len,'#485469');
      if(!software)for(let j=-len*.48;j<len*.48;j+=.62){
        if(crowdRand()<.28)continue;
        const height=.42+.18*crowdRand();
        temp.position.set(...place(j,across+side*.26,y+1.01));temp.rotation.set(0,-f.yaw,0);
        temp.scale.set(.32,height,.47);temp.updateMatrix();spectators.push(temp.matrix.clone());
        jerseys.push(new T.Color([0xc43a2f,0xb0bfcd,0x233345,0x617188,0xee9434][Math.floor(5*crowdRand())]));
        temp.position.y+=height*.5+.07;temp.scale.set(.19,.255,.188);temp.updateMatrix();
        spectators.push(temp.matrix.clone());jerseys.push(new T.Color(0x492f26));
      }
    }
    course.add(seating.mesh(crowdMat));
    part(0,-side*5,.54,.4,1.08,len,'#7f8991');
    part(0,side*2.4,8.25,13,.38,len+2,'#c4c8c6');
    for(const along of [-.45,0,.45]){
      part(along*len,side*4,4,.24,8,.24,'#66727a');
      part(along*len,0,7.92,11,.2,.14,'#707d85');
      if(!software)for(let j=0;j<12;j++){
        temp.position.set(...place(along*len,(j-5.5)*.88,7.59));
        temp.rotation.set(0,-f.yaw,j%2?.57:-.57,'YXZ');temp.scale.set(1.07,.065,.073);
        temp.updateMatrix();trusses.push(temp.matrix.clone());
      }
      part(along*len,-side*5.65,3.98,.117,7.96,.117,'#79848c');
      for(let i=0;i<13;i++)part(along*len,side*(-5.6+i*.83),.93+i*.47,.88,.1,1.05,'#92969b');
    }
    part(0,-side*4.14,8.08,.16,.55,len+2,'#b6c0c5');
    part(0,-side*4.18,7.84,.19,.16,len+2,boardColor);
    part(0,-side*5.74,1.66,.065,.065,len,'#aab3bb');
    for(let i=0;i<12;i++)part(len*((i+.5)/12-.5),-side*5.74,1.16,.055,1,.055,'#a9aeb3');
    for(let i=-5;i<=5;i+=2)part(len*i/12,0,7.75,10.8,.14,.11,'#59646e');
    if(s<115||s>L-250)tents?.stand(place,len,side);
    if(media.flag&&len>=28){
      for(const along of [-.40,.40]){
        part(len*along,side*3,10.06,.09,3.65,.09,'#d6d9df');
        masts.push(place(len*along,side*3,11.79));
      }
    }
  }
  const boardColor=night?'#325586':'#c53d37';
  for(let s=-130;s<100;s+=33)stand(s,-1,32);
  if(!urban)for(let i=1;i<=10;i++){const s=L*i/11;stand(s,i%2?1:-1,30+rand()*25);}
  if(e.round===8)for(let i=0;i<5;i++)stand(L*.67+i*34,-1,33);
  // Windows retain their own illumination at the floodlit street venues.
  const cubes=new T.BoxGeometry(1,1,1);
  landmarks(track,box,stand,label,outward);
  tents?.finish();
  if(e.round===4)sakhirTower(course,track,venues,solids,outward);
  const site=architecture(course,track,media,grid,venues,solids);
  const wheel=observationWheel(course,track);
  const wind=flags(course,track,masts,media.flag,software);
  bridges(course,track,clearance,venues,box,canvasMap);
  const signals=marshalPosts(course,track,clearance,venues,box,canvasMap);
  const gallery=e.round===8&&monacoGallery(scene,course,track,canvasMap,box,lighting,sun,hemisphere,software);
  const footprints=e.round===18?marinaBay(media.footprints):site?.footprints;
  const blocks=footprints?{...media,footprints}:media;
  const buildings=mappedBuildings(course,track,blocks,solids,clearance,venues,grid);
  const shadow=night?()=>0:buildingShade(track,buildings,sunlight);
  for(let i=0;i<track.points.length;i++){
    const s=i*track.step,a=track.at(s),b=track.at(s+track.step),inPit=pitStrip(s,L);
    const lanes=(f:RoadSample)=>[-w,clamp(f.line-1.65,-w+.08,w-2),f.line-.7,f.line+.7,clamp(f.line+1.65,-w+2,w-.08),w];
    const lo=lanes(a),hi=lanes(b),wear=[0,.8,1,1,.8,0];
    for(let j=0;j<lo.length-1;j++){
      const uv=[lo[j]/6,s/6,lo[j+1]/6,s/6,hi[j+1]/6,(s+track.step)/6,hi[j]/6,(s+track.step)/6];
      road.quad(pt(a,lo[j]),pt(a,lo[j+1]),pt(b,hi[j+1]),pt(b,hi[j]),white,1,1,0,uv,
        [roadShade(s,lo[j],wear[j],a),roadShade(s,lo[j+1],wear[j+1],a),
         roadShade(s+track.step,hi[j+1],wear[j+1],b),roadShade(s+track.step,hi[j],wear[j],b)],
        wetRoad?[lo[j]-a.line,lo[j+1]-a.line,hi[j+1]-b.line,hi[j]-b.line]:null);
    }
    for(const side of [-1,1]){
      const pit=side===1&&inPit,r=railAt(a,side),endR=railAt(b,side);
      if(limit(a,side)>track.barrier+1.1){
        const gravelTrap=gravelRounds.has(e.round);
        const inner=side*(w+APRON_WIDTH),tile=painted?32:4,v0=s/tile,v1=(s+track.step)/tile;
        const ink=painted?white:gravelTrap?gravel:asphalt;
        apron.quad(pt(a,inner,-.025),pt(a,r,-.025),pt(b,endR,-.025),pt(b,inner,-.025),ink,
          1,1,0,[0,v0,Math.abs(inner-r)/tile,v0,Math.abs(inner-endR)/tile,v1,0,v1]);
      }
      const lip=urban?.43:pit?.9:15;
      const ra=r+side*lip,rb=endR+side*lip,depth=urban?-.016:-.055;
      runoff.quad(pt(a,side*w,depth),pt(a,ra,depth),pt(b,rb,depth),pt(b,side*w,depth),grass,
        (Math.abs(ra)-w)/5,track.step/6,s/6);
      if(urban){
        // A retaining wall supports the upper road on stacked hairpins.
        // Leave a clear span where a different road actually passes below.
        const mid=track.at(s+track.step/2),[x,y,z]=pt(mid,(ra+rb)/2);
        if(!clearance.intersects(x,z,mid.yaw,.15,track.step*1.25,y-22,y-1.9)){
          concrete.quad(pt(a,ra,-22),pt(b,rb,-22),pt(b,rb,depth),pt(a,ra,depth),white,1,1,0,
            [s/9,0,(s+track.step)/9,0,(s+track.step)/9,5,s/9,5]);
        }
      }
      if(pit){
        road.quad(pt(a,w,.006),pt(a,w+7,.006),pt(b,w+7,.006),pt(b,w,.006),surface('#a7a8a6'),7/5,track.step/6,s/6,
          null,null,wetRoad?[w,w+7,w+7,w]:null);
        if(s<PIT_EXIT){
          const from=exitStripe(track,s),to=exitStripe(track,s+track.step);
          trim.quad(pt(a,from,.025),pt(a,from+.15,.025),pt(b,to+.15,.025),pt(b,to,.025),white);
        }else if(s>L-PIT_LINE)strip(trim,a,b,w+.22,w+.37,.025,white,1);
        strip(trim,a,b,w+6.15,w+6.29,.02,surface('#edc13c'),1);
      }
      if(!pit||s<61||s>PIT_EXIT)strip(trim,a,b,side*(w-.16),side*(w-.02),.018,white,1);
      if(!pit&&hasKerb(a.curvature,side)){
        for(let tooth=0;tooth<3;tooth++){
          const start=tooth===0?a:track.at(s+track.step*tooth/3),end=tooth===2?b:track.at(s+track.step*(tooth+1)/3);
          const tint=kerbColors?surface(kerbColors[(i+tooth)%2]):(i+tooth)%2?red:white;
          trim.quad(pt(start,side*w,.012),pt(start,side*(w+KERB_WIDTH),.082),pt(end,side*(w+KERB_WIDTH),.072),pt(end,side*w,.012),tint);
        }
        if(!urban)strip(trim,a,b,side*(w+KERB_WIDTH),side*(w+APRON_WIDTH),.006,green,1);
      }
      if(solids){
        const start=pt(a,r),end=pt(b,endR);
        if(!blocked(s,start,end))solids.edge(start[0],start[2],end[0],end[2],Math.min(start[1],end[1]),Math.max(start[1],end[1])+.91,s);
      }
      if(urban||pit){
        concrete.quad(pt(a,r,.02),pt(b,endR,.02),pt(b,endR,.91),pt(a,r,.91),white,track.step/11,1,0,[s/11,0,(s+track.step)/11,0,(s+track.step)/11,1,s/11,1]);
        rails.quad(pt(a,r,.91),pt(a,r+side*.33,.91),pt(b,endR+side*.33,.91),pt(b,endR,.91),railColor);
      }else{
        rails.quad(pt(a,r+.06*side,.16),pt(b,endR+.06*side,.16),pt(b,endR+.06*side,.74),pt(a,r+.06*side,.74),metalDark);
        steel.quad(pt(a,r,.15),pt(b,endR,.15),pt(b,endR,.76),pt(a,r,.76),white,track.step/8,1,0,[s/8,0,(s+track.step)/8,0,(s+track.step)/8,1,s/8,1]);
      }
      if(!pit&&(s<140||s>L-230||Math.floor(s/115)%4===0)){
        const height=urban?.90:1.04,base=urban?.035:.16;
        const u=-side*s/10,v=-side*(s+track.step)/10;
        boards.quad(pt(a,r-side*.055,base),pt(b,endR-side*.055,base),pt(b,endR-side*.055,height),pt(a,r-side*.055,height),white,
          track.step/9,1,0,[u,0,v,0,v,1,u,1]);
      }
    }
    const j=(i+4)%track.points.length;
    if(track.telemetrySpeed[i]-track.telemetrySpeed[j]>3){
      for(const side of [-1,1]){
        const o=a.line+side*.79,other=b.line+side*.79;
        deposits.quad(pt(a,o-.20,.006),pt(a,o+.20,.006),pt(b,other+.20,.006),pt(b,other-.20,.006),white,1,track.step/5,s/5);
      }
    }
  }
  for(const surface of [road,trim,runoff,apron,rails,concrete,steel,boards,deposits])surface.finish();
  if(wetRoad)for(const o of course.children){
    if(!(o instanceof T.Mesh))continue;
    if(o.material===roadMat||o.material===apron.material||o.material===terrainMat||o.material===deposits.material)o.layers.set(1);
  }
  woodland(course,track,media,rand,software);
  if(gulf)palms(course,track,grid,rand,clearance,venues,solids,software,canvasMap);
  else tracksideTrees(course,track,media,grid,rand,clearance,venues,solids,sunlight,software,water);
  if(!software)vergeGrass(course,track,rand);
  // Fences and light standards are placed in road space so they follow elevation.
  const fenceTex=canvasMap(64,64,c=>{c.strokeStyle='#78838a';c.lineWidth=1.8;c.beginPath();c.moveTo(0,0);c.lineTo(64,64);c.moveTo(64,0);c.lineTo(0,64);c.stroke();});
  fenceTex.wrapS=fenceTex.wrapT=T.RepeatWrapping;
  const fence=new Surface(course,new T.MeshBasicMaterial({map:fenceTex,transparent:true,opacity:.45,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),240);
  fence.range=reach(620,480);
  for(let i=0;i<track.frames.length;i++){
    const s=i*track.step,a=track.at(s),b=track.at(s+track.step);
    for(const side of [-1,1]){
      const o=side*(limit(a,side)+.4),endO=side*(limit(b,side)+.4);
      const start=pt(a,o),end=pt(b,endO);
      const ha=clearance.fenceHeight(track,s,start),hb=clearance.fenceHeight(track,mod(s+track.step,L),end);
      // Build the post on the mesh itself. On a curve a separate footprint
      // can be rejected by the wider adjacent rail, leaving wire in midair.
      if(!clearance.crosses(track,s,...start)){
        const foot=pt(a,o-.054*side,.52),back=pt(a,o+.063*side,.52);
        const top=(p:Point3):Point3=>[p[0],start[1]+ha+.04,p[2]];
        rails.quad(foot,back,top(back),top(foot),metalDark);
        const l:Point3=[foot[0]-.054*a.nz,foot[1],foot[2]+.054*a.nx],r:Point3=[foot[0]+.054*a.nz,foot[1],foot[2]-.054*a.nx];
        rails.quad(l,r,top(r),top(l),railColor);
      }
      for(const dh of [0,.42])rails.quad(pt(a,o,ha-dh),pt(b,endO,hb-dh),pt(b,endO,hb-dh-.044),pt(a,o,ha-dh-.044),metalDark);
      if(!blocked(s,start,end))solids?.edge(start[0],start[2],end[0],end[2],Math.min(start[1],end[1]),Math.max(start[1]+ha,end[1]+hb),s);
      fence.quad(pt(a,o,.67),pt(b,endO,.67),pt(b,endO,hb),pt(a,o,ha),white,track.step*4.6,12);
    }
  }
  fence.finish();rails.finish();lighting.finish();
  for(const z of track.zones){label(z[0],-track.at(z[0]).leftWall-1,1.8,'DRS',2.8,1,'#f3f1ed','#222a32');}
  const protection:T.Matrix4[][]=[[],[],[]];
  const protectedAt=new Set<number>();
  for(const {at,side,metres} of distanceBoards(track)){
    if(metres===50&&!software){
      // The existing solid edge remains the inside face of the barrier.
      for(let i=0;i<32;i++){
        const type=urban||i<12?1:0,s=at+49+i*(type?1.41:.736);
        const offset=-side*(track.wallAt(s,-side)+(type?.33:.38));
        if(pitStrip(s,L)||!fits(s,offset,.73,1.45))continue;
        const key=Math.round(s*2);
        if(protectedAt.has(key))continue;
        protectedAt.add(key);
        temp.position.set(...track.position(s,offset));temp.rotation.set(0,-track.at(s).yaw,0);
        temp.scale.setScalar(1);temp.updateMatrix();protection[type].push(temp.matrix.clone());
      }
      if(!urban&&['forest','alpine','hills'].includes(e.land)){
        for(let j=0;j<12;j++){
          const s=at+j*6,o=side*(track.wallAt(s,side)+7);
          if(!fits(s,o,6,6))continue;
          temp.position.set(...track.position(s,o,-.14));
          temp.rotation.set(0,j*1.68,0);temp.scale.setScalar(1.2+Math.sin(j)*.64);
          temp.updateMatrix();protection[2].push(temp.matrix.clone());
        }
      }
    }
    label(at,side*(track.wallAt(at,side)+.78),1.76,String(metres),1.7,1.15,'#faf9e9','#10151d');
  }
  for(const [i,key] of ['impact','module','rocks'].entries()){
    const colors=protection[i].map((_,j)=>new T.Color(i===0?0x22262a:i===2?0x877f71:j%6<3?0xc73228:0xd4d2c6));
    instanceTiles(course,media.kit.circuit[key],new T.MeshLambertMaterial(),protection[i],colors,true);
  }
  if(spectators.length){
    const start=course.children.length;
    instanceTiles(course,new T.IcosahedronGeometry(.56,0),new T.MeshLambertMaterial(),spectators,jerseys);
    for(let i=start;i<course.children.length;i++)course.children[i].userData.range=140;
    instanceTiles(course,cubes,new T.MeshLambertMaterial({color:0xb2b6b9}),trusses,null,true);
  }
  const matrices:T.Matrix4[]=[],tints:T.Color[]=[],batch=media.cpu?'box':null;
  for(const [tint,list] of batches){
    if(tint==='light'){instanceTiles(course,cubes,new T.MeshBasicMaterial({color:0xfff5da}),list,null,false,150,batch);continue;}
    matrices.push(...list);tints.push(...list.map(()=>color(tint)));
  }
  instanceTiles(course,cubes,new T.MeshLambertMaterial(),matrices,tints,true,150,batch);
  const bounded:{o:T.Mesh;sphere:T.Sphere}[]=[];
  for(const o of course.children){
    if(!(o instanceof T.Mesh))continue;
    if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
    o.updateMatrix();
    const sphere=(o instanceof T.InstancedMesh?o.boundingSphere:o.geometry.boundingSphere)!.clone().applyMatrix4(o.matrix);
    if(sphere.radius<600)bounded.push({o,sphere});
  }
  course.updateMatrixWorld(true);
  course.traverse(o=>{o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false;});
  let lastX=Infinity,lastZ=Infinity;
  const update=(eye:DriverView,lights:number,distance:number,clock:number,dryLine:number,game:GrandPrix)=>{
    weather?.(dryLine);
    lamps?.update(distance,game.rain??game.water);
    signals?.(game);
    wind?.(clock);
    wheel?.(clock);
    site?.update?.(clock);
    if(gallery)gallery(distance);
    gridLights(lights);
    if(Math.hypot(eye.x-lastX,eye.z-lastZ)>15){
      lastX=eye.x;lastZ=eye.z;
      for(const {o,sphere} of bounded){
        const range=(o.userData.range||(software?350:ultra?1500:950))+sphere.radius;
        o.visible=(sphere.center.x-eye.x)**2+(sphere.center.z-eye.z)**2<range*range;
      }
    }
    if(sun.castShadow){
      const focus=eye;
      sun.target.position.set(Math.round(focus.x/2)*2,focus.y,Math.round(focus.z/2)*2);
      sun.position.copy(sun.target.position).add(sunlight);
    }
    return shadow(eye.x,eye.z);
  };
  update.sun=sun.castShadow?sun:null;
  update.direction=sunlight;
  update.spacing=lamps?.spacing;
  update.dispose=weather?.dispose;
  return update;
}
function landmarks(track:Circuit,box:CourseBox,stand:Stand,label:TrackLabel,outward:Outward){
  const {round,land}=track.event,L=track.length,w=track.width;
  const tower=(s:number,o:number,h:number,r:number,stacks:number)=>{
    const site=outward(s,o,r,r);if(site===null)return site;
    o=site;
    box(s,o,h*.48,r*.72,h*.96,r*.72,'#b2bec2');
    for(let i=0;i<stacks;i++){const y=h*(.38+i*.55/stacks);
      box(s,o,y,r,.76,r,'#d5d6d2');box(s,o,y+.91,r*.94,1.1,r*.94,'#455a69');}
    return o;
  };
  if(round===2){const s=L*.04;for(const side of [-1,1])tower(s,side*(w+7),15,6,3);
    box(s,0,15.1,w*2+24,3.1,10,'#9fb5c5');}
  if(round===20){for(let k=0;k<8;k++){const s=L*.82+k*20;stand(s,-1,20);stand(s,1,20);}}
  if(round===12)for(let k=0;k<9;k++)box(-140+k*14,w+18,9.5+k*.31,12,.55,14.5,'#bdcbd1');
  if(round===6)label(L*.27,-33,10,'MIAMI',18,4,'#1e9ba2');
  if(land==='marina'||land==='island'){
    const at=round===10?.40:.63;
    for(let k=0;k<11;k++){const s=L*at+k*11,o=outward(s,31+(k%3)*12,24,12);
      if(o===null)continue;
      box(s,o,-.32,24,.16,12,'#498194');box(s,o,.8,3.8,1,8.2,'#d8dade');box(s,o,1.8,2.5,1.1,3.5,'#eaeaeb');}
  }
}
