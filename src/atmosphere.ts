import type {Optics} from './optics.ts';
import type {GrandPrix} from './racing.ts';
import type {PlayerCar,RaceCar} from './field.ts';
import type {RoadSample,Point3} from './circuit.ts';
import type {DriverView} from './driver-view.ts';
import type {Replay,PlaybackScene} from './replay.ts';
import * as T from 'three';
import {clamp} from './data.ts';
import {shelter,sprayLoad,thrownWater} from './surface.ts';

// Thin world-space streaks, wrapped around the moving camera on the GPU.
// A drop elongates in the direction of relative motion at racing speed.
export function rainField(scene:T.Scene,water:number,software:boolean,optics?:Optics){
  const count=Math.ceil((software?1050:3000)*water);
  const geometry=new T.BufferGeometry(),ends=new Float32Array(count*2),seeds=new Float32Array(count*6);
  let seed=3377;
  for(let i=0;i<count;i++){
    for(let j=0;j<3;j++)seeds[i*6+j]=seeds[i*6+j+3]=(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    ends[i*2+1]=1;
  }
  geometry.setAttribute('position',new T.BufferAttribute(seeds,3));
  geometry.setAttribute('end',new T.BufferAttribute(ends,1));
  const uniforms={time:{value:0},velocity:{value:new T.Vector3()},density:{value:water},roadY:{value:0}};
  const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms,
    vertexShader:`
      uniform float time;
      uniform float roadY;
      uniform vec3 velocity;
      attribute float end;
      varying float fade;
      void main(){
        vec3 fall=vec3(1.2,-13.0-4.0*position.x,0.7);
        vec3 size=vec3(36.0,18.0,36.0);
        vec3 delta=mod(position*size+fall*time-cameraPosition,size)-size*.5;
        delta+=end*(fall-velocity)*.008;
        vec3 relative=(viewMatrix*vec4(delta,0.0)).xyz;
        float z=-relative.z;
        fade=(1.0-end*.78)*smoothstep(.65,3.,z)*(1.0-smoothstep(10.,18.,z));
        fade*=smoothstep(0.,.35,cameraPosition.y+delta.y-roadY);
        gl_Position=projectionMatrix*vec4(relative,1.);
      }`,
    fragmentShader:`
      varying float fade;
      uniform float density;
      void main(){gl_FragColor=vec4(.84,.9,.98,fade*(.21+.16*density));}`});
  const mesh=new T.LineSegments(geometry,material);
  mesh.frustumCulled=false;mesh.layers.set(1);mesh.renderOrder=5;scene.add(mesh);
  const glass=optics&&lensDrops(optics,seeds);
  return (game:GrandPrix,d:PlayerCar,f:RoadSample,eye:DriverView)=>{
    const {clock:time,rain=water}=game;
    const yaw=f.yaw+d.heading-d.bodyYaw,speed=d.reverse?-d.speed:d.speed;
    uniforms.time.value=time;uniforms.roadY.value=f.y;
    uniforms.velocity.value.set(Math.sin(yaw)*speed,f.grade*speed,-Math.cos(yaw)*speed);
    const rate=rain/water;
    geometry.setDrawRange(0,Math.round(count*rate)*2);
    const cover=shelter(d.circuit,d.distance);
    mesh.visible=rain>0&&cover<.95;uniforms.density.value=rain*(1-cover);
    glass?.(eye.motion,game,d,rain*(1-cover),speed);
  };
}

// The visor is much closer than the driver's focal plane. A bead bends
// and blurs the actual scene. Only the small area covered by each sprite
// incurs these additional HDR texture samples.
function lensDrops(optics:Optics,seeds:Float32Array){
  const count=410,g=new T.BufferGeometry(),points=new Float32Array(count*3);
  for(let i=0;i<count;i++)points.set(seeds.subarray(i*6,i*6+3),i*3);
  g.setAttribute('position',new T.BufferAttribute(points,3));
  const {frame,pixel,light}=optics.uniforms;
  const uniforms={frame,pixel,light,flow:{value:0},wind:{value:0},wet:{value:0}};
  const mat=new T.ShaderMaterial({uniforms,transparent:true,depthTest:false,depthWrite:false,
    vertexShader:`
      uniform vec2 pixel;
      uniform float flow,wind,wet;
      varying float fade,scale;
      varying vec2 direction;
      void main(){
        float clock=position.z+flow*(.46+position.x*.83);
        float t=fract(clock);
        vec2 xy=fract(position.xy+floor(clock)*vec2(.391,.713))*2.-1.;
        float edge=smoothstep(.19,.81,length(xy));
        float size=position.z*position.z;
        vec2 air=vec2(xy.x*.54,.18+xy.y*.25)*wind+vec2(.0,-.14);
        direction=air*.76;
        xy+=t*t*air*(.28+.72*size);
        // A softer, sparser film through the centre keeps the apex clear.
        fade=(.18+.71*edge)*smoothstep(0.,.08,t)*(1.-smoothstep(.52,.998,t));
        float threshold=fract(position.x*135.71+position.z*305.48);
        fade*=smoothstep(threshold-.07,threshold+.08,wet);
        gl_Position=vec4(xy,0.,1.);
        scale=max(3.,(.004+.020*size)/pixel.y);
        gl_PointSize=scale;
      }`,
    fragmentShader:`
      uniform sampler2D frame,light;
      uniform vec2 pixel;
      varying float fade,scale;
      varying vec2 direction;
      void main(){
        vec2 q=vec2(gl_PointCoord.x,1.-gl_PointCoord.y)*2.-1.;
        q.x*=1.12+.16*q.y;
        q.y+=q.x*q.x*.12;
        q+=direction*max(.0,-dot(q,direction));
        float r=dot(q,q);
        float coverage=fade*(1.-smoothstep(.36,1.,r));
        if(coverage<.007)discard;
        vec2 uv=gl_FragCoord.xy*pixel;
        // Invert the image within a curved cap, with stronger bending
        // towards its perimeter. Resolve a diffuse reflection overhead.
        vec2 refracted=uv-(1.23+1.6*r)*q*scale*pixel;
        vec2 blur=pixel*scale*.18;
        vec3 c=texture2D(frame,refracted).rgb*.5+
             .25*(texture2D(frame,refracted-blur).rgb+texture2D(frame,refracted+blur).rgb);
        c+=texture2D(light,refracted).rgb*.25;
        vec2 h=q-vec2(-.24,.36);
        float spec=1.-smoothstep(.0,.15,dot(h,h));
        float glint=smoothstep(.13,.56,r)*max(0.,-q.y+.28*q.x);
        vec3 sky=texture2D(frame,vec2(uv.x,.935)).rgb;
        c*=.71+.27*smoothstep(.3,.97,r);
        c+=(vec3(.26,.33,.4)+min(sky,vec3(1.)))*(.65*spec+1.34*glint);
        gl_FragColor=vec4(c,coverage);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const drops=optics.visor=new T.Points(g,mat);
  drops.layers.set(1);drops.frustumCulled=false;drops.renderOrder=1;optics.screen.add(drops);
  return (enabled:boolean,game:GrandPrix,d:PlayerCar,rain:number,speed:number)=>{
    const wet=Math.min(1,rain*.72+sprayLoad(game,d)*.81);
    drops.visible=enabled&&wet>.001;
    // Base the flow on race position and time so pausing or scrubbing
    // back to the same replay sample restores the same pattern.
    uniforms.flow.value=.34*game.clock+.013*d.distance;
    uniforms.wind.value=clamp(speed/66,0,1.25);
    uniforms.wet.value=wet;
  };
}

// One bounded ring of particles for wheel spray, gravel dust, lock-up smoke
// and sparks. World positions are retained when the car leaves a plume.
export class Plumes{
  count:number;
  cursor:number;
  seed:number;
  elapsed:number;
  geometry:T.InstancedBufferGeometry;
  streams:string[];
  time:T.IUniform<number>;
  motion:T.IUniform<T.Vector3>;
  light:T.IUniform<number>;
  points:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;
  constructor(scene:T.Scene,software:boolean,field?:T.DataTexture){
    const n=this.count=software?360:1152;
    this.cursor=0;this.seed=3853;this.elapsed=0;
    const g=this.geometry=new T.InstancedBufferGeometry();
    // The plume can cover a large part of the visor at short range.
    // Camera-facing quads keep a constant angular size across devices and
    // avoid the point-size limit and a hard cut at the edge of the view.
    g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
    g.setIndex([0,1,2,0,2,3]);g.instanceCount=n;
    const streams=['centre','drift','birth','life','kind'];
    this.streams=streams;
    for(const key of streams){
      const size=key==='centre'||key==='drift'?3:1;
      const array=new Float32Array(n*size);if(key==='birth')array.fill(-20);
      g.setAttribute(key,new T.InstancedBufferAttribute(array,size).setUsage(T.DynamicDrawUsage));
    }
    this.time={value:0};
    this.motion={value:new T.Vector3()};this.light={value:1};
    const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,
      defines:field?{MIST:1}:{},
      uniforms:{time:this.time,motion:this.motion,light:this.light,field:{value:field}},
      vertexShader:`
        uniform float time;
        uniform vec3 motion;
        attribute vec3 centre,drift;
        attribute float birth,life,kind;
        varying float age,type,volume;
        varying vec2 uvLocal;
        varying float seed;
        void main(){
          float dt=time-birth;
          age=dt/max(.01,life);
          type=kind;
          if(age<0.||age>1.){gl_Position=vec4(2.,2.,2.,1.);return;}
          vec3 p=centre+drift*dt*(1.0-.32*age);
          if(kind>2.5)p.y-=4.9*dt*dt;
          vec4 v=modelViewMatrix*vec4(p,1.);
          float z=-v.z;
          if(z<.55){gl_Position=vec4(2.,2.,2.,1.);return;}
          volume=smoothstep(.55,2.9,z)*(1.-age);
          seed=fract(life*36.1+drift.x*.51);
          uvLocal=position.xy;
          if(kind>2.5){
            vec3 rel=mat3(viewMatrix)*(drift-motion-vec3(0.,9.8*dt,0.));
            vec2 trail=(rel.xy+v.xy*rel.z/z)*.006;
            float width=max(.012,z*.0013);
            vec2 axis=normalize(trail+vec2(.00001,.0));
            v.xy+=axis*(width+min(.54,length(trail)))*position.x+
                  vec2(-axis.y,axis.x)*width*position.y;
          }else{
            float radius=kind<.5?.39+3.6*age:.14+1.85*age;
            v.xy+=position.xy*min(.49*z,radius)*vec2(1.,kind<.5?.83:1.);
          }
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader:`
        varying float age,type,volume,seed;
        varying vec2 uvLocal;
        uniform float light;
        #ifdef MIST
          uniform sampler2D field;
        #endif
        void main(){
          float edge=max(0.,1.-dot(uvLocal,uvLocal));
          float fade=volume*edge*edge;
          vec3 colour=type<.5?vec3(.30,.36,.43)*light:
                       type<1.5?vec3(.57,.38,.18):vec3(.56,.59,.63);
          float opacity=type<.5?.116:.16;
          #ifdef MIST
            if(type<.5){
              vec2 uv=uvLocal*.104+seed;
              float mist=.68*texture2D(field,uv+age*.06).r+.32*texture2D(field,uv*2.1).r;
              fade*=.36+1.28*mist;
            }
          #endif
          if(type>2.5){
            colour=vec3(5.,1.37,.21)*(1.-.45*age);opacity=.98;
            fade=volume*edge*(.66+.34*uvLocal.x);
          }
          gl_FragColor=vec4(colour,fade*opacity);
          #include <colorspace_fragment>
        }`});
    this.points=new T.Mesh(g,mat);this.points.frustumCulled=false;this.points.layers.set(1);
    this.points.renderOrder=3;scene.add(this.points);
  }
  clear(){
    this.cursor=this.elapsed=this.time.value=0;this.seed=3853;
    this.geometry.attributes.birth.array.fill(-20);
    this.geometry.attributes.birth.needsUpdate=true;
  }
  // Seeking cuts the timeline. Re-emit the preceding second of particles
  // from recorded poses so a paused replay still shows its wet wake,
  // lock-ups and gravel. No extra particle history goes into the save.
  rebuild(replay:Replay,scene:PlaybackScene,position:number){
    this.clear();
    const start=Math.max(0,position-1),steps=Math.ceil((position-start)*30);
    for(let i=1;i<=steps;i++){
      const dt=(position-start)/steps;
      const d=replay.seek(scene,start+i*dt);
      this.update(scene,d,dt,scene.track.at(d.distance));
    }
  }
  random(){this.seed=(Math.imul(1664525,this.seed)+1013904223)>>>0;return this.seed/4294967296;}
  emit(p:Point3,kind:number,speed:number,yaw:number){
    const a=this.geometry.attributes,k=this.cursor,hot=kind===3;
    const spray=kind===0?clamp(speed/67,0,1.2):0;
    const spread=(this.random()-.5)*(hot?4:2.7+spray*1.6);
    const forward=speed*(hot?.3:.05)*this.random();
    a.centre.setXYZ(k,p[0],p[1],p[2]);
    a.drift.setXYZ(k,Math.sin(yaw)*forward+Math.cos(yaw)*spread,this.random()*(hot?2.6:1.6+spray*2.2)+.1,-Math.cos(yaw)*forward+Math.sin(yaw)*spread);
    a.birth.setX(k,this.elapsed);a.life.setX(k,(hot?.28:.68)*(.62+this.random()*.76));
    a.kind.setX(k,kind);this.cursor=(k+1)%this.count;
  }
  update(game:GrandPrix,d:PlayerCar,dt:number,frame:RoadSample){
    const old=this.cursor,track=game.track;
    this.elapsed+=dt;this.time.value=this.elapsed;
    const heading=frame.yaw+d.heading-d.bodyYaw,speed=d.reverse?-d.speed:d.speed;
    this.motion.value.set(Math.sin(heading)*speed,frame.grade*speed,-Math.cos(heading)*speed);
    this.light.value=game.event.light==='night'?.59:1;
    if(dt<=0)return;
    const emit=(car:RaceCar,kind:number,rate:number)=>{
      const n=Math.floor(clamp(dt,0,.06)*rate+this.random());
      if(!n)return;
      const f=track.at(car.distance),yaw=car===d?d.heading:car.bodyYaw||0;
      for(let i=0;i<n;i++){
        const side=kind===3?(this.random()-.5)*.8:(this.random()<.5?-1:1)*.81;
        const back=(kind===2?-1.75:1.85)+this.random()*car.speed*dt;
        const p=track.position(car.distance-back*Math.cos(yaw),car.offset+side-back*Math.sin(yaw),kind===3?.07:.21);
        this.emit(p,kind,car.speed,f.yaw+yaw);
      }
    };
    if(d.speed>3){
      if(d.tyres.surfaces.some(s=>s==='gravel'||s==='grass'))emit(d,1,Math.min(160,3*d.speed));
      if(d.tyres.lock>.45||d.wheelspin>.6||Math.abs(d.slipR)>.22)emit(d,2,110);
      if(d.hit>.2||d.wallSide||(!game.water&&d.speed>63&&(d.suspension.heave<-.045||d.tyres.surfaces.includes('kerb'))))emit(d,3,d.hit>.2?460:160);
      if(game.water)emit(d,0,thrownWater(game,d)*Math.min(230,4*d.speed));
    }
    for(const car of game.ai){
      if(car.speed<9)continue;
      const gap=car.distance-d.distance;
      if(Math.abs(gap-Math.round(gap/track.length)*track.length)>100)continue;
      if(game.water)emit(car,0,thrownWater(game,car)*Math.min(190,3.7*car.speed));
      else if((car.hit??0)>.15||car.speed>75&&(car.longitudinalG??0)<-2.4)emit(car,3,100);
    }
    if(old!==this.cursor)for(const key of this.streams)this.geometry.attributes[key].needsUpdate=true;
  }
}
