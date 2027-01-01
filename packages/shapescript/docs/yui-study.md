# Local Yui portrait studies

Run the examples from packages/shapescript with the workspace dependencies installed.

## Yui III

The GNM study uses fitted head data and a skin atlas from the offline fitting pipeline described in [the character plan](../PEOPLE-PLAN.md). Reference images, external model weights, fitted data and exported portraits stay local. With head.json and skin.png in the input directory, run

```sh
node scripts/experimental/yui-gnm.mjs /path/to/fitted-data /tmp/YuiIII.html
```

Open the HTML locally to check expressions, wind, profile and static GLB export. To compare a revision with a previous build, run

```sh
node scripts/experimental/yui-gnm-audit.mjs /tmp/previous.html /tmp/YuiIII.html > /tmp/audit.json
```

## Original procedural study

This earlier version works without the GNM inputs.
Run `node scripts/experimental/yui.mjs /tmp/Yui.html` from packages/shapescript and open the file locally. The procedural portrait has a swept bob, a knitted cardigan and six expression presets. Drag to orbit or select 横顔 to check the profile. 演技 plays a short facial performance. The body is static. The example is a hand-modelled study based on an original turnaround. It does not fit arbitrary images.

GLB 保存 exports the current pose as a static model with its feet at the origin. The face controls and animation stay in the page.
