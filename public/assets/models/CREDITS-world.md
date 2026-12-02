# World model credits

Real models used for buildings, the bridge, rolling stock, trees, hedgerows and farm props (src/world/models.ts).
All are CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) or CC0. None is taken from a commercial game.
Changes common to every file: converted to glTF binary, spec/gloss converted to metal/rough where needed, textures
re-encoded as WebP (at most 2048 px), geometry quantised and meshopt-compressed; scale, orientation and ground level
are normalised in code.

## Buildings, bridge, rolling stock

| File | Used as | Title | Author | Source | Licence |
|---|---|---|---|---|---|
| tramain.glb | longhouse (Tramain House 1) | Tramain House 1 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/ba987b3d4a1e4b96822048f5cc32c4ec | CC BY 4.0 |
| fumay.glb | farmhouse | Fumay House 1 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/b75d4fbbee614c4898ee5214b9fd04aa | CC BY 4.0 |
| feluy.glb | farmhouse | Feluy Village House 1 [Belgium] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/9304c869ff07425399a054d548bdf4fb | CC BY 4.0 |
| romedenne.glb | farmhouse, cottage, stable | Romedenne House 1 [Belgium] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/f4d633ef44ce42f7b3703d4b464f85a5 | CC BY 4.0 |
| romeree.glb | longhouse, barn | Romerée House 1 [Belgium] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/8f1046c40c9d41b38e18094079a46f72 | CC BY 4.0 |
| laval.glb | town house | Laval House 1 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/7cc11da859b94699b2151d68b7700e09 | CC BY 4.0 |
| moncontour.glb | town house | Moncontour House 1 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/0589263b712f4d7d86161213bc38ac62 | CC BY 4.0 |
| bourges.glb | town house | Bourges House 1 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/37204672266b4ca896e7e5d2807c3efb | CC BY 4.0 |
| lemans.glb | town house | Le Mans House 2 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/e4243d45b981443f9042a2a48e2f7040 | CC BY 4.0 |
| guingamp.glb | café | Guingamp Shop 1 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/8bf9f75a6aeb4b77b195cbc55f21edb8 | CC BY 4.0 |
| chatelaudren.glb | café | Châtelaudren Filler Shop 1 [France] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/c53cf33d0e1d4e889cf30de1781e5cca | CC BY 4.0 |
| fagnolle.glb | church | Fagnolle Church [Belgium] | Lost Gecko (Lost_Gecko) | https://sketchfab.com/3d-models/ae5bcac872ac47f9b644e08aeb19f936 | CC BY 4.0 |
| ruin.glb | ruined house | French House WW2 | Thomas Visonà (TakeAndPlay) | https://sketchfab.com/3d-models/b79fc74625354c2c8b693ae3b5645cf0 | CC BY 4.0 |
| station.glb | goods shed / station | Gare Saint Rémy (Saint Rémy Train Station) | Batton (batton) | https://sketchfab.com/3d-models/7631ad326ac94572abfb6626c17f6878 | CC BY 4.0 |
| watertower.glb | water tower | Water Tower Water Tanker_14_MB | Mehdi Shahsavan (ahmagh2e) | https://sketchfab.com/3d-models/69811beb5b2d4c31901b3c99e1fcf219 | CC BY 4.0 |
| bridge.glb | stone bridge (river) | Stone Bridge_3arch | xplanepilot (xplanepilot) | https://sketchfab.com/3d-models/58691a67ba774f2bbccff7ce8f85d1d8 | CC BY 4.0 |
| wagon.glb | goods wagon | Freight train car | Вячеслав (fleshherbal) | https://sketchfab.com/3d-models/ca2084ce43a64a809be5ba0a0ec6cfa8 | CC BY 4.0 |

The goods wagon was also simplified to half its triangles.

## Trees, hedgerows and farm props

| File | Title | Author (username / display name) | Source | Licence | Changes |
|---|---|---|---|---|---|
| hedge_bush_a.glb | Bush models pack (gameready, LODs), "Bush_big_002" LOD0 | lolipop_1707 / LOLIPOP | https://sketchfab.com/3d-models/f2d9ffd3e6a94cf0b9464ccd66a4c2f8 | CC BY 4.0 | Single bush extracted from the pack, scaled x2.07 to 3.4 m, BLEND to MASK, textures 1024 WebP |
| hedge_bush_b.glb | Bush models pack (gameready, LODs), "Bush_big_004" LOD0 | lolipop_1707 / LOLIPOP | https://sketchfab.com/3d-models/f2d9ffd3e6a94cf0b9464ccd66a4c2f8 | CC BY 4.0 | Single bush extracted, scaled x1.85 to 3.1 m, BLEND to MASK, textures 1024 WebP |
| oak_a.glb | Oak trees pack (17var, LODs, seasons, gameready), "Big_oak_tree_002" LOD1 | lolipop_1707 / LOLIPOP | https://sketchfab.com/3d-models/a5e4e64f9f1d4089bdcc6170a9333393 | CC BY 4.0 | Single tree extracted (summer leaf material only), BLEND to MASK, textures 1024 WebP |
| oak_a_lod1.glb | same, "Big_oak_tree_002" LOD2 | lolipop_1707 / LOLIPOP | https://sketchfab.com/3d-models/a5e4e64f9f1d4089bdcc6170a9333393 | CC BY 4.0 | Pack LOD2, leaf cards thinned to 30% and enlarged x1.5, bark decimated, textures 512 WebP |
| oak_b.glb | same, "Big_oak_tree_003" LOD1 | lolipop_1707 / LOLIPOP | https://sketchfab.com/3d-models/a5e4e64f9f1d4089bdcc6170a9333393 | CC BY 4.0 | As oak_a |
| oak_b_lod1.glb | same, "Big_oak_tree_003" LOD2 | lolipop_1707 / LOLIPOP | https://sketchfab.com/3d-models/a5e4e64f9f1d4089bdcc6170a9333393 | CC BY 4.0 | As oak_a_lod1 |
| poplar.glb | POPLAR TREE - HIGHT TEXTURE LOW-POLY MODEL | evseevdaniil0011 / T_i_a_D | https://sketchfab.com/3d-models/ec7c1d301bbc43dca5fe5f0650148d13 | CC BY 4.0 | Scaled to 22 m, spec/gloss converted to metal/rough, BLEND to MASK, textures 1024 WebP |
| poplar_lod1.glb | same | evseevdaniil0011 / T_i_a_D | https://sketchfab.com/3d-models/ec7c1d301bbc43dca5fe5f0650148d13 | CC BY 4.0 | Leaf cards thinned to 40% and enlarged x1.4, branches decimated (sloppy) to 12%, textures 512 WebP |
| haystack.glb | Hay pile | sondre_groterud / sondre_groterud | https://sketchfab.com/3d-models/61912c1e6c044f6eabca19b6d4546ac1 | CC BY 4.0 | Scaled to 3.6 m high, decimated 4k to 2.3k tris, texture 512 WebP |
| well.glb | Old Well with Hanging Bucket | glowbox3d / Glowbox 3D | https://sketchfab.com/3d-models/7fa29793eff14a7587ee0af15446a675 | CC BY 4.0 | Scaled to 3 m high, decimated 7.3k to 5k tris, textures 512 WebP |
| cart.glb | Wooden cart | DZs / DZs | https://sketchfab.com/3d-models/40d064c5b6a44eb395f56c5594e45ef9 | CC BY 4.0 | Scaled to 4.5 m long (1.38 m wheels), textures 512 WebP |
