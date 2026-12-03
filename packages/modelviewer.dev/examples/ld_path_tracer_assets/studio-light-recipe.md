# Studio light export

Use this when a lighting template is new or an artist has moved, resized, or re-powered a lamp. The processor writes a lights file. The viewer reads that file and places the lamps. The lamps are not baked into the HDR.

## What the artist keeps true in the blend

- Softboxes are area lights.
- Normalize stays on, so the power value is the whole lamp.
- Spread stays at 180°. The viewer lights a one-sided Lambert rectangle, which is that spread. A narrower spread will not match.
- The product camera is not part of this export. This file is the lighting rig only.

## What processing runs

Blender has to load the file before the script. The script path below is in this folder.

```
blender Template.blend --python export_studio_lights.py -- template-lights.json
```

Save `template-lights.json` on the template. Re-run the script whenever a lamp’s position, rotation, size, or power changes.

## What the file contains

The script converts Blender Z-up into three.js Y-up (`x, y, z` becomes `x, z, -y`). An area light shines along local −Z in Blender and in the viewer, so `zAxis` is the rectangle’s face normal and the light shines along `-zAxis`. Object scale is included in `width` and `height`.

`intensity` is nits, the unit `<model-viewer>` rect lights use:

```
intensity = power / (width * height * π)
```

when Normalize is on. Every lamp uses that same conversion. If a render is uniformly dark or bright, fix the conversion. Do not give each lamp its own scale.

`worldStrength` is the world background. `environmentIntensity` is `0` when that strength is `0`, and `1` otherwise. `exposure` is the linear multiplier in front of the view transform. Cycles film exposure is already that multiplier. The color-management view exposure is stops, so it contributes `2` to that power. Montana Angle 1f uses film exposure 0.6 and view exposure 0, so `exposure` is 0.6.

Meshes in the lighting file are bounce cards, not the product. A flat Principled surface is written to `surfaces` with its color, roughness, metalness, and triangle positions in three.js space. Montana Angle 1f has one: a white, fully rough floor about 9.2 m square on the ground. That floor fills the shadow under the counter. The viewer keeps it for bounced rays and does not draw it into the photo, so the background stays white. It is not part of the HDR. Re-run the script when that card moves or its material changes.

## What happens to the HDR

The HDR is the world only.

- Strength 0, as in Montana Angle 1f: do not ship a lighting HDR. The lights file is the lighting. `environmentIntensity` is 0, so a panorama is not added on top.
- Strength above 0: render the world to an equirectangular HDR and do not include the area lights. Hide those lamps for the render. Use Raw view, look None, exposure 0, gamma 1. Aim the panorama so image center is Blender +X and image up is Blender +Z, which is three.js +Y.

A lamp that is small and far relative to the product can stay in that world HDR. A lamp that is large and close, like the 2 m panel a few meters from this cabinet, goes in the lights file instead. Putting it in both counts it twice and still leaves it at infinity.

## What the viewer runs

```javascript
const rig = await fetch(lightsUrl).then((response) => response.json());
viewer.setPathTracerLightRig(rig);
```

`setPathTracerLightRig` adds the rectangles and the bounce cards, then sets `path-tracer-environment-intensity`, `path-tracer-exposure`, and `tone-mapping` from the file. The realtime view keeps `environment-intensity` and `exposure`. Pass `null` to remove the rig, restore the previous tone mapping, and clear those two path-tracer attributes. The path tracer rebuilds so the cards bounce light. They are studio geometry, so they are not parented to the product and they do not rotate when the product yaws.

When the blend view is Filmic and the look is High Contrast, `toneMapping` is `filmic-high-contrast`. That is Blender's Filmic view with the High Contrast look: the log shaper, the desaturation cube, and the High Contrast curve. The viewer applies it when presenting the trace. A different look is not written, because the viewer only has this one Filmic grade.

Montana Angle 1f is the reference file `montana-angle-1f-lights.json`: three area lights, the white floor, world strength 0, spread 180°, Filmic High Contrast, exposure 0.6. The floor is a bounce card. The viewer hides it from the camera and keeps it for bounced light, which is why the photo background stays white.
