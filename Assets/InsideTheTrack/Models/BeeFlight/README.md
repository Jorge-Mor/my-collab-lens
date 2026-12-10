# Low Poly Bee Flight Asset

This folder contains a rigged, looping flight animation made from the Sketchfab **Bee (Low Poly)** model by **EsiHere**.

## Files

- `BeeFlight.fbx` — animated model for Lens Studio and other FBX importers. Animation clip: `Fly`.
- `BeeFlight.glb` — single-file glTF export with the same mesh, rig, materials, and `Fly` animation.
- `BeeFlight.blend` — editable Blender source scene.
- `source/bee.fbx` and `source/atlas.png` — original downloaded model and texture atlas used to build the derivative.

The custom rig keeps the body and antennae on a root bone and animates the four separate wing mesh islands. The `Fly` clip is a one-second loop at 30 fps with four wing beats per second and subtle body bob/roll. This was assembled locally in Blender after afk.ai sign-in was unavailable; it does not contain afk.ai's rig or animation data.

## Lens Studio

Open the Lens Studio project and import `BeeFlight.fbx` from the Assets panel. The project uses Git LFS for Assets, so clone it with Git LFS enabled. The FBX is provided as an asset and is not placed into a scene automatically.

## Attribution and license

Original model: **“Bee (Low Poly)” by EsiHere**, Sketchfab, licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).

Source: https://sketchfab.com/3d-models/bee-low-poly-0416f30815d6422791746b379f802405

Changes made: rigged and animated the wings and body in Blender; exported as FBX and GLB. Credit the original creator when redistributing or publicly using the model.
