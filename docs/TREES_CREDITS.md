# Tree models (CC-BY 4.0)

The shade trees of the Legon scene are real 3D scans from Sketchfab, kept in the private asset library (`sketchfab-trees` source) and reduced for the game by `tools/blender/prep_trees2.py`
(three levels of detail each, in `godot/trees/`). Credit is due to the authors:

- "Realistic HD Royal poinciana (36/40)" by PlantCatalog, cc-by: https://sketchfab.com/3d-models/none-6cf8f1157c0c4d0488cf5a04ef03f443
- "Realistic HD Royal poinciana (38/40)" by PlantCatalog, cc-by: https://sketchfab.com/3d-models/none-8f1f9ce5f76c4a118597487ea2f19b45
- "Realistic HD Royal poinciana (39/40)" by PlantCatalog, cc-by: https://sketchfab.com/3d-models/none-b6fe3f23c7964e9f94703bf5c1b3099c
- "Realistic HD Royal poinciana (7/40)" by PlantCatalog, cc-by (the one in red bloom): https://sketchfab.com/3d-models/none-95d184371e884357a91b11286393ed75
- "Chinese Banyan (Ficus Microcarpa)" by Valery.Li, cc-by: https://sketchfab.com/3d-models/none-2a0dbcdf8f5d48f5ad79987c7a8170ce

Changes made: scaled, stood on the ground, trunk and twigs reduced, leaf cards thinned for the middle level, and for the far level replaced by four pictures rendered from the model (three from the side, one from straight above, so a crown seen from the air is the real crown).
The Poly Haven jacaranda is no longer used (its far level read as dark balls); `tools/blender/prep_trees.py` stays in the repo for reference.
