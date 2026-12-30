/// <reference types="node" />
import { createRequire } from 'node:module';
import { BoxGeometry, BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MachineViewer } from './MachineViewer';

it('keeps the honesty label and switches fallback state without WebGL', () => {
  const { rerender } = render(<MachineViewer modelKey="nis_50_32_160" selected="electricMotor" />);
  expect(screen.getByText(/WebGL unavailable/)).toBeInTheDocument();
  expect(screen.getByText('Illustrative demo geometry - not engineering CAD')).toBeInTheDocument();
  rerender(<MachineViewer modelKey="unknown" />);
  expect(screen.getByText(/No 3D model/)).toBeInTheDocument();
});

it('shares geometry constructors with the Node Fiber entry and Three utilities', () => {
  const require = createRequire(import.meta.url);
  const fiberRequire = createRequire(require.resolve('@react-three/fiber'));
  expect(BufferGeometry === fiberRequire('three').BufferGeometry).toBe(true);
  const box = new BoxGeometry();
  const merged = mergeGeometries([box]);
  expect(merged).toBeInstanceOf(BufferGeometry);
  merged.dispose();
  box.dispose();
});
