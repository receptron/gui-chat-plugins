# gui-chat-plugins

[GUI Chat Protocol](https://github.com/receptron/gui-chat-protocol) plugins that run in any
compliant host (MulmoChat, MulmoGlass, …), one npm package per plugin under `@gui-chat-plugin/`.

| Package                                                | Tools                                                                                                                                                                                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@gui-chat-plugin/sequence`](packages/sequence)       | `presentSlide`, `defineStoryboard`, `presentPanel`: slideshows, step-by-step guides and stories told in pictures                                                                                                                               |
| [`@gui-chat-plugin/shapescript`](packages/shapescript) | `presentShapeScript`, `renderShapeScript`, `exportShapeScriptUsdz`, `exportShapeScriptStl`, `manageShapeScript`: Mulmo3D, 3D models written in Mulmo3DScript, exported as USDZ / GLB / STL (printable, through manifold), and a public gallery |
| [`@gui-chat-plugin/brep`](packages/brep)               | `presentBrep`: solid models for manufacturing, written as replicad scripts and built by the OpenCascade kernel in Node, checked on every build, shown in 3D and exported as STEP and STL                                                       |
| [`@gui-chat-plugin/common`](packages/common)           | No tools: pure helpers the plugins share (artifact path builders)                                                                                                                                                                              |

[`packages/share-site`](packages/share-site/README.md) is the site at share.mulmocast.com, with the
Avatar Library
([日本語ドキュメント](https://github.com/receptron/Avatar3DScript/blob/main/docs/avatar-library.md)).

Development: `yarn`, then `yarn typecheck`, `yarn lint`, `yarn test`, `yarn build`. Releases:
`yarn release <package>` (see [CLAUDE.md](CLAUDE.md)). MIT.
