import type {Circuit,Point3} from './circuit.ts';
import type {WorldMedia} from './world.ts';
import type {CourseClearance} from './course-clearance.ts';
import type {SceneSolids} from './solids.ts';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {groundHeight,type TerrainGrid} from './terrain.ts';

// Work in metres in each venue's local map. Bake all the steelwork into
// one draw call so a distant structure never costs a draw per truss.
function steelwork(course:T.Group){
  const parts:T.BufferGeometry[]=[];
  function part(geometry:T.BufferGeometry,tint:T.ColorRepresentation,power=1){
    const color=new T.Color(tint).multiplyScalar(power);
    const colors=new Float32Array(geometry.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3)color.toArray(colors,i);
    geometry.setAttribute('color',new T.BufferAttribute(colors,3));
    parts.push(geometry);
  }
  function beam(a:Point3,b:Point3,r:number,tint:T.ColorRepresentation,power?:number){
    const start=new T.Vector3(...a),end=new T.Vector3(...b),axis=end.clone().sub(start);
    const bar=new T.CylinderGeometry(r,r,axis.length(),6);
    const turn=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());
    part(bar.applyQuaternion(turn).translate(...start.lerp(end,.5).toArray()),tint,power);
  }
  function plate(x:number,y:number,z:number,w:number,h:number,d:number,tint:T.ColorRepresentation,power?:number){
    part(new T.BoxGeometry(w,h,d).translate(x,y,z),tint,power);
  }
  function finish(material:T.Material){
    const mesh=new T.Mesh(mergeGeometries(parts),material);
    for(const g of parts)g.dispose();
    course.add(mesh);
    return mesh;
  }
  return {part,beam,plate,finish};
}

function austin(course:T.Group,x:number,y:number,z:number){
  const {part,beam,plate,finish}=steelwork(course);
  const white=0xfaf6ef,aluminium=0xbac0c3,red=0xde151a;
  plate(0,30,0,3.2,70,3.4,0x6c777e);
  for(let i=0;i<22;i++){
    const level=i*3;
    plate(0,level,0,6.8,.28,6.8,aluminium);
    for(const side of [-1,1]){
      beam([-3,level,side*2.6],[3,level+3,side*2.6],.39,white);
      beam([side*2.6,level,3],[side*2.6,level+3,-3],.39,white);
    }
  }
  for(const a of [-1,1])for(const b of [-1,1]){
    beam([a*4,-5,b*4],[a*4,65,b*4],.34,white);
    for(let i=0;i<8;i++){
      const lo=i*8,hi=lo+8;
      beam([a*4,lo,b*4],[a*4,hi,-b*4],.16,white);
      beam([a*4,lo,b*4],[-a*4,hi,b*4],.16,white);
    }
    beam([a*4,51,b*4],[a*8,64,b*6],.34,white);
  }
  plate(0,64,1,17,1.35,14,white);
  plate(0,65.8,1,16.4,2.3,13.6,0x40667b);
  plate(0,67.1,1,16.8,.25,14,white);
  for(let i=-4;i<=4;i++)for(const side of [-1,1])
    beam([i*2,64,1+side*6.8],[i*2,67,1+side*6.8],.084,white);
  // The red tubes flare out at the stage, turn up the back of the tower,
  // then arc over the observation deck as a cantilevered canopy.
  for(let i=-10;i<=10;i++){
    const path=[[1.55,2,-24],[1.38,7,-17],[.61,15,-8],[.48,35,-6],
      [.56,60,-7],[.69,70,-6],[.85,74,0],[.98,76,12]];
    const curve=new T.CatmullRomCurve3(path.map(([w,h,d])=>new T.Vector3(w*i,h,d)));
    part(new T.TubeGeometry(curve,28,.25,6),red);
  }
  for(let i=-9;i<=9;i+=3)beam([i*.89,64,7],[i,76,12],.106,aluminium);
  plate(0,.25,-22,32,3.7,12,0x49494b);
  for(const side of [-1,1]){
    beam([side*15,-3,-24],[side*15,6,-24],.23,white);
    beam([side*15,6,-24],[side*4,22,-6],.19,white);
  }
  const mesh=finish(new T.MeshLambertMaterial({vertexColors:true}));
  mesh.position.set(x,y,z);mesh.rotation.y=.74;mesh.castShadow=true;
}

function sphere(course:T.Group,x:number,y:number,z:number){
  const clock={value:0},radius=78.65,centre=33.5;
  const display=new T.MeshBasicMaterial();
  display.onBeforeCompile=shader=>{
    shader.uniforms.orbitTime=clock;
    shader.vertexShader='varying vec3 globe;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      globe=position;
    `);
    // Sample the direction on the sphere to keep the moving ribbons
    // continuous at the poles and across the longitude seam.
    shader.fragmentShader='varying vec3 globe; uniform float orbitTime;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      vec3 p=normalize(globe);
      float t=orbitTime*.26;
      float phase=3.6*p.x+2.5*p.z+t;
      float v=2.2*p.y+.62*sin(phase)+.32*cos(2.3*p.x-3.3*p.z-t);
      float crest=.5+.5*cos(5.*v+phase*.25);
      float lines=.5+.5*cos(32.*v+t);
      vec3 cold=mix(vec3(.015,.08,.39),vec3(.02,1.08,1.55),smoothstep(-.3,.84,p.y+.4*sin(phase)));
      vec3 hot=mix(vec3(.88,.018,.35),vec3(2.45,.38,.038),smoothstep(-.65,.55,p.x-p.z+.5*cos(t)));
      vec3 light=mix(cold,hot,smoothstep(.11,.94,crest));
      light+=mix(vec3(.23,.52,1.5),vec3(1.5,1.0,.27),crest)*pow(lines,9.)*.58;
      light+=vec3(1.7,1.32,1.14)*pow(crest,31.);
      float scan=globe.y*3.;
      float led=1.-.23*(1.-smoothstep(.25,.52,fwidth(scan)))*pow(.5+.5*cos(scan*6.283185),4.);
      diffuseColor.rgb=light*led*(.76+.24*p.y);
    `);
  };
  const mesh=new T.Mesh(new T.SphereGeometry(radius,80,52,0,Math.PI*2,0,Math.acos(-centre/radius)),display);
  mesh.position.set(x,y+centre,z);mesh.userData.range=1250;course.add(mesh);
  const plinth=new T.Mesh(new T.CylinderGeometry(71.2,72.4,9,72),new T.MeshStandardMaterial({color:0x34364c}));
  plinth.position.set(x,y-3,z);course.add(plinth);
  if(!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return (time:number)=>{clock.value=time;};
}

// A diamond lattice follows the rounded roof instead of a repeating
// rectangular wall texture. Metric UVs keep the lattice the same size
// on the two wings of the hotel and the curved end caps.
function gridshell(course:T.Group,x:number,y:number,z:number,w:number,h:number,d:number,yaw:number,facade:T.Texture){
  const positions=[],uv=[],indices=[],sides=96;
  const levels=[[-.16,.76],[.12,.77],[.22,.88],[.34,.974],[.52,1],[.68,.99],
    [.79,.95],[.87,.88],[.93,.76],[.97,.61],[.992,.4],[1,0]];
  const shape=(t:number)=>Math.sign(t)*Math.pow(Math.abs(t),.64);
  const rim=[0],outline:T.Vector2[]=[];
  for(let i=0;i<=sides;i++){
    const a=i/sides*Math.PI*2;
    const point=new T.Vector2(w/2*shape(Math.cos(a)),d/2*shape(Math.sin(a)));
    if(i)rim.push(rim.at(-1)!+outline.at(-1)!.distanceTo(point));
    outline.push(point);
  }
  const panels=Math.round(rim.at(-1)!/7.4);
  for(const [j,[height,r]] of levels.entries()){
    for(const [i,p] of outline.entries()){
      positions.push(p.x*r,h*height,p.y*r);
      uv.push(panels*rim[i]/rim.at(-1)!,height*h);
      if(i===sides||!j)continue;
      const a=j*(sides+1)+i,b=a-sides-1;
      indices.push(b,a,b+1,a,a+1,b+1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  const glass=new T.MeshBasicMaterial({map:facade});
  glass.onBeforeCompile=shader=>{
    const optics='varying vec3 sightline, surfaceNormal;\n';
    shader.vertexShader=optics+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      sightline=(modelViewMatrix*vec4(position,1.)).xyz;
      surfaceNormal=normalMatrix*normal;
    `);
    shader.fragmentShader=optics+shader.fragmentShader.replace('#include <map_fragment>',`
      float u=vMapUv.x, v=vMapUv.y;
      vec3 ray=normalize(sightline), normalAtPoint=normalize(surfaceNormal);
      float facing=abs(dot(ray,normalAtPoint));
      float fresnel=pow(clamp(1.-facing,0.,1.),3.);
      vec3 reflected=reflect(ray,normalAtPoint);
      float elevation=dot(reflected,viewMatrix[1].xyz);
      float side=dot(ray,cross(normalAtPoint,viewMatrix[1].xyz));
      vec2 cell=vec2(u+v*.194,u-v*.194);
      vec2 line=abs(fract(cell)-.5);
      vec2 aa=min(fwidth(cell),vec2(.4))*.56;
      vec2 lattice=1.-smoothstep(.013-aa,.027+aa,line);
      float rib=max(lattice.x,lattice.y);
      float lit=smoothstep(4.,10.,v);
      float hue=.5+.5*sin(u*.5+.153*v+cos(u*.5));
      vec3 glow=mix(vec3(.06,.19,.78),vec3(.52,.09,.65),hue);
      vec2 rooms=vec2((u+side*lit*.61)*.235,v/36.);
      vec3 inside=texture2D(map,rooms).rgb*vec3(1.52,1.19,.97)+vec3(.016,.022,.044);
      vec3 sky=mix(vec3(.05,.062,.095),vec3(.9,.62,.48),smoothstep(-.13,.06,elevation));
      sky=mix(sky,vec3(.32,.42,.68),smoothstep(.06,.52,elevation));
      vec3 window=inside+sky*(.15+.76*fresnel);
      float edge=pow(1.-min(line.x,line.y),6.);
      vec3 panels=glow*(.24+.56*edge+.13*cos(7.*line.x-9.*line.y));
      panels+=mix(window,sky*.56,smoothstep(24.,41.,v))*.76;
      panels=mix(panels,vec3(.41,.44,.56)+glow*1.31,rib);
      diffuseColor.rgb=mix(window,panels,lit);
    `);
  };
  const mesh=new T.Mesh(g,glass);
  mesh.position.set(x,y,z);mesh.rotation.y=-yaw;mesh.castShadow=true;course.add(mesh);
}

function skywalk(course:T.Group,y:number,facade:T.Texture){
  const {plate,beam,finish}=steelwork(course);
  const width=86;
  const windows=new T.BoxGeometry(width,7.5,11.86);
  const uv=windows.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*2.45,.4+uv.getY(i)*.2);
  const walkway=new T.Mesh(windows,new T.MeshBasicMaterial({map:facade,color:0xdce3ff}));
  walkway.position.set(214,y+13.6,277);course.add(walkway);
  for(const side of [-1,1]){
    plate(0,side*3.85,0,width,.49,13.3,0x7e8090);
    plate(0,side*3.53,0,width,.14,13.8,0xc5caff,3.6);
    const z=side*6.2;
    for(let i=-40;i<=40;i+=4)plate(i,0,z,.11,7.2,.22,0x46536b);
    for(let j=-1;j<=1;j++)plate(0,.37*j,z*1.03,width,.11,.19,0x868390);
    plate(0,-4.26,z,.48+width,.48,.84,0x4d556a);
    for(let i=-40;i<40;i+=8)for(const end of [-1,1]){
      beam([i,-3.7*end,z],[i+8,3.7*end,z],.18,0xe7dcff);
      beam([i,-3.7*end,z*1.035],[i+8,3.7*end,z*1.035],.048,0x9b73ff,4.5);
    }
  }
  for(let i=-40;i<=40;i+=4){
    plate(i,-4.21,0,.36,.27,11.9,0x424655);
    plate(i,-4.36,0,.089,.075,11.9,0xcccfff,5.2);
  }
  const bridge=finish(new T.MeshLambertMaterial({vertexColors:true}));
  bridge.position.set(214,y+13.6,277);bridge.castShadow=true;
}

export function architecture(course:T.Group,track:Circuit,media:WorldMedia,grid:TerrainGrid,venues:CourseClearance,solids:SceneSolids){
  const {round}=track.event,{footprints}=media;
  const reserve=(x:number,z:number,w:number,d:number,bottom:number,top:number,yaw=0)=>{
    venues.reserve(x,z,yaw,w,d,bottom,top);
    solids?.box(x,(bottom+top)*.5,z,yaw,w,top-bottom,d);
  };
  if(round===19){
    const x=405,z=-105,y=groundHeight(grid,x,z);
    austin(course,x,y,z);reserve(x,z,9,9,y-5,y+65,-.74);
    return {footprints:footprints.filter(([,h,k])=>h!==77||k!==1160)};
  }
  if(round===22){
    const x=-12,z=-1377,y=groundHeight(grid,x,z);
    const update=sphere(course,x,y,z);
    reserve(x,z,158,158,y-8,y+112.15);
    return {update,footprints:footprints.filter(([,h,k])=>h!==112||k!==593)};
  }
  if(round===24){
    const y=track.at(4530).y;
    // The east wall follows the extra runoff at the corner exit.
    for(const [x,z,w,h,d,yaw] of [[130,279,132,47,46,0],[260,261,39,52,134,-.14]]){
      gridshell(course,x,y,z,w,h,d,yaw,media.buildings[2]);
      reserve(x,z,w,d,y-7,y+h,yaw);
    }
    skywalk(course,y,media.buildings[2]);reserve(214,277,86,14,y+9,y+17.8);
    return {footprints:footprints.filter(([,h,k])=>k<1090||k>1130||h!==47&&h!==52)};
  }
}
