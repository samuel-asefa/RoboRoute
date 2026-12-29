# three.min.js

three.js 0.188.0, bundled so RoboRoute runs from plain files with no build step and no network.

To rebuild it, list the exports you need in an `entry.js`, then:

```sh
npm install three@0.188.0 esbuild
npx esbuild entry.js --bundle --minify --format=esm --legal-comments=inline --outfile=three.min.js
```
