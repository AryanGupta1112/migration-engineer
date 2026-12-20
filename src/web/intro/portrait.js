import * as THREE from 'three';

const bustVertex = `
attribute float aPart, aRand;
attribute vec2 aShade;
uniform float uTime,uAssemble,uSize,uGlint,uShine,uRingRadius;
uniform vec2 uHead;
uniform vec3 uLight,uRingCenter;
varying float brightness,alpha,shine,glint,lens;
void main(){
 float head=smoothstep(-1.3,-.6,position.y);
 vec2 angle=uHead*vec2(.25+.75*head,head);
 vec2 c=cos(angle),s=sin(angle);
 mat3 rot=mat3(c.x,0.,-s.x,0.,1.,0.,s.x,0.,c.x)*mat3(1.,0.,0.,0.,c.y,s.y,0.,-s.y,c.y);
 vec3 pivot=vec3(0.,-1.,0.);
 vec3 n=rot*normal;
 vec3 home=rot*(position-pivot)+pivot+n*sin(uTime*1.4+aRand*60.)*.006;
 float r2=fract(sin(aRand*91.7)*43758.5453);
 float t=clamp((uAssemble-aRand*.45)/.55,0.,1.);
 float e=t<.5?4.*t*t*t:1.-pow(2.-2.*t,3.)*.5;
 float angle0=aRand*6.2831853;
 vec3 start=uRingCenter+vec3(sin(angle0),cos(angle0),0.)*uRingRadius*(1.+(r2-.5)*.06);
 vec3 pt=mix(start,home,e)+vec3(sin(aRand*40.+uTime*.3),cos(aRand*31.),.9+r2*1.4)*sin(e*3.14159265)*.45;
 vec3 light=uLight-pt;
 float lit=max(dot(n,normalize(light)),0.)/(1.+dot(light,light)*.32);
 float key=max(dot(n,normalize(vec3(-.5,.6,.7))),0.);
 float facing=(normalMatrix*n).z;
 float rim=pow(max(0.,1.-abs(facing)),3.);
 float b=(.3+key*.22+lit*1.5+rim*.14)*mix(.55,1.,smoothstep(-.3,.25,facing));
 b*=1.+aShade.x*(aShade.x>0.?.7:.5);
 b+=aShade.y*(.26+key*.3);
 lens=step(3.5,aPart);
 if(aPart>1.5)b*=aPart<2.5?.9:.78;
 b*=mix(1.,.7,lens)*(.7+r2*.5);
 glint=step(1.5,aPart)*(1.-smoothstep(0.,.09,abs(position.x-uGlint)));
 float band=home.y-home.x*.5-uShine;
 shine=exp(-band*band*4.);
 brightness=b+glint*1.2+shine*1.3;
 alpha=mix(.75,1.,e);
 vec4 view=modelViewMatrix*vec4(pt,1.);
 gl_PointSize=uSize*(.45+r2*r2*1.3)*(1.+shine*.6)/(-view.z);
 gl_Position=projectionMatrix*view;
}`;
const bustFragment = `
uniform vec3 uInk,uBlue,uCream;
varying float brightness,alpha,shine,glint,lens;
void main(){
 vec2 q=gl_PointCoord-.5;
 float d=dot(q,q);
 if(d>.25)discard;
 vec3 ink=mix(uInk,uCream,shine*.6);
 ink=mix(ink,uBlue,lens*.6);
 ink=mix(ink,uBlue,glint*.7);
 gl_FragColor=vec4(ink*brightness,exp(-16.*d)*alpha);
}`;
const dustVertex = `
attribute float aRand;
uniform float uTime,uDpr,uDust;
varying float brightness;
void main(){
 vec3 pt=position;
 pt.y=mod(pt.y+6.+uTime*(.03+aRand*.05),12.)-6.;
 pt.x+=sin(uTime*.2+aRand*40.)*.15;
 vec4 view=modelViewMatrix*vec4(pt,1.);
 gl_Position=projectionMatrix*view;
 gl_PointSize=22.*uDpr*(.5+aRand)/(-view.z);
 brightness=(.1+aRand*.18)*uDust;
}`;
const dustFragment = `
uniform vec3 uInk;
varying float brightness;
void main(){
 vec2 q=gl_PointCoord-.5;
 if(dot(q,q)>.25)discard;
 gl_FragColor=vec4(uInk*brightness,exp(-16.*dot(q,q)));
}`;
const lightVertex = `
uniform float uDpr,uOn;
uniform vec3 uLight;
void main(){
 vec4 view=modelViewMatrix*vec4(uLight,1.);
 gl_Position=projectionMatrix*view;
 gl_PointSize=240.*uDpr*uOn/(-view.z);
}`;
const lightFragment = `
void main(){
 float r=2.*length(gl_PointCoord-.5);
 float glow=.45*exp(-4.*r)+.7*exp(-12.*r);
 gl_FragColor=vec4(vec3(1.),1.-smoothstep(.08,.14,r)+glow);
}`;

export function draw(stage, { attributes, lo, hi }, reduce, ready) {
  const canvas = document.createElement('canvas');
  const options = { antialias: false, powerPreference: 'high-performance' };
  const context = canvas.getContext('webgl2', options);
  if (!context) throw Error('WebGL unavailable');
  const renderer = new THREE.WebGLRenderer({ ...options, context, canvas });
  renderer.setClearColor(0x0f110d);
  stage.append(canvas);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const center = new THREE.Vector3(0, -0.15, 0),
    tan = Math.tan(Math.PI / 12);
  const light = new THREE.Vector3(-1.4, 1.2, 1.6),
    target = new THREE.Vector3(),
    head = new THREE.Vector2();
  const uniforms = {};
  const rgb = (hex) => new THREE.Color(hex).convertLinearToSRGB();
  for (const [name, value] of Object.entries({
    uTime: 0,
    uAssemble: 0,
    uGlint: -9,
    uShine: 99,
    uDpr: 1,
    uSize: 26,
    uOn: 0,
    uDust: 0,
    uLight: light,
    uHead: head,
    uRingCenter: center,
    uRingRadius: 1,
    uInk: rgb(0xc9d4b8),
    uBlue: rgb(0x7fa8a3),
    uCream: rgb(0xf0e5c8),
  }))
    uniforms[name] = { value };
  function points(data, vertexShader, fragmentShader) {
    const geo = new THREE.BufferGeometry();
    for (const [name, array] of Object.entries(data)) {
      geo.setAttribute(name, new THREE.BufferAttribute(array, array.length / (data.position.length / 3)));
    }
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const object = new THREE.Points(geo, material);
    object.frustumCulled = false;
    scene.add(object);
  }
  points(attributes, bustVertex, bustFragment);
  points({ position: new Float32Array(3) }, lightVertex, lightFragment);
  const dust = new Float32Array(2700);
  for (let i = 0; i < dust.length; i += 3) {
    dust[i] = Math.random() * 18 - 9;
    dust[i + 1] = Math.random() * 12 - 6;
    dust[i + 2] = Math.random() * 8 - 6;
  }
  points(
    { position: dust, aRand: Float32Array.from({ length: 900 }, Math.random) },
    dustVertex,
    dustFragment,
  );
  const u = uniforms;
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight,
      dpr = Math.min(devicePixelRatio, 2);
    camera.aspect = w / h;
    camera.position.set(0, -0.15, Math.max(2.35 / tan, 1.7 / (tan * camera.aspect)));
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    u.uDpr.value = dpr;
    u.uSize.value = 26 * dpr;
    u.uRingRadius.value = (92 * 2 * camera.position.z * tan) / h;
  }
  resize();
  const pointer = new THREE.Vector2();
  let tracking = false,
    timeout,
    frame,
    last,
    start,
    shown = false;
  function redraw() {
    if (reduce) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    }
  }
  const leave = () => {
    tracking = false;
    redraw();
  };
  function move(e) {
    pointer.set((e.clientX / stage.clientWidth) * 2 - 1, 1 - (e.clientY / stage.clientHeight) * 2);
    tracking = true;
    clearTimeout(timeout);
    redraw();
    if (e.pointerType === 'touch') timeout = setTimeout(leave, 1500);
  }
  const listeners = new AbortController();
  const opts = { signal: listeners.signal };
  window.addEventListener(
    'resize',
    () => {
      resize();
      redraw();
    },
    opts,
  );
  window.addEventListener('pointerdown', move, opts);
  window.addEventListener('pointermove', move, opts);
  document.documentElement.addEventListener('pointerleave', leave, opts);
  function tick(now) {
    const dt = Math.min(0.05, (now - (last ?? now)) / 1000);
    last = now;
    start ??= now;
    const t = reduce ? 0 : (now - start) / 1000,
      a = reduce ? 1 : Math.min(1, t / 2.6);
    const ease = (rate) => (reduce ? 1 : 1 - Math.exp(-rate * dt));
    u.uTime.value = t;
    u.uAssemble.value = a;
    u.uOn.value += (Math.min(1, 1.6 * a) - u.uOn.value) * ease(4);
    u.uDust.value += (1 - u.uDust.value) * ease(0.8);
    const s = (t - 2.34) / 2.2,
      g = (t - 4.6) % 4.2;
    u.uShine.value = s >= 0 && s <= 1 ? 2.8 - (1 - (1 - s) ** 2) * 7.4 : 99;
    u.uGlint.value = t >= 4.6 && g < 0.9 ? lo - 0.15 + ((hi - lo + 0.3) * g) / 0.9 : -9;
    if (tracking) {
      const ySpan = (camera.position.z - 2.6) * tan;
      target.set(pointer.x * ySpan * camera.aspect, center.y + pointer.y * ySpan, 2.6);
    } else target.set(1.9 * Math.sin(0.45 * t), 0.5 + 0.8 * Math.cos(0.33 * t), 2.6);
    light.lerp(target, ease(tracking ? 5 : 1.5));
    if (!reduce) {
      const k = ease(tracking ? 3 : 1.5);
      head.x += ((tracking ? 0.5 * pointer.x : 0.35 * Math.sin(0.45 * t)) - head.x) * k;
      head.y += ((tracking ? -0.18 * pointer.y : -0.12 * Math.cos(0.33 * t)) - head.y) * k;
    }
    renderer.render(scene, camera);
    if (a > 0.55 && !shown) {
      shown = true;
      ready();
    }
    if (!reduce) frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    listeners.abort();
    clearTimeout(timeout);
    for (const obj of scene.children) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
    renderer.dispose();
    canvas.remove();
  };
}
