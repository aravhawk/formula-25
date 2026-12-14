import type {Circuit,Point3} from './circuit.ts';
import type {CourseBox,Fits,CanvasMap} from './scenery.ts';
import * as T from 'three';
import {mod} from './data.ts';
import {Surface} from './track-mesh.ts';

// Lay out an even number of staggered towers so that light and shade
// repeat continuously across the line, including on the negative grid.
export function lightingPlan(track:Circuit){
  const count=2*Math.max(1,Math.round(track.length/68)),spacing=track.length/count;
  const towers:Array<{s:number;side:number;h:number;pole:number;head:number;tint:number;centre:T.Vector3;skip?:boolean}>=Array.from({length:count},(_,i)=>{
    const s=spacing*i,side=i%2?1:-1;
    const pole=side*(track.wallAt(s,side)+2.55);
    const head=pole-side*1.88;
    const h=12.8+.9*Math.sin(7*i)**2;
    return {s,side,h,pole,head,tint:i%4===1||i%4===2?0xffeed4:0xdceeff,
      centre:new T.Vector3(...track.position(s,head,h))};
  });
  return {spacing,towers};
}

// The main light, wet-road reflection and mirror each need their own
// projection of the glare. Expand each lamp on its view plane, including
// a soft falloff down the cone of mist between the lamp and the road.
const vertexShader=`
  varying vec2 offset,axis;
  varying vec3 tint;
  varying float depth;
  void main(){
    vec3 centre=instanceMatrix[3].xyz;
    vec4 p=viewMatrix*vec4(centre,1.);
    depth=-p.z;
    offset=position.xy*22.;
    vec3 aim=mat3(viewMatrix)*instanceMatrix[0].xyz;
    axis=normalize(aim.xy+vec2(0.,-.001));
    p.xy+=offset;
    p.z+=min(1.12,depth*.04);
    tint=instanceColor;
    gl_Position=projectionMatrix*p;
  }`;
const fragmentShader=`
  varying vec2 offset,axis;
  varying vec3 tint;
  varying float depth;
  uniform float mist;
  void main(){
    float r=length(offset);
    float along=max(dot(offset,axis),0.);
    float across=length(offset-axis*along);
    float cone=exp(-2.3*across/(.36+.33*along))*smoothstep(.1,1.,along);
    float glow=1.4/(1.+5.1*r*r)+.060*exp(-.33*r);
    float star=exp(-4.3*abs(offset.y)-.58*abs(offset.x));
    float light=glow+star*.32+mist*(cone/(1.+.47*along)+glow*.49);
    float cut=(1.-smoothstep(6.6,10.9,r))*smoothstep(1.,6.,depth);
    cut*=1.-smoothstep(160.,620.-230.*mist,depth);
    gl_FragColor=vec4(tint*light*cut,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function floodlights(scene:T.Scene,course:T.Group,track:Circuit,box:CourseBox,fits:Fits,software:boolean,canvasMap:CanvasMap){
  const {towers,spacing}=lightingPlan(track);
  const map=canvasMap(256,128,c=>{
    c.fillStyle='#0b1119';c.fillRect(0,0,256,128);
    for(let x=0;x<256;x+=64)for(let y=0;y<128;y+=64){
      c.fillStyle='#576472';c.fillRect(x+3,y+3,58,58);
      c.fillStyle='#fff';c.fillRect(x+7,y+8,50,48);
    }
  });
  const lenses=new Surface(course,new T.MeshBasicMaterial({map,vertexColors:true,side:T.DoubleSide}),380);
  const mist={value:.17};
  const glare=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
    vertexShader,fragmentShader,uniforms:{mist},transparent:true,blending:T.AdditiveBlending,depthWrite:false
  }),towers.length);
  glare.count=0;
  const temp=new T.Matrix4(),colour=new T.Color();
  for(const t of towers){
    const {s,side,h,pole,head,centre}=t;
    if(!fits(s,pole,.32,.32,h/2,h)){t.skip=true;continue;}
    const f=track.at(s);
    // Steel mast, two-stage riser, horizontal support and paired banks
    // of lenses tilted down in opposite directions along the circuit.
    box(s,pole,1.05,.37,2.1,.37,'#47515e');
    box(s,pole,4.75,.205,9.5,.205,'#6c7882');
    box(s,pole,(9.45+h)*.5,.146,h-9.15,.146,'#4c5762');
    box(s,pole-side*1.41,h+.41,3.39,.14,.19,'#414d56');
    box(s,head,h+.23,2.48,.41,.86,'#202735');
    const {x,y,z}=centre;
    const point=(u:number,v:number,d:number):Point3=>[x+f.nx*u+f.nz*d,y+v,z+f.nz*u-f.nx*d];
    colour.set(t.tint).multiplyScalar(software?1.35:4.9);
    for(const dir of [-1,1]){
      lenses.quad(point(-1.16,-.47,dir*.15),point(1.16,-.47,dir*.15),
        point(1.16,.39,dir*.82),point(-1.16,.39,dir*.82),colour);
    }
    temp.makeRotationY(-f.yaw).setPosition(centre);
    temp.elements[0]*=-side;temp.elements[1]=-1.35;temp.elements[2]*=-side;
    glare.setMatrixAt(glare.count,temp);
    glare.setColorAt(glare.count++,colour.set(t.tint));
  }
  lenses.finish();
  glare.computeBoundingSphere();glare.frustumCulled=false;
  course.add(glare);
  // Only the lamps around the driver pay for dynamic lighting. Crossfade
  // the two outer lamps to avoid popping on distant cars and in mirrors.
  const lights=Array.from({length:software?0:5},()=>{
    const light=new T.PointLight(0xffffff,0,spacing*2,2);
    scene.add(light);return light;
  });
  let last:number|undefined;
  function update(distance:number,rain:number){
    const p=mod(distance,track.length)/spacing,station=Math.floor(p),mix=p-station;
    mist.value=.16+.50*rain;
    for(let i=0;i<lights.length;i++){
      const light=lights[i],tower=towers[mod(station+i-2,towers.length)];
      if(station!==last){
        light.position.copy(tower.centre);light.position.y-=.69;
        light.color.set(tower.tint);
      }
      light.intensity=tower.skip?0:724*(i===0?1-mix:i===4?mix:1);
    }
    last=station;
  }
  return {spacing,update};
}
