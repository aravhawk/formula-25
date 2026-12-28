import type {Cockpit} from './cockpit.ts';
import type {World} from './world.ts';
import type {PlayerCar} from './field.ts';
import type {DriverView} from './driver-view.ts';
import * as T from 'three';
import {shelter} from './surface.ts';

// The cockpit artwork is already in display space. Place the hands and
// sleeves on the same pivot as the instruments, and reconstruct the path
// from the eye to each surface for the directional light's shadow map.
const vertexShader=`
  uniform vec2 viewport,origin;
  uniform float pixels,angle,cellWidth;
  varying vec2 tex,screen;
  void main(){
    tex=uv;
    vec2 p;
    #ifdef CELL
      vec2 frame=vec2(position.x,-position.y)*1.16;
      tex=.5+frame*vec2(1.,-1.);
      p=(.5+frame*vec2(cellWidth,1.))*viewport;
    #else
      #ifdef WHEEL
        vec2 local=position.xy*vec2(768.,-314.)+vec2(0.,28.);
        float c=cos(angle),s=sin(angle);
        p=mat2(c,s,-s,c)*local;
      #else
        p=position.xy;
      #endif
      p=p*pixels+viewport*vec2(.5,.815);
    #endif
    screen=(p+origin)/viewport;
    gl_Position=vec4(screen*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  }`;

const fragmentShader=`
  #include <packing>
  varying vec2 tex,screen;
  uniform sampler2D paint,sunDepth;
  uniform vec3 towardsSun,colour;
  uniform mat4 shadowProjection;
  uniform vec2 aperture,texel;
  uniform float light,beam,water,soft,hasMap;
  float visible(vec2 xy,float depth){
    return step(depth-.00030,unpackRGBAToDepth(texture2D(sunDepth,xy)));
  }
  float sunlight(float distanceFromEye){
    if(hasMap<.5)return 1.;
    vec2 local=(screen-vec2(.5))*aperture;
    vec4 p=shadowProjection*vec4(vec3(local,-1.)*distanceFromEye,1.);
    vec3 point=p.xyz/p.w;
    vec2 delta=texel*vec2(.85,.45);
    vec2 alt=vec2(-delta.y,delta.x);
    return .25*(visible(point.xy+delta,point.z)+visible(point.xy-delta,point.z)+
                visible(point.xy+alt,point.z)+visible(point.xy-alt,point.z));
  }
  // Sparse convex droplets on the painted top of the tub. They move
  // with the car, separately from rainfall in space and on the visor.
  float bead(vec2 coord){
    vec2 id=floor(coord);
    vec2 offset=fract(sin(vec2(dot(id,vec2(23.7,39.3)),dot(id,vec2(7.19,31.4))))*9751.3);
    vec2 q=fract(coord)-.23-.54*offset;
    q.y*=1.35;
    float radius=.037+.18*offset.x;
    float mask=(1.-smoothstep(radius-.03,radius+.02,length(q)))*step(offset.y,water);
    return mask*(smoothstep(-.085,.052,q.y-.5*q.x)-.57);
  }
  void main(){
    vec4 pixel=texture2D(paint,tex);
    if(pixel.a<.01)discard;
    vec2 pos=vec2(tex.x,1.-tex.y);
    float x=pos.x-.5,y=pos.y;
    float gloss=0.,edge=0.,sparkle=0.,detail=0.,distanceFromEye=.43;
    float level=dot(pixel.rgb,vec3(.23,.67,.1));
    #ifdef CELL
      float post=(1.-smoothstep(.020,.052,abs(x)))*smoothstep(.163,.27,y)*(1.-smoothstep(.473,.553,y));
      pixel.a*=1.-soft*post*.70;
      float halo=1.-smoothstep(.15,.29,y);
      float rim=.63+.49*x*x;
      float deck=smoothstep(.516,.59,y)*(1.-smoothstep(rim-.005,rim+.019,y));
      distanceFromEye=.52+deck*.46;
      // Longitudinal glints on the clearcoat, softer diffuse light on the
      // carbon hoop. The bright spot follows the sun as the car turns.
      float span=abs(x-.35*towardsSun.x);
      float lobe=.46*exp(-span*11.)+.54*exp(-span*span*350.);
      float line=abs(y-(.067+.094*x*x));
      float trim=abs(y-rim);
      edge=(.68*halo*exp(-line*121.)+.64*exp(-trim*180.))*(.18+.82*lobe);
      gloss=(.51*halo+.77*deck)*lobe;
      detail=halo*.11+deck*.23;
      if(water>0.&&deck>.06){
        sparkle=bead(pos*vec2(196.,102.))*.46*deck;
      }
    #endif
    #ifdef WHEEL
      float glove=smoothstep(.24,.40,abs(x));
      float side=.5+.5*sign(x)*towardsSun.x;
      float top=1.-smoothstep(.0,.85,y);
      float grip=(1.-smoothstep(.00,.085,abs(abs(x)-.33)))*glove;
      gloss=top*(.26+glove*.47)*side+grip*.24;
      detail=top*(.12+side*.32);
      edge=glove*top*smoothstep(.21,.84,level)*side*.28;
    #endif
    #ifdef SLEEVE
      distanceFromEye=.42-.22*y;
      float side=.5+.5*sign(screen.x-.5)*towardsSun.x;
      detail=side*(1.-abs(x))*.22;
      gloss=side*level*.18;
    #endif
    float sun=sunlight(distanceFromEye);
    float direct=sun*beam;
    vec3 base=pixel.rgb*(vec3(.56,.607,.673)+light*vec3(.29,.268,.235));
    base*=1.-(1.-sun)*beam*.19;
    base+=colour*direct*(pixel.rgb*detail+edge+gloss*(.025+level*.52));
    base+=sparkle*vec3(.89,.95,1.);
    gl_FragColor=vec4(base,pixel.a);
  }`;

function strip(count:number){
  const g=new T.BufferGeometry(),uv=[],indices=[];
  for(let i=0;i<=count;i++){
    uv.push(0,1-i/count,1,1-i/count);
    const a=i*2;
    if(i<count)indices.push(a,a+1,a+2,a+2,a+1,a+3);
  }
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('position',new T.BufferAttribute(new Float32Array((count+1)*6),3).setUsage(T.DynamicDrawUsage));
  g.setIndex(indices);return g;
}

export type ArmStrip=T.BufferAttribute|T.InterleavedBufferAttribute;

function lighting(night:boolean,warm:boolean){
  return {
    viewport:{value:new T.Vector2()},origin:{value:new T.Vector2()},
    pixels:{value:1},angle:{value:0},cellWidth:{value:1},
    light:{value:1},beam:{value:1},water:{value:0},soft:{value:0},
    sunDepth:{value:null as T.Texture|null},hasMap:{value:0},texel:{value:new T.Vector2()},
    shadowProjection:{value:new T.Matrix4()},aperture:{value:new T.Vector2()},
    towardsSun:{value:new T.Vector3()},colour:{value:night?new T.Vector3(.75,.87,1):new T.Vector3(1,warm?.62:.79,warm?.29:.53)}
  };
}

export class Interior{
  scene:T.Scene;
  eye:T.OrthographicCamera;
  night:boolean;
  uniforms:ReturnType<typeof lighting>;
  plane:T.PlaneGeometry;
  textures:Map<HTMLImageElement|HTMLCanvasElement,T.Texture>;
  arms:ArmStrip[];
  constructor(world:World,rig:Cockpit,sections:number){
    const event=world.game.event;
    this.scene=new T.Scene();this.eye=new T.OrthographicCamera();
    this.night=event.light==='night';
    this.uniforms=lighting(this.night,event.light==='dusk');
    this.plane=new T.PlaneGeometry(1,1);
    this.textures=new Map();
    const layer=(name:string,map:HTMLImageElement|HTMLCanvasElement,geometry:T.BufferGeometry=this.plane)=>{
      if(!this.textures.has(map)){
        const t=new T.Texture(map);t.needsUpdate=true;t.anisotropy=4;
        this.textures.set(map,t);
      }
      const material=new T.ShaderMaterial({defines:{[name]:1},vertexShader,fragmentShader,transparent:true,
        side:T.DoubleSide,forceSinglePass:true,depthWrite:false,depthTest:false,toneMapped:false,
        uniforms:{...this.uniforms,paint:{value:this.textures.get(map)}}});
      const mesh=new T.Mesh(geometry,material);mesh.frustumCulled=false;
      mesh.renderOrder=this.scene.children.length;this.scene.add(mesh);
      return geometry.attributes.position;
    };
    layer('CELL',rig.cell);
    this.arms=[layer('SLEEVE',rig.suit,strip(sections)),layer('SLEEVE',rig.suit,strip(sections))];
    layer('WHEEL',rig.wheel);
  }
  draw(world:World,d:PlayerCar,eye:DriverView,rig:Cockpit,light:number){
    const {camera,renderer,width,height,updateCourse,game}=world;
    const u=this.uniforms,shadow=updateCourse.sun?.shadow;
    u.viewport.value.set(width,height);u.pixels.value=rig.pixels;u.angle.value=rig.angle;
    u.origin.value.set(eye.cellX*height,eye.cellY*height);
    u.cellWidth.value=width<=620?1.5:1;
    u.soft.value=rig.soft?1:0;
    u.light.value=light;
    u.water.value=game.water;
    const cover=shelter(game.track,d.distance);
    u.beam.value=(1-cover)*(this.night?.38+1.1*(light-.45):Math.max(.09,1-game.water*1.93));
    u.towardsSun.value.copy(updateCourse.direction).transformDirection(camera.matrixWorldInverse);
    if(this.night&&updateCourse.spacing)u.towardsSun.value.x=-Math.cos(d.distance*Math.PI/updateCourse.spacing)*.86;
    u.aperture.value.set(2/camera.projectionMatrix.elements[0],-2/camera.projectionMatrix.elements[5]);
    u.hasMap.value=shadow?.map?1:0;
    if(shadow?.map){
      u.sunDepth.value=shadow.map.texture;
      u.shadowProjection.value.multiplyMatrices(shadow.matrix,camera.matrixWorld);
      u.texel.value.set(1/shadow.mapSize.width,1/shadow.mapSize.height);
    }
    renderer.autoClear=false;renderer.render(this.scene,this.eye);renderer.autoClear=true;
  }
  dispose(){
    for(const t of this.textures.values())t.dispose();
    for(const mesh of this.scene.children){
      if(!(mesh instanceof T.Mesh))continue;
      if(mesh.geometry!==this.plane)mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.plane.dispose();
  }
}
