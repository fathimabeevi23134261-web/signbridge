# signer.glb

The earlier signer, drawn by `src/animation/three/HumanRig.ts`. No page uses it now.

- Head, hands, skin, eyes, teeth, brows, lashes and jeans: `mpfb.glb` from the
  TalkingHead project, made with MPFB / MakeHuman, CC0 1.0.
- Hair: `bob01` from the MakeHuman system assets, CC0 1.0.
- Top and SignBridge chest mark: made for this project.

CC0 needs no attribution; the sources are listed so the licence can be checked.
The file has no standard glTF skin. Its scene extras hold the joint order and the
matrices that place each finger bone on the joint frames of `kinematics.ts`.

# hero.glb

The signer on every page, drawn by `src/animation/three/HeroRig.ts`. Its hands are put on the
matching place of its own body by `src/animation/three/retarget.ts`.

- "Free Stylized Cartoon Girl Rigged Character" by Canino3d (https://sketchfab.com/Canino3d),
  https://sketchfab.com/3d-models/free-stylized-cartoon-girl-rigged-character-dcaa822909ae4e04ad7eb85bc371a8c4
- Licence: CC BY 4.0, http://creativecommons.org/licenses/by/4.0/. The credit is
  required and is shown on the About page; keep it as long as the model is used.
- Changes: parts below the waist other than the skirt and the tongue removed, mouth corners
  raised into a slight smile, textures reduced, geometry compressed. Then, by
  `scripts/build-hero.mjs`: new skin, brows, lips and eyes, finer nose, jaw and lashes, auburn
  hair, a full-length navy top, and 12 face shapes for expressions.

`hero.webp`, `hello.webp` and `signs/` are pictures of it, made by `scripts/render-sign-images.mjs`.
