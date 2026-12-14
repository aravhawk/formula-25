import type {Circuit} from './circuit.ts';
import type {WorldMedia} from './world.ts';
import type {CourseClearance} from './course-clearance.ts';
import type {SceneSolids} from './solids.ts';
import type {BuildingFootprint} from './assets.ts';
import * as T from 'three';
import {instanceTiles} from './track-mesh.ts';
import {groundHeight,type TerrainGrid} from './terrain.ts';
import {seaLevel} from './harbour.ts';
import {surfaceAt} from './surface.ts';

// Use the same haze for the slope and everything growing or built on it.
// Transform the vertex back to camera-relative height after instancing.
export function ridgeHaze(shader:Parameters<T.Material['onBeforeCompile']>[0]){
  shader.vertexShader='varying float altitude;\n'+shader.vertexShader.replace('#include <fog_vertex>',`
    #include <fog_vertex>
    altitude=dot(mvPosition.xyz,viewMatrix[1].xyz);
  `);
  shader.fragmentShader='varying float altitude;\n'+shader.fragmentShader.replace('#include <fog_fragment>',`
    float ridge=smoothstep(24.,190.,altitude)*smoothstep(170.,900.,vFogDepth);
    float mist=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
    vec3 horizon=fogColor*mix(vec3(1.),vec3(.56,.67,.8),ridge);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,horizon,mist*(1.-.35*ridge));
  `);
}

// Cylindrical billboards keep trunks vertical on a banked corner. Each tree
// faces the eye independently, including in the mirror and wet-road passes.
export function treeGrove(parent:T.Group,matrices:T.Matrix4[],map:T.Texture,color:T.ColorRepresentation,shadows:boolean,cell:number){
  const mat=new T.MeshBasicMaterial({map,color,alphaTest:.43,alphaToCoverage:true,side:T.DoubleSide});
  mat.onBeforeCompile=shader=>{
    ridgeHaze(shader);
    shader.vertexShader='#ifndef USE_INSTANCING\nattribute float spread;\n#endif\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #ifdef USE_INSTANCING
        vec3 root=instanceMatrix[3].xyz;
        float spread=position.x*length(instanceMatrix[0].xyz);
        root.y+=position.y*instanceMatrix[1].y;
      #else
        vec3 root=position;
      #endif
      vec3 face=cameraPosition-root;
      vec3 right=normalize(vec3(face.z,0.,-face.x));
      vec3 p=root+right*spread;
      vec4 mvPosition=viewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mvPosition;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float top=smoothstep(.07,.92,vMapUv.y);
      diffuseColor.rgb*=mix(vec3(.24,.31,.45),vec3(1.16,1.08,.98),top);
      diffuseColor.b+=.024*diffuseColor.g;`);
  };
  const tints=matrices.map((_,i)=>{
    const light=.65+.47*Math.sin(i*4.37)**2;
    return new T.Color().setRGB(light*(.79+.19*Math.cos(i*5.51)),light,light*(.93+.18*Math.cos(i)));
  });
  instanceTiles(parent,new T.PlaneGeometry(1,1),mat,matrices,tints,shadows,cell,parent.userData.cpu?'tree':null);
}

// Keep the exposed infields at airfields and deserts. On park and forest
// circuits vary the density along each side in long, irregular stands.
const cover:Record<string,number>={forest:.94,island:.78,park:.61,hills:.54,alpine:.48,prairie:.25,stadium:.22,airfield:.18,arena:.21};
export function tracksideTrees(course:T.Group,track:Circuit,media:WorldMedia,grid:TerrainGrid,random:()=>number,clearance:CourseClearance,venues:CourseClearance,solids:SceneSolids,sunlight:T.Vector3,software:boolean,water:number){
  const e=track.event,land=e.land,forest=land==='forest',night=e.light==='night';
  const density=cover[land]||0,sea=seaLevel(e),grove:T.Matrix4[][]=[[],[],[]],pose=new T.Object3D();
  const yaw=Math.atan2(sunlight.x,sunlight.z);
  const tree=(s:number,side:number,back:number,h:number,shrub=false)=>{
    const o=side*(track.wallAt(s,side)+back);
    const [x,y,z]=track.position(s,o);
    // Keep the exposed amphitheatre under Austin's tower open.
    if(e.round===19&&Math.hypot(x-433,z+153)<287)return;
    if(e.round===22&&Math.hypot(x+12,z+1377)<280)return;
    const ground=groundHeight(grid,x,z);
    if(sea!==null&&ground<sea)return;
    const base=!track.urban&&back<14?y-.1:ground;
    const spread=shrub?h:.52*h;
    if(clearance.intersects(x,z,0,spread,spread,base-1,base+h)||
       venues.intersects(x,z,0,spread,spread,base-1,base+h))return;
    const species=random(),pine=e.round===13||land==='alpine'?.69:forest?.18:.09;
    const i=shrub?1:species<pine?0:species<pine+(1-pine)*.73?1:2;
    if(!shrub)solids?.box(x,base+h/2,z,0,.53,h,.53);
    // The colour pass faces the eye. The depth pass sees this fixed plane
    // turned towards the light, independent of the spectator's position.
    pose.position.set(x,base+h*(shrub?.153:.46),z);
    pose.rotation.set(0,yaw,0);
    const width=shrub?1.78:i===0?.48:.67;
    pose.scale.set(h*width*(.83+random()*.38),h,1);
    pose.updateMatrix();grove[i].push(pose.matrix.clone());
  };
  const amount=track.urban?190:land==='desert'||land==='dunes'?75:750;
  for(let i=0;i<amount;i++){
    const s=random()*track.length;
    if(s<110||s>track.length-205)continue;
    tree(s,random()>.5?1:-1,15+random()*(track.urban?58:118),9+random()*16);
  }
  if(density)for(const side of [-1,1]){
    for(let s=135;s<track.length-235;s+=3.7+random()*4){
      const wave=.27*Math.sin(s*.0087+side*8)+.18*Math.sin(s*.026+side)+.11*Math.cos(s*.048);
      if(density+wave<.12+random()*.55)continue;
      const height=(forest?17:10)+random()*(forest?13:11);
      tree(s,side,5.3+random()*7,height);
      if(!software){
        if(random()<density+.22)tree(s,side,14+random()*18,height*1.09);
        if(random()<density+.11)tree(s,side,2.75+random()*2.9,2.1+random()*4.2,true);
      }
    }
  }
  const tone=night?0x566681:water?0x91a3a5:0xb3c2ab;
  grove.forEach((list,i)=>treeGrove(course,list,media.trees[i],tone,!software,340));
}

// Clumps in the longer grass at the armco and the track shoulder. Draw
// only the nearest few tiles, with a single geometry for each group.
export function vergeGrass(course:T.Group,track:Circuit,random:()=>number){
  if(track.urban||['desert','dunes'].includes(track.event.land))return;
  const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  const tile=125;
  for(let start=0;start<track.length;start+=tile){
    const xyz=[],rgb=[];
    for(let s=start;s<Math.min(start+tile,track.length);s+=.52+.39*random()){
      const f=track.at(s);
      for(const side of [-1,1]){
        const verge=random()>.35;
        const o=side*(verge?track.wallAt(s,side)-.09-random()*.92:track.width+.11+random()*.73);
        if(surfaceAt(track,f,o)!=='grass')continue;
        const [x,y,z]=track.position(s,o,-.088),height=(verge?.14:.062)*(.65+random());
        const tint=.64+random()*.41;
        for(let i=0;i<6;i++){
          const a=x+random()*.39-.19,b=z+random()*.39-.19,k=height*(.58+random()*.68);
          const dx=.028*Math.cos(i),dz=.028*Math.sin(i);
          xyz.push(a-dx,y,b-dz,a+dx,y,b+dz,a+.04*Math.sin(s+i),y+k,b+.041);
          rgb.push(.039,.064,.018,.035,.051,.013,.20*tint,.29*tint,.064*tint);
        }
      }
    }
    if(!xyz.length)continue;
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=true;mesh.userData.range=94;mesh.layers.set(1);
    course.add(mesh);
  }
}

// The camera can see well beyond the circuit. Scatter distant canopy clusters
// over dark vegetated pixels of the satellite mosaic and sample the DEM below.
export function woodland(course:T.Group,track:Circuit,media:WorldMedia,random:()=>number,software:boolean){
  if(!['alpine','forest','hills','park','island','airfield'].includes(track.event.land))return;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
  const c=canvas.getContext('2d',{willReadFrequently:true})!;c.drawImage(media.land.image,0,0,256,256);
  const pixels=c.getImageData(0,0,256,256).data,dem=track.terrain;
  const [x0,z0,x1,z1]=dem.bounds,matrices:T.Matrix4[][]=[[],[],[]],pose=new T.Object3D();
  for(let i=0;i<13000;i++){
    const u=random(),v=random(),k=(Math.floor(v*256)*256+Math.floor(u*256))*4;
    const [r,g,b]=[pixels[k],pixels[k+1],pixels[k+2]];
    if(g<r*1.12||g<b*1.20||r+g+b>233)continue;
    const x=x0+(x1-x0)*u,z=z0+(z1-z0)*v;
    // The near trees are individually positioned relative to the racing surface.
    let closest=Infinity;
    for(let j=0;j<track.points.length;j+=15){
      const p=track.points[j];closest=Math.min(closest,(p[0]-x)**2+(p[2]-z)**2);
    }
    if(closest<90**2||closest>1800**2)continue;
    const gx=u*(dem.columns-1),gz=v*(dem.rows-1),col=Math.floor(gx),row=Math.floor(gz);
    const fx=gx-col,fz=gz-row,index=col+row*dem.columns,h=dem.heights;
    const height=(h[index]*(1-fx)+h[index+1]*fx)*(1-fz)+(h[index+dem.columns]*(1-fx)+h[index+dem.columns+1]*fx)*fz;
    const size=11+random()*14;
    for(let j=0;j<2;j++){
      pose.position.set(x+(j-.5)*size*.5,height+.39*size-1,z);
      pose.rotation.set(0,i*.51+j*1.48,0);pose.scale.set(size*1.12,size,1);
      pose.updateMatrix();matrices[i%3].push(pose.matrix.clone());
    }
  }
  for(let i=0;i<3;i++){
    const start=course.children.length;
    treeGrove(course,matrices[i],media.trees[i],0x829283,false,600);
    for(let j=start;j<course.children.length;j++)course.children[j].userData.range=software?780:1550;
  }
}

export function buildingShade(track:Circuit,footprints:BuildingFootprint[],sunlight:T.Vector3){
  const [x0,z0,x1,z1]=track.bounds;
  const scale=Math.min(.7,1450/(x1-x0+240),1450/(z1-z0+240));
  const canvas=document.createElement('canvas');canvas.width=Math.ceil((x1-x0+240)*scale);
  canvas.height=Math.ceil((z1-z0+240)*scale);
  const c=canvas.getContext('2d',{willReadFrequently:true})!;
  c.setTransform(scale,0,0,scale,(120-x0)*scale,(120-z0)*scale);c.fillStyle='#111';
  for(const [,height,,rings] of footprints){
    const ring=rings[0],dx=-height*sunlight.x/sunlight.y,dz=-height*sunlight.z/sunlight.y;
    c.beginPath();
    for(let i=0;i<ring.length;i+=2){
      const j=(i+2)%ring.length;
      c.moveTo(ring[i],ring[i+1]);c.lineTo(ring[i]+dx,ring[i+1]+dz);
      c.lineTo(ring[j]+dx,ring[j+1]+dz);c.lineTo(ring[j],ring[j+1]);c.closePath();
    }
    c.fill();
  }
  const mask=c.getImageData(0,0,canvas.width,canvas.height).data;
  return (x:number,z:number)=>{
    const col=Math.floor((x-x0+120)*scale),row=Math.floor((z-z0+120)*scale);
    if(col<0||row<0||col>=canvas.width||row>=canvas.height)return 0;
    return mask[(row*canvas.width+col)*4+3]/255;
  };
}
