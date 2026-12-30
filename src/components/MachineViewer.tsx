import { tones } from '../models/inspection';
import React, { Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls, Shadow } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { RotateCcw } from "lucide-react";
import { MachineAssembly } from "../models/MachineAssembly";
import { type DbPartSpec, StepMachineAssembly } from "../models/StepMachineAssembly";
import type { SubAssemblyName } from "../models/dimensions";
import { type CameraPreset, type MachineId, MACHINES } from "../models/machines";
import type { HighlightTone } from "../models/materials";

export interface MachineViewerProps {
  modelKey: string;
  parts?: DbPartSpec[];
  modelUrl?: string | null;
  explode?: number;
  hidden?: Record<string, boolean>;
  isolated?: string | null;
  selected?: string | null;
  highlights?: Record<string, HighlightTone>;
  faultParts?: string[];
  visualMode?: "config" | "fault";
  onVisualModeChange?: (mode: "config" | "fault") => void;
  onSelect?: (componentId: string | null) => void;
  onExplodeChange?: (value: number) => void;
  onResetView?: () => void;
  showControls?: boolean;
  interactive?: boolean;
  height?: number | string;
  partLabels?: Record<string, string>;
}


const Studio = React.memo(function Studio() {
  return (
    <Environment resolution={64} frames={1}>
      <color attach="background" args={['#4b6073']} />
      <Lightformer intensity={3} position={[0, 4, 0]} scale={[8, 4, 1]} rotation={[Math.PI / 2, 0, 0]} />
      <Lightformer intensity={2} position={[3, 1, 0]} scale={[2, 6, 1]} rotation={[0, -Math.PI / 2, 0]} />
      <Lightformer intensity={2} position={[0, 1, -4]} scale={[8, 2, 1]} />
    </Environment>
  );
});

class ModelBoundary extends React.Component<React.PropsWithChildren, { failed: boolean; }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert" className="p-6">3D model unavailable. Use the component tree for inspection.</p> : this.props.children;
  }
}

function CameraRig({ preset, fit, reset, children }: React.PropsWithChildren<{ preset: CameraPreset, fit: string, reset: number; }>) {
  const { camera, size } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const root = useRef<THREE.Group>(null);
  const pending = useRef(true);
  useLayoutEffect(() => { pending.current = true; }, [fit, size.width, size.height]);
  useLayoutEffect(() => {
    camera.position.set(...preset.pos);
    controls.current?.target.set(...preset.target);
    controls.current?.update();
    pending.current = true;
  }, [camera, preset, reset]);
  // Count all passes in a frame, including any auxiliary renders.
  // Reset after presenting, so between-frame environment work is included.
  useFrame(({ scene, gl, camera }) => {
    const orbit = controls.current;
    if (pending.current && orbit && root.current && camera instanceof THREE.PerspectiveCamera) {
      const bounds = new THREE.Box3();
      root.current.updateWorldMatrix(true, true);
      root.current.traverseVisible(node => {
        if (node instanceof THREE.Mesh) bounds.expandByObject(node);
      });
      if (!bounds.isEmpty()) {
        const center = bounds.getCenter(new THREE.Vector3());
        const dir = camera.position.clone().sub(orbit.target).normalize();
        const halfY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const inverse = camera.quaternion.clone().invert();
        let distance = 0;
        root.current.traverseVisible(node => {
          if (!(node instanceof THREE.Mesh)) return;
          const box = new THREE.Box3().setFromObject(node);
          for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
            const p = new THREE.Vector3(x, y, z).sub(center).applyQuaternion(inverse);
            distance = Math.max(distance, p.z + 1.065 * Math.max(Math.abs(p.x) / camera.aspect, Math.abs(p.y)) / halfY);
          }
        });
        orbit.target.copy(center);
        camera.position.copy(center).addScaledVector(dir, distance);
        orbit.minDistance = distance * .12;
        orbit.maxDistance = distance * 5;
        orbit.update();
        pending.current = false;
      }
    }
    gl.render(scene, camera);
    if (import.meta.env.DEV) {
      const stats = gl.domElement.dataset;
      stats.calls = String(gl.info.render.calls);
      stats.peak = String(Math.max(Number(stats.peak ?? 0), gl.info.render.calls));
    }
    gl.info.reset();
  }, 1);
  return <>
    <OrbitControls ref={controls} makeDefault enableDamping={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dampingFactor={.14} />
    <group ref={root}>{children}</group>
  </>;
}

export function MachineViewer(props: MachineViewerProps) {
  const { modelKey, modelUrl } = props;
  if (!Object.hasOwn(MACHINES, modelKey)) return <div role="status" className="p-5">No 3D model available.<br />Illustrative demo geometry - not engineering CAD</div>;
  return <Viewer key={modelKey + modelUrl} {...props} />;
}

function Viewer({ modelKey, modelUrl, parts, selected = null, hidden, isolated = null, highlights, faultParts,
  explode: controlledExplode, visualMode, onVisualModeChange, onSelect, onExplodeChange, onResetView,
  height = 460, partLabels, interactive = true, showControls = true }: MachineViewerProps) {
  const machine = MACHINES[modelKey as MachineId];
  const preset = machine.cameraPresets[machine.kind === 'glb' ? 'iso_fr' : 'default'];
  const [internal, setInternal] = useState(0);
  const [mode, setMode] = useState<'config' | 'fault'>('config');
  const [hover, setHover] = useState<string | null>(null);
  const [reset, setReset] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const explode = controlledExplode ?? internal;
  const fault = (visualMode ?? mode) === 'fault';
  const merged = tones(selected, hover, highlights, fault ? faultParts : []);
  const available = useMemo(() => {
    if (typeof window === 'undefined' || !window.WebGL2RenderingContext) return false;
    try {
      const context = document.createElement('canvas').getContext('webgl2');
      context?.getExtension('WEBGL_lose_context')?.loseContext();
      return !!context;
    } catch { return false; }
  }, []);
  const change = (value: number) => { setInternal(value); onExplodeChange?.(value); };
  const toggleMode = () => { const next = fault ? 'config' : 'fault'; setMode(next); onVisualModeChange?.(next); };
  const label = (id: string) => partLabels?.[id] ?? parts?.find(p => p.component_id === id)?.label ?? id;
  const common = {
    parts, explode, highlights: merged, hiddenGroups: hidden, onSelectGroup: interactive ? onSelect : undefined,
    onHoverGroup: interactive ? setHover : undefined
  };
  return <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-panel">
    <div className="relative bg-[#dae3e9] text-slate-900" style={{ height: available ? height : 'auto', pointerEvents: interactive ? 'auto' : 'none' }}>
      {parts?.length === 0 ? <p role="status" className="p-5">No component geometry available.</p> : !available ? <p className="p-5" role="status">WebGL unavailable. Use the component tree and metadata.</p> :
        <ModelBoundary>
          {!loaded && <span className="absolute inset-0 grid place-items-center" role="status">Loading model…</span>}
          <Canvas onCreated={({ gl }) => { gl.info.autoReset = false; }} dpr={[1, 1.6]} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: .94 }}
            camera={{ position: preset.pos, fov: preset.fov, near: .001, far: 50 }}
            onPointerMissed={e => { if (interactive && e.type === 'click') onSelect?.(null); }}>
            <hemisphereLight args={['#ffffff', '#b7c6d0', 1.45]} />
            <directionalLight position={[2, 4, 3]} intensity={2} />
            <directionalLight position={[-3, 2, -2]} intensity={1.3} />
            <Suspense fallback={null}>
              <Studio />
              {!isolated && !explode && !Object.values(hidden ?? {}).some(Boolean) &&
                <Shadow color="#20303d" opacity={.43} colorStop={.24} position={[0, -.001, 0]}
                  scale={machine.kind === 'procedural' ? [1.85, 1.25, 1] : machine.id === 'nis_50_32_160' ? [.74, .6, 1] : [.52, .32, 1]} />}
              <CameraRig preset={preset} reset={reset} fit={JSON.stringify([explode, hidden, isolated, parts])}>
                <group onUpdate={() => setLoaded(true)} />
                {machine.kind === 'procedural' ? <MachineAssembly {...common}
                  selectedGroup={selected as SubAssemblyName | null} isolatedGroup={isolated as SubAssemblyName | null}
                  hiddenGroups={hidden as Record<SubAssemblyName, boolean>} /> :
                  <StepMachineAssembly {...common} machine={machine} modelUrl={modelUrl}
                    selectedGroup={selected} isolatedGroup={isolated} />}
              </CameraRig>
            </Suspense>
          </Canvas>
          {hover && <span className="pointer-events-none absolute top-3 left-3 rounded bg-canvas/85 px-2 py-1 text-xs text-white">{label(hover)}</span>}
        </ModelBoundary>}
    </div>
    <div className="px-3 py-2 text-xs text-ink-muted">Illustrative demo geometry - not engineering CAD</div>
    {showControls && interactive && available && parts?.length !== 0 && <div className="flex flex-wrap items-center gap-3 border-t border-line p-3 text-xs">
      <label className="flex flex-1 items-center gap-2">Explode
        <input className="min-w-16 flex-1 accent-accent" aria-label="Explode" type="range" min={0} max={1} step={.01} value={explode} onChange={e => change(+e.target.value)} />
        <span className="w-9 tabular-nums">{Math.round(explode * 100)}%</span>
      </label>
      {!!faultParts?.length && <button aria-pressed={fault} onClick={toggleMode}>Fault mode</button>}
      <button className="flex items-center gap-1 text-accent" onClick={() => { change(0); setReset(n => n + 1); setHover(null); onSelect?.(null); onResetView?.(); }}><RotateCcw size={14} />Reset view</button>
    </div>}
    <span className="sr-only" aria-live="polite">{selected ? label(selected) + ' selected' : 'Selection cleared'}</span>
  </div>;
}
