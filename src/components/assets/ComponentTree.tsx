import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { TreeNode } from '@/api/assets';

interface Props {
  nodes: TreeNode[];
  selected: string | null;
  hidden: Record<string, boolean>;
  onSelect: (id: string | null) => void;
}

export function ComponentTree({ nodes, selected, hidden, onSelect }: Props) {
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  const term = search.trim().toLowerCase();
  function row(node: TreeNode): React.ReactNode {
    const { component_id: id, label, children } = node;
    const nested = children.map(row).filter(Boolean);
    const current = selected === id;
    if (!current && !nested.length && !(id + ' ' + label).toLowerCase().includes(term)) return null;
    const open = !!term || !collapsed[id];
    return <li key={id}>
      <div className={'flex items-center rounded-md ' + (current ? 'bg-accent/15 text-accent' : 'hover:bg-panel-strong')}>
        {children.length > 0 ? <button className="p-1" aria-label={(open ? 'Collapse ' : 'Expand ') + label} aria-expanded={open}
          disabled={!!term} onClick={() => setCollapsed({ ...collapsed, [id]: open })}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button> : <span className="w-5" />}
        <button ref={current ? active : null} className="min-w-0 flex-1 py-2 pr-1 text-left wrap-anywhere" aria-pressed={current}
          onClick={() => onSelect(current ? null : id)}>{label}</button>
        {hidden[id] && <EyeOff size={13} aria-label="Hidden" />}
      </div>
      {open && nested.length > 0 && <ul className="ml-3 border-l border-line pl-1">{nested}</ul>}
    </li>;
  }
  const rows = nodes.map(row).filter(Boolean);
  return <section aria-label="Component hierarchy" className="min-w-0 text-[13px]">
    <h2 className="mb-3 text-sm font-semibold">Components</h2>
    <Input aria-label="Find component" placeholder="Find component" className="mb-2 h-8 text-xs" value={search} onChange={e => setSearch(e.target.value)} />
    {rows.length ? <ul className="max-h-[48vh] overflow-y-auto p-1">{rows}</ul> : <p>No components found.</p>}
  </section>;
}
