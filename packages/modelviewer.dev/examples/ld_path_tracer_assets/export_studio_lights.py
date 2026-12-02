# Export area lights from a Blender lighting template as three.js rect lights.
# The brief for this file is studio-light-recipe.md in this directory.
#
# The world background is not included. Area lights emit along local -Z in
# Blender and in the path tracer. Y-up is (x, z, -y). zAxis is the +Z normal.
#
#   blender scene.blend --python export_studio_lights.py -- lights.json

import json
import math
import sys

import bpy
from mathutils import Vector


def to_three(vector):
    return (vector.x, vector.z, -vector.y)


def cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def length(vector):
    return math.sqrt(vector[0] ** 2 + vector[1] ** 2 + vector[2] ** 2)


def world_strength(scene):
    world = scene.world
    if world is None or world.node_tree is None:
        return 0.0
    for node in world.node_tree.nodes:
        if node.type != 'BACKGROUND':
            continue
        socket = node.inputs.get('Strength')
        if socket is not None:
            return float(socket.default_value)
    return 0.0


def area_light(obj):
    light = obj.data
    matrix = obj.matrix_world
    scale = matrix.to_scale()
    rotation = matrix.to_3x3()
    x_dir = (rotation @ Vector((1.0, 0.0, 0.0))).normalized()
    y_dir = (rotation @ Vector((0.0, 1.0, 0.0))).normalized()
    z_dir = (rotation @ Vector((0.0, 0.0, 1.0))).normalized()
    width = float(light.size) * float(scale.x)
    if light.shape == 'RECTANGLE':
        height = float(light.size_y) * float(scale.y)
    else:
        height = float(light.size) * float(scale.y)
    # Local +Z is the rect normal. The path tracer emits along -Z.
    x_axis = to_three(x_dir)
    y_axis = to_three(y_dir)
    z_axis = to_three(z_dir)
    handed = cross(x_axis, y_axis)
    drift = length((
        handed[0] - z_axis[0],
        handed[1] - z_axis[1],
        handed[2] - z_axis[2],
    ))
    if drift > 1e-4:
        raise RuntimeError(f'{obj.name} basis is not right-handed ({drift})')
    area = width * height
    energy = float(light.energy)
    normalize = bool(getattr(light, 'normalize', True))
    # three.js rect intensity is nits: power / (area * pi). See RectAreaLight.power.
    if normalize:
        intensity = energy / (area * math.pi) if area > 0 else 0.0
    else:
        intensity = energy / math.pi
    return {
        'name': obj.name,
        'shape': light.shape,
        'color': [float(channel) for channel in light.color],
        'width': width,
        'height': height,
        'power': energy,
        'normalize': normalize,
        'spread': float(getattr(light, 'spread', math.pi)),
        'intensity': intensity,
        'position': list(to_three(matrix.translation)),
        'xAxis': list(x_axis),
        'yAxis': list(y_axis),
        'zAxis': list(z_axis),
    }


def principled(obj):
    if not obj.material_slots:
        return None
    material = obj.material_slots[0].material
    if material is None or material.node_tree is None:
        return None
    for node in material.node_tree.nodes:
        if node.type != 'BSDF_PRINCIPLED':
            continue
        base = node.inputs.get('Base Color')
        rough = node.inputs.get('Roughness')
        metal = node.inputs.get('Metallic')
        if base is None or base.is_linked:
            print(f'skip {obj.name}: base color is not a flat value')
            return None
        if rough is not None and rough.is_linked:
            print(f'skip {obj.name}: roughness is textured')
            return None
        color = [float(channel) for channel in base.default_value[:3]]
        roughness = float(rough.default_value) if rough is not None else 1.0
        metalness = 0.0
        if metal is not None and not metal.is_linked:
            metalness = float(metal.default_value)
        return color, roughness, metalness
    return None


def bounce_surface(obj):
    # Lighting-template meshes are bounce cards. The product is not in this file.
    params = principled(obj)
    if params is None:
        return None
    color, roughness, metalness = params
    positions = []
    indices = []
    for poly in obj.data.polygons:
        corners = []
        for vertex_index in poly.vertices:
            world = obj.matrix_world @ obj.data.vertices[vertex_index].co
            corners.append(to_three(world))
        if len(corners) < 3:
            continue
        normal = to_three((obj.matrix_world.to_3x3() @ poly.normal).normalized())
        edge_u = (
            corners[1][0] - corners[0][0],
            corners[1][1] - corners[0][1],
            corners[1][2] - corners[0][2],
        )
        edge_v = (
            corners[2][0] - corners[0][0],
            corners[2][1] - corners[0][1],
            corners[2][2] - corners[0][2],
        )
        faced = cross(edge_u, edge_v)
        if sum(component * axis for component, axis in zip(faced, normal)) < 0.0:
            corners.reverse()
        base = len(positions) // 3
        for corner in corners:
            positions.extend(float(component) for component in corner)
        for offset in range(1, len(corners) - 1):
            indices.extend((base, base + offset, base + offset + 1))
    if not indices:
        return None
    return {
        'name': obj.name,
        'color': color,
        'roughness': roughness,
        'metalness': metalness,
        'positions': positions,
        'indices': indices,
    }


def presentation(scene):
    film = float(getattr(scene.cycles, 'film_exposure', 1.0))
    view = float(scene.view_settings.exposure)
    # Cycles film exposure is a linear multiplier. Color-management view
    # exposure is stops, applied as 2^stops on top of that.
    exposure = film * (2.0 ** view)
    transform = scene.view_settings.view_transform
    look = scene.view_settings.look or ''
    tone_mapping = None
    if transform == 'Filmic' and look == 'High Contrast':
        tone_mapping = 'filmic-high-contrast'
    return exposure, tone_mapping


def main():
    if '--' not in sys.argv:
        raise SystemExit('pass the output path after --')
    out_path = sys.argv[sys.argv.index('--') + 1]
    scene = bpy.context.scene
    lights = [
        area_light(obj)
        for obj in scene.objects
        if obj.type == 'LIGHT' and obj.data.type == 'AREA' and not obj.hide_render
    ]
    strength = world_strength(scene)
    exposure, tone_mapping = presentation(scene)
    surfaces = []
    for obj in scene.objects:
        if obj.type != 'MESH' or obj.hide_render:
            continue
        surface = bounce_surface(obj)
        if surface is not None:
            surfaces.append(surface)
    payload = {
        'worldStrength': strength,
        'environmentIntensity': 0.0 if strength == 0.0 else 1.0,
        'exposure': exposure,
        'lights': lights,
    }
    if surfaces:
        payload['surfaces'] = surfaces
    if tone_mapping is not None:
        payload['toneMapping'] = tone_mapping
    with open(out_path, 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=2)
        handle.write('\n')
    print(f"exposure {exposure:.6f} tone {tone_mapping}")
    for entry in lights:
        print(
            f"{entry['name']}: power {entry['power']:.3f} "
            f"size {entry['width']:.3f}x{entry['height']:.3f} "
            f"spread {math.degrees(entry['spread']):.2f}deg "
            f"intensity {entry['intensity']:.4f} "
            f"pos {entry['position']}"
        )
    for surface in surfaces:
        print(
            f"surface {surface['name']}: rough {surface['roughness']:.3f} "
            f"color {surface['color']} tris {len(surface['indices']) // 3}"
        )


if __name__ == '__main__':
    main()
