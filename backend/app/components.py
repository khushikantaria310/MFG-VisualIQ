"""Validate the parent graph before returning any component hierarchy."""

from app.schemas import ComponentOut, ComponentTreeNode


def build_component_tree(items: list[ComponentOut]) -> list[ComponentTreeNode]:
    nodes = {p.component_id: ComponentTreeNode(**p.model_dump(), children=[]) for p in items}
    if len(nodes) != len(items):
        raise ValueError("Duplicate component ID")
    roots = []
    for node in nodes.values():
        if node.parent_component_id is None:
            roots.append(node)
        elif node.parent_component_id in nodes:
            nodes[node.parent_component_id].children.append(node)
        else:
            raise ValueError("Unknown parent component")
    # Each unique node has at most one parent. Unreachable nodes imply a cycle.
    stack = list(roots)
    count = 0
    while stack:
        count += 1
        current = stack.pop()
        stack.extend(current.children)
    if count != len(nodes):
        raise ValueError("Cyclic component hierarchy")
    return roots
