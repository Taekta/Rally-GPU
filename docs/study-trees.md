# Safari Trees in Savanna Rally

The two driving modes and free exploration use one tree system in `src/world/trees.js`. The new meshes replace the previous model loads in place. The old model files are retained for reference. No sandbox server is required to play.

| Tree | Study style | Near | Mid | Far | Horizon |
|---|---|---:|---:|---:|---:|
| Flat-top Acacia | B · Leaf clusters | 4,999 | 2,247 | 701 | 217 |
| African Baobab | B · Leaf clusters | 4,717 | 2,302 | 702 | 220 |
| Marula | B · Leaf clusters | 4,995 | 2,227 | 720 | 206 |
| Majesty Palm | C · Sculpted toon | 4,880 | 1,666 | 532 | 223 |

The table counts one tree with its wood. The closest models are the four 5K study meshes scaled to game heights. All levels are three-dimensional. Distant versions use fewer wood faces, whole sprays or fewer rows along each frond. `src/world/study-trees.js` reads the packed models and applies tree lighting, cloud shade, the cutout shadows and palm tip motion. Bark scans are credited in [tree-bark.md](tree-bark.md).

The placement rules still pick the same sites and keep the same collision records. A stable coordinate hash chooses Marula for about half of the smaller trees in Acacia families. The large landmark trees and the waterhole grove remain Acacias. The tall and short palm forms, and the wide and upright baobabs, use scaled instances.

### Updating the assets

For a normal game build run `npm run build`. To refresh the assets after changing the study, first serve the existing Safari Trees sandbox at port 5387. The packer reads the saved 5K meshes, loads the corresponding leaf masks from the study in Chrome and writes one GLB, one PNG and the ProcThreeTree license under `public/models/study-trees`. Run from Rally-GPU with Playwright available to Node.

```powershell
$env:NODE_PATH = 'C:\Users\macie\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules'
node tools/pack-study-trees.mjs 'E:\Codex-Data\Documents-Codex\2026-12-16\https-samg-coder-github-io-procthreetree\outputs\Safari-Trees'
npm run build
```

Open [the plain](http://localhost:5310/?place=plain), [the waterhole](http://localhost:5310/?place=waterhole) or [the coast](http://localhost:5310/?place=palm) to review. Drive in [Rally](http://localhost:5310/?drive=go) and [Safari](http://localhost:5310/?safari) to check distance changes.
