/* ================= NAVIGATION ================= */
const slides = Array.from(document.querySelectorAll('.slide'));
const total = slides.length;
let current = 0;

const navWrap = document.getElementById('nav');
slides.forEach((_, i) => {
  const b = document.createElement('button');
  b.className = 'dot-btn' + (i === 0 ? ' active' : '');
  b.addEventListener('click', () => goTo(i));
  navWrap.appendChild(b);
});
const dots = Array.from(navWrap.children);

function goTo(i){
  i = Math.max(0, Math.min(total - 1, i));
  if(i === current) return;
  slides[current].classList.remove('active');
  dots[current].classList.remove('active');
  current = i;
  slides[current].classList.add('active');
  dots[current].classList.add('active');
  handleSceneVisibility();
}

document.getElementById('nav-prev').addEventListener('click', () => goTo(current - 1));
document.getElementById('nav-next').addEventListener('click', () => goTo(current + 1));
document.addEventListener('keydown', (e) => {
  if(['ArrowRight','PageDown',' '].includes(e.key)){ e.preventDefault(); goTo(current + 1); }
  if(['ArrowLeft','PageUp'].includes(e.key)){ e.preventDefault(); goTo(current - 1); }
});
let touchX = null;
document.getElementById('stage').addEventListener('touchstart', e => touchX = e.touches[0].clientX);
document.getElementById('stage').addEventListener('touchend', e => {
  if(touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if(Math.abs(dx) > 50) goTo(current + (dx < 0 ? 1 : -1));
  touchX = null;
});

/* =========================================================
   SLIDE 2 : 발전기 — 코일 회전에 따른 "실제 전류 흐름" 시각화
   전류의 실제 값 i(t) = sin(theta) 를 그대로 사용해서
   - 코일을 도는 작은 입자(전하)들의 이동 방향/속도를 그 값에 직접 연동
   - 오른쪽 아래 그래프에 유도기전력 파형을 실시간으로 그림
   ========================================================= */
const genScene = (function(){
  const c3d = document.getElementById('gen-canvas');
  const speedSlider = document.getElementById('gen-speed');
  const speedVal = document.getElementById('gen-speed-val');

  let renderer, scene, camera, coil, loop, running = false;
  let theta = 0;
  let speedMul = 1;
  const CHARGE_COUNT = 10;
  const charges = [];
  const chargeAngle = [];
  const RING_R = 1.0;
  let chargePhase = 0;

  function init(){
    const rect = c3d.getBoundingClientRect();
    renderer = new THREE.WebGLRenderer({ canvas:c3d, alpha:true, antialias:true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(rect.width, rect.height, false);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, rect.width/rect.height, 0.1, 100);
    camera.position.set(3.2, 1.4, 3.4);
    camera.lookAt(0,0,0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const pl = new THREE.PointLight(0xffffff, 0.8, 20); pl.position.set(3,3,3); scene.add(pl);

    // 외부 자기장 (균일한 정적 자기장, 발전기의 자석에 해당)
    for(let z=-1.1; z<=1.1; z+=0.55){
      const dir = new THREE.Vector3(1,0,0);
      const origin = new THREE.Vector3(-1.7,0,z);
      const arrow = new THREE.ArrowHelper(dir, origin, 3.4, 0x555a62, 0.16, 0.08);
      scene.add(arrow);
    }

    coil = new THREE.Group();
    loop = new THREE.Mesh(
      new THREE.TorusGeometry(RING_R, 0.035, 10, 42),
      new THREE.MeshStandardMaterial({ color:0x2b3038, roughness:0.5 })
    );
    loop.rotation.x = Math.PI/2;
    coil.add(loop);

    const axis = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025,0.025,2.4,10),
      new THREE.MeshStandardMaterial({ color:0x6a707a })
    );
    axis.rotation.z = Math.PI/2;
    coil.add(axis);

    // 코일을 따라 도는 전하 입자 — loop의 자식으로 붙여서 회전을 그대로 상속받음
    for(let i=0;i<CHARGE_COUNT;i++){
      const a = (i/CHARGE_COUNT) * Math.PI*2;
      chargeAngle.push(a);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 10, 10),
        new THREE.MeshBasicMaterial({ color:0xe8e8e8 })
      );
      dot.position.set(RING_R*Math.cos(a), RING_R*Math.sin(a), 0);
      loop.add(dot);
      charges.push(dot);
    }

    scene.add(coil);

    window.addEventListener('resize', resize);
    resize();
  }
  function resize(){
    const rect = c3d.getBoundingClientRect();
    if(rect.width===0||rect.height===0) return;
    renderer.setSize(rect.width, rect.height, false);
    camera.aspect = rect.width/rect.height;
    camera.updateProjectionMatrix();
  }

  // ---- 유도기전력 그래프 (2D canvas, panel 안에 추가로 그림) ----
  let waveCanvas, wctx, ww, wh, dpr;
  const waveHistory = [];
  function ensureWaveCanvas(){
    if(waveCanvas) return;
    waveCanvas = document.createElement('canvas');
    waveCanvas.style.position = 'absolute';
    waveCanvas.style.left = '0'; waveCanvas.style.bottom = '0';
    waveCanvas.style.width = '100%'; waveCanvas.style.height = '30%';
    waveCanvas.style.borderTop = '1px solid var(--line)';
    c3d.parentElement.appendChild(waveCanvas);
    c3d.style.height = '70%';
    wctx = waveCanvas.getContext('2d');
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    resizeWave();
    window.addEventListener('resize', resizeWave);
  }
  function resizeWave(){
    const r = waveCanvas.getBoundingClientRect();
    ww = r.width; wh = r.height;
    waveCanvas.width = ww*dpr; waveCanvas.height = wh*dpr;
    wctx.setTransform(dpr,0,0,dpr,0,0);
  }
  function drawWave(i_t){
    wctx.clearRect(0,0,ww,wh);
    wctx.strokeStyle = 'rgba(255,255,255,0.12)';
    wctx.beginPath(); wctx.moveTo(0, wh/2); wctx.lineTo(ww, wh/2); wctx.stroke();
    wctx.beginPath();
    waveHistory.forEach((v,i) => {
      const x = ww - (waveHistory.length - i);
      const y = wh/2 - v * (wh*0.38);
      i===0 ? wctx.moveTo(x,y) : wctx.lineTo(x,y);
    });
    wctx.strokeStyle = '#4fc3f7'; wctx.lineWidth = 2; wctx.stroke();
    wctx.fillStyle = '#9aa0aa'; wctx.font = '10px JetBrains Mono, monospace';
    wctx.fillText('i(t) = sin(θ)   θ\' = ' + speedMul.toFixed(1) + '×', 8, 14);
  }

  function tick(){
    if(!running) return;
    theta += 0.03 * speedMul;
    coil.rotation.x = theta;

    const i_t = Math.sin(theta); // 실제 유도 전류(상대값) — 이 값으로 전하 이동을 그대로 구동
    chargePhase += i_t * 0.12;   // 전류 값이 클수록 빨리, 부호가 바뀌면 반대로 흐름
    charges.forEach((dot, idx) => {
      const a = chargeAngle[idx] + chargePhase;
      dot.position.set(RING_R*Math.cos(a), RING_R*Math.sin(a), 0);
    });

    renderer.render(scene, camera);
    waveHistory.push(i_t);
    if(waveHistory.length > 260) waveHistory.shift();
    drawWave(i_t);
    requestAnimationFrame(tick);
  }

  speedSlider.addEventListener('input', () => {
    speedMul = parseFloat(speedSlider.value);
    speedVal.textContent = speedMul.toFixed(1) + '×';
  });

  return {
    start(){
      if(!renderer){ init(); }
      ensureWaveCanvas();
      if(!running){ running = true; tick(); }
    },
    stop(){ running = false; }
  };
})();

/* =========================================================
   SLIDE 3 : 노이즈 도선 vs 역위상 상쇄 도선
   - 도선을 따라 흐르는 전하(전류)의 실제 방향/속도를 전류값에 직접 연동
   - 도선을 감싸는 자기장은 앙페르 법칙(오른손 법칙)에 따라
     전류 방향이 바뀌면 회전(순환) 방향도 함께 뒤집히도록 구현
   - 두 도선 모두 60Hz 근방의 저주파이므로, 큐비트 근처 자기장은
     "밖으로 퍼져나가는 파동"이 아니라 도선 전체가 같은 위상으로
     동시에 세졌다 약해지는 준정적(quasi-static) 형태로 표현
   ========================================================= */
const noiseScene = (function(){
  const canvas = document.getElementById('noise-canvas');
  const freqSlider = document.getElementById('noise-freq');
  const freqVal = document.getElementById('noise-freq-val');

  let renderer, scene, camera, qubit, running = false, t = 0;
  let cancelOn = true, freqMul = 1;

  const WIRE_LEN = 3.2;
  const noiseCharges = [], cancelCharges = [];
  const CHARGE_COUNT = 6;
  let chargeOffsetNoise = 0, chargeOffsetCancel = 0;

  const noiseFieldArrows = [], cancelFieldArrows = [];
  const FIELD_ANGLES = [0, Math.PI/2, Math.PI, Math.PI*1.5];
  const FIELD_R = 0.55;

  function makeWireWithCharges(x, color){
    const wire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04,0.04,WIRE_LEN,10),
      new THREE.MeshStandardMaterial({ color })
    );
    wire.position.set(x,0,0);
    scene.add(wire);

    const charges = [];
    for(let i=0;i<CHARGE_COUNT;i++){
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 10, 10),
        new THREE.MeshBasicMaterial({ color:0xf2f3f5 })
      );
      const baseY = (i/CHARGE_COUNT)*WIRE_LEN - WIRE_LEN/2;
      dot.position.set(x, baseY, 0);
      dot.userData.baseY = baseY;
      scene.add(dot);
      charges.push(dot);
    }
    return { wire, charges };
  }

  function makeFieldArrows(x, color){
    // 도선은 y축 방향으로 서 있음 -> 자기장 순환 원은 x-z 평면에서 도선을 감싸야 함 (앙페르 법칙)
    const arrows = [];
    FIELD_ANGLES.forEach((ang) => {
      const pos = new THREE.Vector3(x + FIELD_R*Math.cos(ang), 0, FIELD_R*Math.sin(ang));
      const tangent = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang)).normalize();
      const arrow = new THREE.ArrowHelper(tangent, pos, 0.32, color, 0.1, 0.06);
      arrow.line.material.transparent = true;
      arrow.cone.material.transparent = true;
      scene.add(arrow);
      arrows.push({ helper: arrow, tangent, pos });
    });
    return arrows;
  }

  function init(){
    const rect = canvas.getBoundingClientRect();
    renderer = new THREE.WebGLRenderer({ canvas, alpha:true, antialias:true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.setSize(rect.width, rect.height, false);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(46, rect.width/rect.height, 0.1, 100);
    camera.position.set(0, 0.9, 5.2);
    camera.lookAt(0,0,0);
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));

    const { charges: nCharges } = makeWireWithCharges(-1.8, 0xc97a68);
    noiseCharges.push(...nCharges);
    const { charges: cCharges } = makeWireWithCharges(1.8, 0x4fc3f7);
    cancelCharges.push(...cCharges);

    noiseFieldArrows.push(...makeFieldArrows(-1.8, 0xc97a68));
    cancelFieldArrows.push(...makeFieldArrows(1.8, 0x4fc3f7));

    qubit = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 28, 28),
      new THREE.MeshStandardMaterial({ color:0xe8e8e8, roughness:0.4 })
    );
    scene.add(qubit);

    window.addEventListener('resize', resize);
    resize();
  }
  function resize(){
    const rect = canvas.getBoundingClientRect();
    if(rect.width===0||rect.height===0) return;
    renderer.setSize(rect.width, rect.height, false);
    camera.aspect = rect.width/rect.height;
    camera.updateProjectionMatrix();
  }

  function updateWire(charges, offsetDelta, current){
    charges.forEach(dot => {
      let y = dot.userData.baseY + offsetDelta;
      y = ((y + WIRE_LEN/2) % WIRE_LEN + WIRE_LEN) % WIRE_LEN - WIRE_LEN/2;
      dot.position.y = y;
    });
  }

  function updateFieldArrows(arrows, current){
    const mag = Math.min(1, Math.abs(current));
    const dir = current >= 0 ? 1 : -1;
    arrows.forEach(({ helper, tangent }) => {
      helper.setDirection(tangent.clone().multiplyScalar(dir));
      helper.setLength(0.22 + mag*0.22, 0.09, 0.05);
      helper.line.material.opacity = 0.25 + mag*0.65;
      helper.cone.material.opacity = 0.25 + mag*0.65;
    });
  }

  function tick(){
    if(!running) return;
    t += 0.045 * freqMul;

    const iNoise = Math.sin(t);
    const iCancel = cancelOn ? Math.sin(t + Math.PI) : 0;

    chargeOffsetNoise += iNoise * 0.09;
    chargeOffsetCancel += iCancel * 0.09;
    updateWire(noiseCharges, chargeOffsetNoise, iNoise);
    updateWire(cancelCharges, chargeOffsetCancel, iCancel);

    updateFieldArrows(noiseFieldArrows, iNoise);
    updateFieldArrows(cancelFieldArrows, iCancel);

    const residual = Math.abs(iNoise + iCancel);
    qubit.scale.setScalar(1 + residual*0.16);

    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }

  freqSlider.addEventListener('input', () => {
    freqMul = parseFloat(freqSlider.value);
    freqVal.textContent = freqMul.toFixed(1) + '×';
  });

  return {
    start(){ if(!renderer) init(); if(!running){ running = true; tick(); } },
    stop(){ running = false; },
    setCancel(v){ cancelOn = v; }
  };
})();

let cancelOnState = true;
document.getElementById('cancel-toggle').addEventListener('click', function(){
  cancelOnState = !cancelOnState;
  noiseScene.setCancel(cancelOnState);
  this.textContent = '노이즈 상쇄 : ' + (cancelOnState ? 'ON' : 'OFF');
});

/* ================= scene visibility control ================= */
function handleSceneVisibility(){
  genScene.stop(); noiseScene.stop();
  if(slides[current].id === 'slide-2') genScene.start();
  if(slides[current].id === 'slide-3') noiseScene.start();
}

/* 모든 씬이 정의된 뒤 마지막에 한 번만 호출 (TDZ 오류 방지) */
handleSceneVisibility();