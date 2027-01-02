"""Validate the parent graph before returning any component hierarchy."""

from app.errors import ApiException
from app.schemas import ComponentOut, ComponentTreeNode


def validate_model_hierarchy(manifest: dict, parents: dict[str, str | None]) -> None:
    """GLB isolation follows direct children. Mixer groups and NIS internals have fixed mounts."""
    original = {p["component_id"]: p.get("parent_component_id") for p in manifest["parts"]}
    if parents.keys() != original.keys():
        raise ApiException(422, "invalid_part", "Include every component of the selected model exactly once.")
    for key, parent in parents.items():
        path = {key}
        ancestor = parent
        while ancestor is not None:
            if ancestor not in parents:
                raise ApiException(422, "invalid_parent", "Choose a parent within this machine type.")
            if ancestor in path:
                raise ApiException(422, "invalid_parent", "The component hierarchy contains a cycle.")
            path.add(ancestor)
            ancestor = parents[ancestor]
        if len(path) > 2:
            raise ApiException(422, "invalid_parent", "3D isolation supports only direct children of root groups.")
        if (original[key] or manifest["model_key"] == "fanel_mikser") and parent != original[key]:
            raise ApiException(422, "invalid_parent", f"The model fixes the mounting point of {key}.")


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
