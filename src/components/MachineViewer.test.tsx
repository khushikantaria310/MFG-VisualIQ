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
