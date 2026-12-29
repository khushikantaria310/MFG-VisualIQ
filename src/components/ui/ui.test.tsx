import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';

describe('UI primitives', () => {
  it('renders Button with the default type and forwards refs', () => {
    const ref = createRef<HTMLButtonElement>();

    render(
      <Button ref={ref} variant="secondary" size="sm">
        Action
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Action' });

    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('border-line');
    expect(ref.current).toBe(button);
  });

  it('supports submit type and disabled state on Button', () => {
    render(
      <Button type="submit" disabled>
        Save
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Save' });

    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toBeDisabled();
  });

  it('renders Badge variant styling', () => {
    render(<Badge variant="demo">Demo</Badge>);

    expect(screen.getByText('Demo')).toHaveClass('text-warning');
  });

  it('composes Card sections', () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Title</CardTitle>
          <CardDescription>Description</CardDescription>
        </CardHeader>
        <CardContent>Body</CardContent>
      </Card>,
    );

    expect(
      screen.getByRole('heading', { name: 'Title' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Description')).toBeInTheDocument();
    expect(screen.getByText('Body')).toBeInTheDocument();
  });

  it('renders Input with forwarded ref and custom class names', () => {
    const ref = createRef<HTMLInputElement>();

    render(<Input ref={ref} placeholder="Search" className="custom-class" />);

    const input = screen.getByPlaceholderText('Search');

    expect(ref.current).toBe(input);
    expect(input).toHaveClass('custom-class');
  });
});
