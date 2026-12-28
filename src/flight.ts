import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  WebGLRenderer,
} from "three";

// One point cloud and three instanced meshes keep draw calls independent of population.
function spores() {
  const points = new BufferGeometry();
  points.setAttribute(
    "position",
    new Float32BufferAttribute(
      Array.from({ length: 960 }, () => Math.random()),
      3,
    ),
  );
  const material = new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    uniforms: { clock: { value: 0 }, wide: { value: 1 }, pulse: { value: 0 } },
    vertexShader: `
    uniform float clock,wide,pulse;
    varying float brightness;
    void main(){
      vec3 p=position;
      float age=fract(p.y+clock*(0.016+p.z*0.035));
      brightness=sin(age*3.14159)*(.55+.35*sin(clock*2.+165.*p.x)+pulse);
      float x=(p.x-.5)*wide*1.6+.045*sin(age*7.+250.*p.z);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(x,(age-.5)*1.6,p.z*.7-.35,1.);
      gl_PointSize=(3.+9.*p.z*p.z)*(1.+pulse);
    }`,
    fragmentShader: `
   varying float brightness;
   void main(){
    float a=max(0.,1.-2.*length(gl_PointCoord-.5));
    gl_FragColor=vec4(.24,1.,.88,a*a*brightness);
   }`,
  });
  const cloud = new Points(points, material);
  cloud.frustumCulled = false;
  return cloud;
}
export function flock() {
  const geo = new SphereGeometry(1, 10, 6);
  const body = new InstancedMesh(
    geo,
    new MeshBasicMaterial({ color: 0x06121d }),
    90,
  );
  const wing = new InstancedMesh(
    geo,
    new MeshBasicMaterial({
      color: new Color(0x092331),
      transparent: true,
      opacity: 0.8,
      side: DoubleSide,
    }),
    180,
  );
  const head = new InstancedMesh(
    geo,
    new MeshBasicMaterial({ color: 0x72ffe2 }),
    90,
  );
  const dummy = new Object3D();
  const particles = Array.from({ length: 90 }, () => ({
    phase: Math.random() * 6.28,
    band: Math.random(),
    speed: 0.12 + Math.random() * 0.15,
  }));
  function place(
    mesh: InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
  ) {
    dummy.scale.set(x, y, z);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  function fly(t: number, aspect: number, population: number) {
    body.count = head.count = Math.min(
      90,
      8 + Math.floor(Math.log2(1 + population) * 5),
    );
    wing.count = body.count * 2;
    for (let i = 0; i < body.count; i++) {
      const { phase, band, speed } = particles[i];
      const a = t * speed + phase;
      const x = (0.158 + 0.235 * Math.cos(a) + 0.11 * band) * aspect;
      const y =
        0.32 * band -
        0.11 +
        0.12 * Math.sin(a * 2) +
        0.018 * Math.cos(t * 2 + phase);
      const z = 0.38 * Math.sin(a);
      const k = 0.006 + band * 0.009;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, a + Math.PI / 2, 0.25 * Math.cos(2 * a));
      place(body, i, k * 1.5, k * 0.36, k * 0.46);
      dummy.translateX(k);
      place(head, i, k * 0.36, k * 0.26, k * 0.35);
      const flap = 0.3 + 0.85 * Math.sin(t * 24 + i);
      for (const side of [-1, 1]) {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, a + Math.PI / 2, 0);
        dummy.rotateX(-flap * side);
        dummy.translateZ(side * k);
        place(wing, 2 * i + (side + 1) / 2, k * 0.55, k * 0.08, k * 1.2);
      }
    }
    for (const mesh of [body, wing, head])
      mesh.instanceMatrix.needsUpdate = true;
  }
  return { meshes: [body, wing, head], fly };
}
export function attach(host: HTMLElement, getPopulation: () => number) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return;
  const renderer = new WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: true,
  });
  return animate(host, canvas, renderer, getPopulation);
}
function animate(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  renderer: WebGLRenderer,
  getPopulation: () => number,
) {
  const scene = new Scene(),
    camera = new PerspectiveCamera(38, 1, 0.1, 10);
  camera.position.z = 2;
  const cloud = spores(),
    swarm = flock();
  scene.add(cloud, ...swarm.meshes);
  host.append(canvas);
  const uniforms = cloud.material.uniforms;
  const resize = fit(host, camera, renderer, uniforms.wide);
  let visible = true,
    previous = getPopulation(),
    target = 0;
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  observer.observe(host);
  function move(e: PointerEvent) {
    target = (e.clientX / innerWidth - 0.5) * 0.12;
  }
  host.addEventListener("pointermove", move);
  renderer.setAnimationLoop((ms) => {
    if (!visible) return;
    const t = ms / 1000,
      n = getPopulation();
    uniforms.pulse.value = Math.max(
      uniforms.pulse.value,
      Math.sign(n - previous),
    );
    previous = n;
    uniforms.pulse.value *= 0.94;
    uniforms.clock.value = t;
    camera.position.x += (target - camera.position.x) * 0.04;
    swarm.fly(t, camera.aspect, n);
    renderer.render(scene, camera);
  });
  return () => {
    renderer.setAnimationLoop(null);
    resize.disconnect();
    observer.disconnect();
    host.removeEventListener("pointermove", move);
    cloud.geometry.dispose();
    cloud.material.dispose();
    disposeFlock(swarm.meshes);
    renderer.dispose();
    canvas.remove();
  };
}

function fit(
  host: HTMLElement,
  camera: PerspectiveCamera,
  renderer: WebGLRenderer,
  wide: { value: number },
) {
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (w * h === 0) return;
    camera.aspect = wide.value = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(1.6, devicePixelRatio));
    renderer.setSize(w, h);
  });
  resize.observe(host);
  return resize;
}
function disposeFlock(meshes: ReturnType<typeof flock>["meshes"]) {
  meshes[0].geometry.dispose();
  for (const mesh of meshes) {
    mesh.material.dispose();
    mesh.dispose();
  }
}
