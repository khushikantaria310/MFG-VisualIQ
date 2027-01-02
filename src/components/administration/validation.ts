import type { Part } from '@/api/assets';
import type { Model, Metric } from '@/api/administration';

export function hierarchyError(parts: Pick<Part, 'component_id' | 'parent_component_id'>[], model: Model) {
  const parents = new Map(parts.map(p => [p.component_id, p.parent_component_id]));
  if (parents.size !== parts.length) return 'Duplicate component ID.';
  if (parents.size !== model.parts.length || model.parts.some(p => !parents.has(p.component_id))) {
    return 'Every component must belong to the selected model.';
  }
  for (const part of model.parts) {
    const path = new Set([part.component_id]);
    const parent = parents.get(part.component_id);
    let ancestor = parent;
    while (ancestor != null) {
      if (!parents.has(ancestor)) return 'Unknown parent on this machine.';
      if (path.has(ancestor)) return 'A component cannot be its own ancestor.';
      path.add(ancestor);
      ancestor = parents.get(ancestor);
    }
    if (path.size > 2) return '3D isolation supports one level of children.';
    if ((model.model_key === 'fanel_mikser' || part.parent_component_id) && parent !== part.parent_component_id) {
      return 'The illustrative model fixes this mounting point.';
    }
  }
}

export function metricError(metrics: Metric[]) {
  const keys = new Set<string>();
  for (const metric of metrics) {
    const key = metric.key.trim().toLowerCase();
    if (!key || !metric.label.trim() || !metric.unit.trim()) return 'Provide a key, label and unit for each metric.';
    if (keys.has(key)) return 'Duplicate metric key — ' + key;
    keys.add(key);
    if (![metric.min_value, metric.max_value].every(Number.isFinite) || metric.min_value >= metric.max_value) {
      return 'Minimum must be below maximum for ' + metric.label + '.';
    }
  }
}
