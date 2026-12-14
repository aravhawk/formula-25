import * as T from 'three';
import {surfaceY,type Circuit,type RoadSample} from './circuit.ts';
import {FIELD_SIZE,waterField,PORTAL_IN,PORTAL_OUT} from './surface.ts';

// A small second view under the local road plane. The projected texture
// stays in world space between updates, even as the main camera moves.
export class WetRoad{
  rain:T.IUniform<number>;
  dryLine:T.IUniform<number>;
  tunnel:number;
  field:T.DataTexture;
  target:T.WebGLRenderTarget;
  camera:T.PerspectiveCamera;
  matrix:T.Matrix4;
  inverse:T.Matrix4;
  point:T.Vector3;
  normal:T.Vector3;
  direction:T.Vector3;
  clip:T.Plane;
  corner:T.Vector4;
  row:T.Vector4;
  constructor(water:number,track:Circuit){
    this.rain={value:water};this.dryLine={value:0};
    this.tunnel=track.event.round===8?track.length:0;
    this.field=new T.DataTexture(waterField,FIELD_SIZE,FIELD_SIZE,T.RedFormat);
    this.field.wrapS=this.field.wrapT=T.RepeatWrapping;
    this.field.magFilter=this.field.minFilter=T.LinearFilter;this.field.needsUpdate=true;
    this.target=new T.WebGLRenderTarget(8,8,{type:T.HalfFloatType});
    this.camera=new T.PerspectiveCamera();
    this.matrix=new T.Matrix4();this.inverse=new T.Matrix4();
    this.point=new T.Vector3();this.normal=new T.Vector3();this.direction=new T.Vector3();
    this.clip=new T.Plane();this.corner=new T.Vector4();this.row=new T.Vector4();
  }
  resize(w:number,h:number){
    const scale=Math.min(.48,720/w);
    this.target.setSize(Math.max(8,Math.floor(w*scale)),Math.max(8,Math.floor(h*scale)));
  }
  bind(material:T.Material){
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{reflection:{value:this.target.texture},projection:{value:this.matrix},rain:this.rain,dryLine:this.dryLine,
        waterField:{value:this.field},tunnel:{value:this.tunnel}});
      shader.vertexShader='uniform mat4 projection; attribute float lineOffset; varying float line; varying vec4 reflected; varying vec2 asphalt;\n'+shader.vertexShader.replace(
        '#include <project_vertex>',`#include <project_vertex>
        asphalt=transformed.xz;line=lineOffset;
        reflected = projection * modelMatrix * vec4(transformed, 1.0);`);
      shader.fragmentShader='uniform sampler2D reflection,waterField; uniform float rain,tunnel,dryLine; varying float line; varying vec4 reflected; varying vec2 asphalt;\n'+
        shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
          #include <roughnessmap_fragment>
          float band=1.-smoothstep(.85,2.50,abs(line));
          float water=rain*(1.+dryLine*(.52-1.25*band));
          if(tunnel>0.){
            float station=vMapUv.y*6.;
            float shade=min(station-tunnel*${PORTAL_IN},tunnel*${PORTAL_OUT}-station);
            water*=1.-.84*smoothstep(0.,16.,shade);
          }
          float level=.55*texture2D(waterField,asphalt*.0047).r+.31*texture2D(waterField,asphalt*.016).r+
                      .14*texture2D(waterField,asphalt*.0625).r;
          float pool=smoothstep(.58-.2*water,.676-.2*water,level);
          float wet=min(1.,water*(1.+.27*(pool-(.12+.60*water))));
          roughnessFactor=mix(.86,.27,wet*(.58+.42*pool));
        `).replace('#include <opaque_fragment>',`
          vec2 p = reflected.xy / max(reflected.w, 0.01) * 0.5 + 0.5;
          float fade = smoothstep(0.0,0.05,min(min(p.x,p.y),min(1.0-p.x,1.0-p.y))) *
                       (1.0-smoothstep(42.,120.,reflected.w)) * step(.01,reflected.w);
          vec2 grain = texture2D(map, vMapUv * vec2(.55,.29)).rg;
          vec2 ripple = (grain-.15)*vec2(.024,.087)*(1.-.66*pool);
          vec2 blur = vec2(0., .002 + .012*(1.-pool));
          vec3 mirror = texture2D(reflection,p+ripple).rgb*.4 +
            (texture2D(reflection,p+ripple+blur).rgb+texture2D(reflection,p+ripple-blur).rgb)*.3;
          float grazing = 1.0 - saturate(dot(normal,normalize(vViewPosition)));
          float reflectivity = (.17 + .53*pow(grazing,3.0)) * wet * fade*(.39+.61*pool);
          outgoingLight = mix(outgoingLight*(1.-.13*wet), mirror, reflectivity);
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey=()=>'wet-road';
  }
  capture(renderer:T.WebGLRenderer,scene:T.Scene,eye:T.PerspectiveCamera,f:RoadSample,offset:number){
    const {camera,point,normal,direction,clip,corner,row}=this;
    point.set(f.x+f.nx*offset,surfaceY(f,offset),f.z+f.nz*offset);
    normal.set(f.bank*f.nx-f.grade*f.nz,1,f.bank*f.nz+f.grade*f.nx).normalize();
    camera.position.copy(eye.position).sub(point).reflect(normal).add(point);
    direction.set(0,0,-1).applyQuaternion(eye.quaternion).reflect(normal).add(camera.position);
    camera.up.set(0,1,0).applyQuaternion(eye.quaternion).reflect(normal);
    camera.lookAt(direction);camera.updateMatrixWorld();
    camera.zoom=.36;
    const projection=camera.projectionMatrix.copy(eye.projectionMatrix);
    this.matrix.multiplyMatrices(projection,camera.matrixWorldInverse);
    // Oblique near plane clips terrain beneath the track. See Eric Lengyel,
    // "Oblique View Frustum Depth Projection and Clipping".
    clip.setFromNormalAndCoplanarPoint(normal,point).applyMatrix4(camera.matrixWorldInverse);
    row.set(clip.normal.x,clip.normal.y,clip.normal.z,clip.constant);
    corner.set(Math.sign(row.x),Math.sign(row.y),1,1).applyMatrix4(this.inverse.copy(projection).invert());
    row.multiplyScalar(2/row.dot(corner));
    const m=projection.elements;
    m[2]=row.x;m[6]=row.y;m[10]=row.z+1;m[14]=row.w;
    camera.projectionMatrixInverse.copy(projection).invert();
    // Reflect only cars and scenery. Road meshes live on layer 1 so the
    // reflection target can never be sampled while it is being written.
    const old=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate=false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(old);renderer.shadowMap.autoUpdate=shadows;
  }
  dispose(){this.target.dispose();this.field.dispose();}
}
