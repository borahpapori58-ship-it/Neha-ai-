import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Box, AlertCircle } from 'lucide-react';
import type { OrbState } from '../types';

interface Avatar3DViewerProps {
  url: string;
  orbState?: OrbState;
  className?: string;
  name?: string;
  compact?: boolean;
}

export function Avatar3DViewer({
  url,
  orbState = 'idle',
  className = '',
  name,
  compact = false,
}: Avatar3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const orbStateRef = useRef<OrbState>(orbState);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    orbStateRef.current = orbState;
  }, [orbState]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !url) return;

    let disposed = false;
    let rafId = 0;
    let mixer: THREE.AnimationMixer | null = null;
    let loadedModel: THREE.Object3D | null = null;

    setLoading(true);
    setErrorMsg('');

    const width = Math.max(container.clientWidth, 160);
    const height = Math.max(container.clientHeight, 120);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 100);
    camera.position.set(0, 0.4, 3.2);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setLoading(false);
      setErrorMsg('WebGL is unavailable on this device.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    // Balanced studio lighting (Hemisphere + Key + Neon Cyan/Magenta Rims)
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x1e1b4b, 1.35);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(2.8, 3.5, 4.0);
    scene.add(key);

    const rimCyan = new THREE.DirectionalLight(0x22d3ee, 1.25);
    rimCyan.position.set(-3.2, 1.4, -2.6);
    scene.add(rimCyan);

    const rimMagenta = new THREE.DirectionalLight(0xe879f9, 1.1);
    rimMagenta.position.set(3.2, 0.6, -2.4);
    scene.add(rimMagenta);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = !compact;
    controls.minDistance = 0.8;
    controls.maxDistance = 12;
    controls.autoRotate = compact;
    controls.autoRotateSpeed = 1.4;

    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        loadedModel = root;

        // Compute bounding box & normalize size so ANY 3D avatar fits cleanly
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const scale = 1.85 / maxDim;
        root.scale.setScalar(scale);
        root.position.set(-center.x * scale, -center.y * scale, -center.z * scale);

        scene.add(root);
        controls.target.set(0, 0, 0);
        camera.position.set(0, 0.18, 2.85);
        controls.update();

        if (gltf.animations && gltf.animations.length > 0) {
          mixer = new THREE.AnimationMixer(root);
          const action = mixer.clipAction(gltf.animations[0]);
          action.play();
        }
        setLoading(false);
      },
      undefined,
      (err) => {
        if (disposed) return;
        console.warn('[Avatar3DViewer] GLTF load error:', err);
        setLoading(false);
        setErrorMsg(
          'Could not preview this 3D file directly. Best supported formats are .glb and self-contained .gltf.'
        );
      }
    );

    const handleResize = () => {
      if (disposed || !container) return;
      const w = Math.max(container.clientWidth, 120);
      const h = Math.max(container.clientHeight, 100);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', handleResize);
    }

    const clock = new THREE.Clock();
    const baseY = () => (loadedModel ? loadedModel.position.y : 0);
    let capturedBaseY: number | null = null;

    const animate = () => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;

      if (mixer) mixer.update(dt);

      if (loadedModel) {
        if (capturedBaseY === null) capturedBaseY = baseY();
        const st = orbStateRef.current;
        const bobAmp = st === 'speaking' ? 0.045 : st === 'listening' ? 0.028 : 0.015;
        const bobFreq = st === 'speaking' ? 6.5 : st === 'thinking' ? 3.5 : 1.7;
        loadedModel.position.y = capturedBaseY + Math.sin(t * bobFreq) * bobAmp;

        // Subtle rim glow response
        rimCyan.intensity = st === 'listening' ? 2.4 : st === 'thinking' ? 1.8 : 1.15;
        rimMagenta.intensity = st === 'speaking' ? 2.5 : 1.05;
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener('resize', handleResize);
      controls.dispose();
      if (mixer) mixer.stopAllAction();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            if (!m) return;
            const std = m as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.normalMap?.dispose();
            std.roughnessMap?.dispose();
            std.metalnessMap?.dispose();
            std.emissiveMap?.dispose();
            m.dispose();
          });
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [url, compact]);

  return (
    <div
      className={`relative overflow-hidden bg-[radial-gradient(circle_at_50%_35%,rgba(124,58,237,0.28),rgba(6,10,30,0.92))] ${className}`}
    >
      <div ref={containerRef} className="h-full w-full" aria-label={name ? `3D Avatar ${name}` : '3D Avatar Viewer'} />

      {loading && !errorMsg ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#050816]/65 text-xs text-cyan-200">
          <Box className="h-5 w-5 animate-pulse text-fuchsia-300" />
          <span>Loading 3D avatar…</span>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#050816]/90 p-3 text-center">
          <AlertCircle className="h-5 w-5 text-amber-300" />
          <p className="text-[11px] font-semibold text-amber-200">{name || '3D File'}</p>
          <p className="text-[10px] leading-snug text-slate-300">{errorMsg}</p>
        </div>
      ) : null}
    </div>
  );
}
