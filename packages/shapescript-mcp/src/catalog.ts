// The index, tool descriptions and lookups all use these entries.
// Examples use real line breaks so a caller can copy them directly.
export interface Feature {
  category: string;
  name: string;
  description: string;
  keywords: string[];
  example: string;
}
type Entry = [
  name: string,
  description: string,
  keywords: string,
  example: string,
];
const fontKeywords =
  "書体 フォント 筆記体 明朝 ゴシック font fonts typeface typography noto serif sans gothic vibes";
const groups: Record<string, Entry[]> = {
  Environment: [
    [
      "impostor",
      "Mulmo3D 8.57.0+. Wrap an opaque static model in impostor. Use pixels for the projected bounding diameter below which an atlas replaces geometry. Resolution is per tile (16–256), views is the grid side (2–9), product at most 1024. Use inside scatter to share the atlas. No textured or animated source. In 8.85.0+ use the local CLI impostor embed part.shape -o packed.shape to include a precomputed atlas in a small shared part.",
      "遠景 森 林 植生 樹木 軽量化 森林 インポスター LOD billboard impostor trees scatter",
      "impostor {\n pixels 64\n resolution 96\n views 9\n tree {\n  type oak\n  height 5\n  seed 37\n }\n}",
    ],
    [
      "sky",
      "Daylight and sunset",
      "空 太陽 夕焼け 日没 sunset sun",
      "sky { sun -.45 .35 -1 }",
    ],
    ["stars", "Star field in sky", "星 星空 夜空 night", "sky { stars 1 }"],
    [
      "milkyWay",
      "Galactic band in sky",
      "天の川 galaxy milky",
      "sky { milkyWay 1 }",
    ],
    [
      "aurora",
      "Northern lights in sky: aurora 1, or a block shaping its curtains",
      "オーロラ northern lights curtain",
      "sky {\n  stars 2\n  aurora {\n    intensity .8\n    curtains 3\n    altitude .3\n    turbulence .6\n    rays .85\n    speed .4\n  }\n  duration 12\n  seed 43\n}",
    ],
    [
      "rainbow",
      "Single or double rainbow",
      "虹 二重虹 にじ レインボー rainbows 副虹",
      "sky { sun 0 .24 1 }\ncamera {\n  position 0 1 6\n  target 0 2.25 0\n  fov .34\n}\nrainbow {\n  intensity .75\n  secondary .55\n}",
    ],
    [
      "water",
      "Reflective sea, pond and waves. Reusable as a part: export define Surf water { ... }, then water Surf { }",
      "海面 水面 波紋 波浪 海洋 海 波 湖 池 川 水 ocean sea wave waves pond lake 海水 水平線 foam rain",
      "sky { sun -.4 .07 -1 }\ncamera {\n  position 0 1 5\n  target 0 0 0\n}\nwater {\n  size 40 40\n  amplitude .04\n  speed .6\n  seed 37\n  duration 12\n}",
    ],
    [
      "simulation",
      'Mulmo3D 8.56.0+. In a root surface use simulation waves (styles realistic, ink, lava, neon, ice) or simulation tracks (snow, sand, mud, grass, rice). Stamp lines take seconds, local X, Z, radius, strength. For motion put interact "name" on the instance, with contactRadius and pressure. Tracks recovery is seconds, 0 persists. Set powder 0–1 for snow, sand or mud. Sized grass with a putt accepts simulation tracks and interact "putt". Survey terrain accepts simulation tracks with stamps or named targets. Publish export define Name surface as shader. Compare the effects locally with mulmo3d breakdown scene.shape --time 1 -o comparison.html.',
      "水しぶき 泡 水底 集光 足跡 軌跡 パット 地形 粉雪 powder putt 積雪 泥 砂 芝 稲 接触 相互作用 波紋 分解 waves ripple caustics foam spray interact stamp tracks recovery breakdown",
      "camera {\n position 1 3 4\n target 0 0 0\n}\nexport define Basin surface {\n simulation waves\n style neon\n foam .5\n spray .6\n duration 4\n}\nsurface Basin {\n stamp .1 0 0 .25 1\n stamp 1 .5 .4 .2 .8\n}",
    ],
    [
      "breakers",
      "Mulmo3D 8.100.0+. Directional swell on a surface. Specify wavelength (at least .01 and eight grid cells), heading in half turns from +Z toward +X and strength 0 to 1.",
      "波頭 うねり 波長 directional swell",
      "sky {}\nsurface {\n size 26 24\n amplitude .53\n breakers 4.6 .17 .63\n foam .72\n duration 6\n}",
    ],
    [
      "underwater",
      "Mulmo3D 8.100.0+. Look up through a surface with positive refraction and wetness. Outside the refraction window underwater 1 uses water tint. Use underwater 2 (8.103+) for a planar reflection of submerged objects at the cost of another scene pass.",
      "水中 屈折 underwater refraction",
      "sky {}\ncamera {\n position 0 -2 1\n target 0 1 0\n}\nsurface {\n refraction .9\n wetness 1\n underwater 1\n}\nsphere { position 0 2 0 }",
    ],
    [
      "surface",
      "Mulmo3D 8.52.0+. Reflective or refractive plane with optional waves, absorption and expanding raindrop rings. Publish as a shader and import with surface Alias { }. For wet paving (8.55.0+) use wetness .58, puddleScale 1.12, reflectionBlur .31 and seed 42 on separate lines.",
      "鏡 鏡面 濡れた路面 水たまり 雨粒 屈折 減衰 mirror puddle reflection absorption drops ripples",
      "sky { sun -.4 .25 -1 }\ncamera {\n position 0 2 5\n target 0 0 0\n}\nexport define Pool surface {\n size 6 5\n reflection .025\n refraction .9\n absorption .6 .12 .04\n drops 1\n duration 8\n}\nsurface Pool {}\nsphere { position 0 -.6 0 }",
    ],
    [
      "volume",
      "Mulmo3D 8.51.0+. Bounded clouds, fog, steam or smoke with depth occlusion. In 8.88.0+ use advection 1 on built-in smoke or steam with positive lift plus vertical wind for a wind-bent plume. Set swirl .35 and noiseScale .5 for rolling detail. In 8.58.0+ set localLights 1 in fog, steam or smoke for scattering from up to two point lights (strength 0–8, default 0). For clouds use sky and a volume with type cumulus, cumulonimbus, cirrus, lenticular, mammatus, stratocumulus, supercell or sea. The clouds keyword is for playback only. Use root-level loops to repeat volumes. Keep boxes tight since more than twelve overlapping volumes use approximate depth ordering. Choose quality low, medium, high or cinematic. Optional glsl takes one checked float densityAt(vec3 p, vec4 params, float time). p is relative to the volume center in scene units with wind * time subtracted. Set all four params together. From 8.53.0 also accept float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed). uvw = p / size + .5. Try fbm(uvw * 4.0 + seed). Use six arguments and a cloud type for cached solar self-shadowing. Wind and direct time dependence can require cache updates. For static clouds set wind 0 0 0 and keep time out of the result. Publish as a shader and import with volume Alias { ... }.",
      "雲 入道雲 筋雲 ウロコ雲 うろこ雲 cloud cumulus cirrus cirrocumulus 巻雲 積雲 積乱雲 雲海 層積雲 レンズ雲 乳房雲 スーパーセル cumulonimbus lenticular mammatus stratocumulus supercell clouds 体積レンダリング 朝霧 霧 煙 湯気 volumetric densityAt 自己遮蔽 noise3D worley3D fbm curlNoise ridgeNoise turbulence fog steam smoke mist",
      "sky { sun -.45 .35 -1 }\nvolume {\n type cumulus\n position 0 6 -14\n size 28 14 24\n seed 42\n}\nexport define MorningMist volume {\n type fog\n density .15\n falloff .8\n wind .2 0 0\n}\nvolume MorningMist {\n position 0 1 0\n size 20 4 20\n}\nsphere { position 0 .5 0 }",
    ],
    [
      "tree",
      "Trees and forests. Mulmo3D 8.57.0+ supports age 0–1 (maturity), pruning 0–1, season spring, summer, autumn or winter. Oak and birch shed leaves in winter. Keep animated trees outside impostor. In 8.58.0+ leafPixels 3 thins distant foliage (0–64, default 0). With positive leafPixels, leafFade 1 narrows leaves before removal in 8.84.0+. Use on prominent trees due to extra memory and draw calls.",
      "樹木 木 森 松 樹齢 leafFade leafPixels 間引き 剪定 紅葉 季節 age pruning season autumn trees forest oak pine kiawe キアヴェ",
      "tree { type oak }",
    ],
    [
      "snowfield",
      "Drifted snow ground with a trodden path and footprints",
      "雪原 雪 積雪 雪景色 雪道 足跡 雪面 snow snowy footprints winter 冬",
      "snowfield {\n  position 0 0 0\n  size 40 30\n  seed 7\n  depth .4\n  path 1.2\n  tracks 1\n  wind .6 .2\n  detail 1\n}",
    ],
    [
      "cottage",
      "Snow-roofed timber cottage with lit windows",
      "山小屋 コテージ 小屋 ロッジ 雪の家 丸太小屋 cabin chalet hut lodge house 家",
      "cottage {\n  position 0 0 0\n  width 5\n  depth 4\n  height 3\n  pitch 40\n  floors 1\n  seed 3\n  snow .35\n  lit 1\n  yaw 0\n  detail 1\n}",
    ],
    [
      "snowpine",
      "Snow-laden firs, one or a stand",
      "雪の木 樹氷 もみの木 モミ 針葉樹 雪化粧 fir firs spruce conifer evergreen",
      "snowpine {\n  position 0 0 -6\n  size 16 8\n  count 9\n  height 5\n  seed 2\n  snow .8\n  detail 1\n}",
    ],
    [
      "ridge",
      "Distant snow-capped mountain ridge",
      "山並み 稜線 雪山 山脈 アルプス 尾根 遠景 mountain mountains alpine alps",
      "ridge {\n  position 0 0 -70\n  size 200 40\n  height 24\n  seed 4\n  snow .8\n  detail 1\n}",
    ],
    [
      "terrain",
      "LiDAR terrain ZIP with independent height and surface maps. In 8.109+ use turfShader Name with a local or imported GLSL shader. Optional turfClass fairway (or rough, firstcut, green, tee) restricts application. Surveys over four tiles retain base shading only.",
      "turfShader turfClass 標高 高さマップ 地表マスク バンカー bunkerDepth bunker lidar dem heightmap surfacemap 地形データ",
      'terrain {\n  heightMap "height.f32"\n  surfaceMap "surface.u8"\n  surface 2 rough\n  mowing checker\n  stripe 5\n}',
    ],
    [
      "grass",
      "Grass and golf turf on generated terrain or a mesh. In 8.109+ typed turf accepts turfShader Name to replace paint and tufts with a GLSL shader while preserving ball physics. For blades use strands surface.",
      "turfShader 芝生 草むら 芝 ゴルフ場 グリーン フェアウェイ turf lawn fairway green bunker putt 芝草 パット 地形 実測 フェアウェー lidar terrain boundary mowing rough",
      "grass { type fairway }",
    ],
    [
      "scatter",
      "Copies on a surface. In 8.89+ publish placement defaults independently with export define Grove scatter { count 40 }, part.kind scatter. Use pattern Grove on its own line inside scatter and supply the surface and model. Caller settings override defaults. From 8.48.0, replace count with density N for candidates per unit area across all faces. The count is rounded down before masks and minSpacing. Zero density gives no copies.",
      "散布 分布 density 標高 傾斜 密度 Field. In 8.32+, accept takes a probability or boolean and scaleBy takes a positive factor. Both read site, elevation, slopeDegrees, siteNormal and siteId in the scatter block.",
      "scatter {\ncount 12\nsurface { sphere }\nsphere { size .1 }\n}",
    ],
  ],
  "Motion and effects": [
    [
      "animate",
      "Move a group",
      "動き アニメーション キーフレーム animation",
      "animate {\nkey 0 position 0 0 0\nkey 2 position 1 0 0\nsphere\n}",
    ],
    [
      "key",
      "Timed transform. In animate (8.73+) put visible 0 or visible 1 immediately after the time to hide or show the group. Each value holds until the next visibility key.",
      "キー 表示 非表示 visibility",
      "animate {\nkey 0 visible 0 position 0 0 0\nkey 1 visible 1\nkey 2 position 1 0 0\nsphere\n}",
    ],
    [
      "motion",
      "In 8.110+ export define Hello motion { face { key 1 expression smile weight .7 } } then rig anime { perform Hello }. Publish as motion. Combine life, face and dance once each, using literal numbers. Formula over time. In 8.89+ publish transform keys or timed sin/cos/abs formulas as part.kind motion with export define Rise motion { ... }. Use motion Rise inside animate, with the model outside the rule. From 8.92 use motion Rise delay 2 to hold the first pose for two seconds before starting. A motion can also switch lit windows with visible keys.",
      "時間式 演技 perform",
      "animate {\nduration 3\nmotion position sin(time) 0 0\nsphere\n}",
    ],
    [
      "behavior",
      "8.89+ publish a Boids preset independently with part.kind behavior. Include perception, spacing, separation, alignment, cohesion or steer lines targeting coordinates. Assign it using behavior NAME inside swarm. Caller coefficients override defaults.",
      "行動 群れ 規則 部品 公開 swarm flock steer behavior",
      "export define Flock behavior { cohesion .9\n alignment 1.3 }\ndefine Dart { cube { size .05 } }\nswarm Flight { model Dart\n behavior Flock }",
    ],
    [
      "swarm",
      'Mulmo3D 8.31.0+ moves copies of a static model (+X forward, +Y up) with built-in Boids. 8.59.0+ accepts up to eight steer lines inside swarm. Use steer guide X Y Z radius strength [vx vy vz], steer flee or steer avoid. Optional velocity in m/s. To steer relative to an earlier swarm, use its quoted name instead of XYZ, without velocity. Avoid is predictive steering and can still collide. In 8.85.0+ add up to eight collider X Y Z RADIUS BOUNCE lines for solid stationary spheres (bounce 0–1). In 8.86.0+ append VX VY VZ for a moving sphere with constant velocity at most maxSpeed. Up to four top-level swarms, 500 members total and 20 seconds each. The spawn box sets initial positions only. Optional tail "tail" swings a named shape. Defaults: perception 1.2, spacing .35, separation 4, alignment 1.2, cohesion .8.',
      "群れ 魚群 小魚 群泳 鳥 flock school fish boids neighbors steering",
      "define Dart {\ncube { size .2 .045 .05 }\n}\nswarm Flight {\nmodel Dart\ncount 80\nseed 42\nspawn box(4 4 4)\nduration 8\nbehavior Boids\n}",
    ],
    [
      "phase",
      'Mulmo3D 8.102.0+. Group components in a compound effect with a local clock. Literal offset and duration in seconds. Phases can overlap within the instance but cannot nest. In 8.104+ an instance can use onImpact "a" "b" [occurrence] with duration instead of explicit start and position to follow a recorded contact.',
      "花火 段階 時間差 fireworks sequence",
      "define Flash effect {\n phase .5 1 {\n particles glow { count 90 }\n }\n}\neffect Flash {}",
    ],
    [
      "effect",
      '8.93+ group particle emitters into one reusable part. Use glow, stars or confetti. Each instance accepts position X Y Z and delay SECONDS on separate lines. From 8.94 add simple static primitives, a volume with position and size, or a point light with position and finite falloff range. Delay shifts particle bursts only. From 8.95 set duration in seconds for the entire effect. Optional start takes scene seconds or impactTime("orb" "wall") after physics. Share with part.kind shader, then search_parts with kind shader and query effect.',
      "複合エフェクト 粒子 火花 パーティクル compound emitters vfx sparks 衝突 impactTime",
      "export define Blast effect {\n particles glow {\n count 40\n life 1\n speed 2\n }\n particles glow {\n count 8\n life 2\n speed .5\n }\n}\neffect Blast { position 0 1 0 }",
    ],
    [
      "particles",
      "Bursts and emitters. Reusable as a part: export define Spray particles glow { ... }, then particles Spray { position 0 1 0 }",
      "粒子 火花 花火 パーティクル sparks fireworks 発光",
      "particles glow { count 80 }",
    ],
    [
      "morphSurface",
      "Mulmo3D 8.102.0+. On glow particles, pair surface samples from two named opening poses by spatial rank. Supply the target and a weight expression. Incompatible with morph. In 8.104+ glow bursts may add morphShadow -1 1 .45 .52 for four interpolated projections. In 8.105+ append a sample count from 2 to 8. Omit bakedShadow and rate.",
      "粒子 変形 メッシュ correspondence morph surface",
      'sphere { name "a"\n opacity 0 }\ntorus { name "b"\n opacity 0 }\nparticles glow {\n surface "a"\n morphSurface "b" (.5-.5*cos(time*pi/3))\n life 6\n count 4000\n}',
    ],
    [
      "morph",
      "8.97+ particles glow or trail. Blend initial offset plus motion position toward local XYZ before velocity and fields. Weight clamps to 0..1. Use i, time, age and scalar math.",
      "モーフィング 粒子 変形 morph targets",
      "particles glow {\n life 4\n area 2 2 2\n morph (.5-.5*cos(time*pi*.5)) sin(i) cos(i) 0\n}",
    ],
    [
      "bakedShadow",
      "8.98+ glow bursts only. Direction toward light and strength 0..64. Tint attenuation from initial sample positions travels with particles. No rate, trails or dynamic relighting.",
      "自己遮蔽 粒子 陰影 light attenuation",
      "particles glow {\n count 9000\n emitter sphere\n radius 1\n bakedShadow -1 1 .4 1.2\n}",
    ],
    [
      "curlFlow",
      "8.97+ seeded analytic curl for glow and trail. Amplitude 0..100, positive frequency up to 1000, speed -100..100.",
      "渦 粒子 煙 乱流 curl field",
      "particles glow {\n area 2 .1 .1\n curlFlow .9 5 2\n}",
    ],
    [
      "forceField3D",
      "8.96+ pull or repel along XYZ and spin around Y. Same arguments as forceField. Choose one per particle block.",
      "粒子 引力 渦 立体 attraction",
      "particles glow {\n area 2 2 2\n forceField3D 0 1 0 4 2 2\n}",
    ],
    [
      "forceField",
      "8.93+ in a particles block. World centre X Y Z, radius, pull per second (negative repels), spin in rad/s. Warps XZ around Y with spherical falloff. An effect instance translates the centre too.",
      "粒子 渦 引力 斥力 whirl vortex attraction repulsion",
      "particles glow {\n count 2200\n area 4 .1 .1\n forceField .5 0 0 2 .4 7\n}",
    ],
    [
      "particles glow",
      "Luminous particles",
      "発光粒子",
      "particles glow { count 80 }",
    ],
    [
      "particles trail",
      "Follow a moving object",
      "trail 軌跡 残像",
      'animate {\nname "comet"\nkey 0 position -1 0 0\nkey 2 position 1 0 0\nsphere { size .1 }\n}\nparticles trail { follow "comet" }',
    ],
    [
      "tear",
      "Mulmo3D 8.101.0+. Root cloth only. Start and finish in scene seconds within duration, then fraction of width in (0,1]. Seed varies the split from the free right edge. In 8.104+ add burn .39 to char and remove triangles along a tear. Width per side in (0,.5] relative to cloth height.",
      "布 裂け目 破れ tearing seam",
      "cloth {\n size 3 2\n tear 1 3.6 .81\n duration 6\n seed 42\n}",
    ],
    [
      "cloth",
      "Waving flag at the root; inside a rig's or skeleton's attach, a scarf or ribbon that trails its bone",
      "旗 布 flag fabric 布地 スカーフ マフラー リボン マント たなびく 吹き流し scarf ribbon cape pennant trailing",
      'cloth { amplitude .2 }\nrig humanoid {\nclip walk around 1.6\nattach "neck" {\ncloth {\nposition 0 .02 .08\nsize .13 .75\nlag .45\ndroop .7\ncolor .86 .16 .2\n}\n}\n}',
    ],
    ["smoke", "Rising plume", "煙 噴煙 煙突", "smoke { duration 5 }"],
    [
      "physics",
      "Rigid bodies and gravity",
      "物理演算 物理 衝突 ドミノ 反発 重力 dominoes collision 衝突判定",
      "physics {\nduration 3\nball { position 0 2 0 }\nbox { size 4 .1 4 }\n}",
    ],
    [
      "ball",
      "Rolling physics body",
      "ボール",
      "physics {\nduration 3\nball { position 0 2 0 }\nbox { size 4 .1 4 }\n}",
    ],
    [
      "box",
      "Physics obstacle or domino",
      "障害物",
      "physics {\nduration 3\nball { position 0 2 0 }\nbox { size 4 .1 4 }\n}",
    ],
    [
      "impactPosition",
      "8.96+ contact XYZ in physics coordinates. Optional third argument selects the occurrence starting at 1.",
      "衝突位置 接触点",
      'physics {\n duration 2\n ball {\n name "orb"\n position 0 2 0\n }\n box { name "floor" }\n}\nparticles glow {\n position impactPosition("orb" "floor")\n burst impactTime("orb" "floor")\n}',
    ],
    [
      "impactTime",
      "First collision time",
      "衝突時刻",
      'physics {\nduration 3\nball {\nname "orb"\nposition 0 2 0\n}\nbox {\nname "floor"\nsize 4 .1 4\n}\n}\ndefine hit impactTime("orb" "floor")',
    ],
    [
      "sound",
      "Collision notes in physics. For reusable scores see sound parts, for recorded voices see dialogue.",
      "効果音 音 打音",
      'physics {\nduration 3\nball { position 0 2 0 }\nbox {\nsize 4 .1 4\nsound marimba "C5" .6\n}\n}',
    ],
    [
      "sound parts",
      '8.106+. Publish a self-contained JingleScript JSON score using instrument blocks as a quoted string with part.kind "sound". Search kind "sound", pin the returned version with import "author/tap@1.0" as Tap and place sound Tap { time 0 } at a time in seconds. The View plays it when sound is enabled.',
      "効果音 音 部品 スコア 再利用 sound sfx JingleScript score audio",
      String.raw`export define Tap sound { score "{\"format\":\"jinglescript/1\",\"tempo\":60,\"length\":{\"seconds\":0.25},\"master\":{\"reverb\":\"none\"},\"instruments\":{\"tap\":{\"kind\":\"sfx\",\"blocks\":[{\"noise\":\"pink\",\"decay\":0.1}]}},\"tracks\":[{\"instrument\":\"tap\",\"notes\":[{\"at\":0}]}]}" }
sound Tap { time 0 }
cube {}`,
    ],
    [
      "jingle",
      "Instrument tracks",
      "音楽 楽器 music bgm メロディ",
      'jingle { marimba "C5 E5 G5" }\nsphere',
    ],
  ],
  Cinematography: [
    [
      "camera",
      "Lens and framing",
      "カメラ 画角 視点 target fov",
      "camera {\nposition 0 1 5\ntarget 0 0 0\n}\nsphere",
    ],
    [
      "light",
      "Scene lighting",
      "照明 ライト 光源",
      "light { color .6 }\nsphere",
    ],
    [
      "shadow",
      "Cast shadows from a light",
      "影 shadows 日陰",
      "light {\norientation 0 .2 .25\nshadow true\n}\nsphere\ncube {\nposition 0 -.55 0\nsize 4 .1 4\n}",
    ],
    [
      "waterFog",
      "Mulmo3D 8.102.0+. Set density 0 to 100 and world Y waterline on one line in postprocess. Uses fogColor below the plane.",
      "水中 霞 water fog depth",
      "postprocess { waterFog .14 0 }\ncamera { position 0 -1 3\n target 0 -1 0 }\nsphere { position 0 -1 0 }",
    ],
    [
      "painterly",
      "Mulmo3D 8.101.0+. Mix in stable screen-space brush strokes from 0 (off) to 1. Five extra samples per pixel when enabled.",
      "絵画 油絵 筆致 painting brush stroke",
      "postprocess { painterly .85 }\nsky {}\nsphere {}",
    ],
    [
      "postprocess",
      "Exposure, tone mapping and film grade (look, vignette, grain, motionBlur)",
      "露出 後処理 ポストプロセス ポストエフェクト tone exposure exposureKey autoExposure 自動露出 bounces GI 間接光 露出補正 contrast saturation コントラスト 彩度",
      "postprocess {\ntone aces\nexposure .9\nexposureKey 2 .55\nautoExposure .5\nbounce .8\nbounces 2\ncontrast 1.1\nsaturation .9\n}\nsphere",
    ],
    [
      "look",
      "Named film look: cinematic, noir, vintage, dream, vivid or neutral. Fields in the block override it",
      "ルック 映画風 映画調 シネマ風 シネマティック フィルムルック ノワール 白黒 モノクロ ヴィンテージ ビンテージ レトロ 夢 幻想的 鮮やか カラーグレーディング cinematic noir vintage dream vivid grade grading",
      "postprocess {\nlook cinematic\ngrain .2\n}\nsphere",
    ],
    [
      "vignette",
      "Darker corners, 0 to 1",
      "ビネット ヴィネット 周辺減光 周辺光量 四隅を暗く vignetting",
      "postprocess { vignette .4 }\nsphere",
    ],
    [
      "grain",
      "Film grain, 0 to 1 (wood grain: see wood)",
      "フィルムグレイン グレイン 粒状感 ざらつき フィルム粒子 filmgrain film",
      "postprocess { grain .25 }\nsphere",
    ],
    [
      "motionBlur",
      "Blur what moves in an animation: shutter 0 to 1 of a 1/24 s frame, .5 is a film look",
      "モーションブラー ブラー 被写体ぶれ 被写体ブレ 動きぼけ 動きボケ シャッター shutter",
      "animate {\nkey 0 position -1 0 0\nkey 1 position 1 0 0\nsphere { size .4 }\n}\npostprocess { motionBlur .5 }",
    ],
    [
      "bloom",
      "Highlight glow",
      "ブルーム",
      "postprocess { bloom .4 }\nsphere { glow 1 .8 .3 }",
    ],
    [
      "focus",
      'Depth of field: focus 5 (a distance), or focus "hero" to follow a named object',
      "ピント ボケ ぼけ 被写界深度 追従 フォーカス blur aperture follow subject",
      'camera { position 0 0 5 }\npostprocess {\nfocus "hero"\naperture 4\n}\nanimate {\nname "hero"\nkey 0 position 0 0 0\nkey 4 position 0 0 -8\nsphere\n}',
    ],
    [
      "rackFocus",
      'Shift focus over time: rackFocus 0 3 7 (to a distance), or rackFocus 0 3 "rival" (to a named object)',
      "ピント送り フォーカス送り rack pull focus",
      'camera { position 0 0 5 }\npostprocess {\nfocus "hero"\naperture 4\nrackFocus 0 3 "rival"\n}\nsphere { name "hero" }\ncube {\nname "rival"\nposition 1.5 0 -6\n}',
    ],
  ],
  Surfaces: [
    [
      "material",
      "Surface presets",
      "材質 素材 質感 materials ceramic marble ice iridescent 大理石",
      "sphere { material ceramic }",
    ],
    ["color", "RGB or hex colour", "色 colour", "sphere { color #3584da }"],
    ["opacity", "Transparency", "透明", "sphere { opacity .5 }"],
    [
      "roughness",
      "Surface gloss control",
      "テカリ 粗さ",
      "sphere { roughness .22 }",
    ],
    [
      "metallicity",
      "Metallic response",
      "金属 metal",
      "sphere { metallicity .8 }",
    ],
    ["glass", "Transparent preset", "ガラス", "sphere { material glass }"],
    [
      "refraction",
      "Refractive glass",
      "屈折 lens",
      "sphere {\nmaterial glass\nrefraction ior 1.5 thickness .9\n}",
    ],
    ["gold", "Gold preset", "金 ゴールド", "sphere { material gold }"],
    ["silver", "Silver preset", "銀", "sphere { material silver }"],
    ["pearl", "Pearlescent preset", "真珠", "sphere { material pearl }"],
    [
      "wood",
      "Wood grain",
      "木目 木材 grain",
      "cube {\nmaterial wood\ngrain y\n}",
    ],
    [
      "noise",
      "Procedural surface texture",
      "ノイズ bump",
      "sphere { noise bump .3 }",
    ],
    [
      "glsl",
      "Surface colour as one GLSL function; a vec4 adds a signed height in w (lit relief by default, never opacity. Add displacement to a named material to move vertices in 8.47.0+). vec4 shade requires Mulmo3D 8.28.0+: if it is rejected, update an older CLI or reload the current View. Two more arguments, always both, make it adjustable and moving: vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time), with params the four numbers of a material line params .28 .004 6 0 (a shader's defaults; after material Name on a shape, that shape's own) and time the scene's seconds (0 in a scene with no motion). A shade of five arguments (vec4 params, float time) and a params line require Mulmo3D 8.29.0+: if they are rejected, update an older CLI or reload the current View.",
      "シェーダー 凹凸 高さ 溝 設定値 パラメータ 動く模様 shader shade bump height relief params uniform animated",
      'sphere {\nglsl "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }"\n}',
    ],
    [
      "weathering",
      "8.55.0+. Apply weathering to a static wall below a named source. Set color, length, reach, strength, roughness and seed on separate lines. Up to eight source lines.",
      "雨だれ 錆 さび 経年変化 runoff rust stain weathering",
      'cube {\n name "iron"\n size .5 .1 .2\n position 0 .6 .15\n}\ncube {\n size 3 2 .2\n weathering {\n source "iron"\n length 1\n reach .2\n }\n}',
    ],
    [
      "glsl stock",
      "8.54.0+. Solid material. Use stock X Y Z seed on the shader or shape. Add stock.xyz to p to sample a common block of wood or stone. Keep cuts parallel and supply their original centers. The fourth value is an author-controlled seed. Use params independently.",
      "木目 年輪 断面 大理石 solid stock material grain wood marble",
      'define Pine shader {\n stock 0 0 0 7\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec4 stock) { float r=length(p.xy+stock.xy); return Surface(base*(.7+.2*sin(86.0*r+stock.w)),0.,vec3(0.),.5,0.,1.); }"\n}\ncube { material Pine }',
    ],
    [
      "imprints",
      "8.54.0+. Put response depth darkening roughness lifetime on a five-argument Surface shader. Use up to 32 stamp or wet entries on a shape, each with seconds, local X, Z, radius, strength. Attach displacement for geometric impressions. Keep event data on the caller.",
      "跡 足跡 雨 濡れ 地面 response mud stamp wet tracks footprint",
      'define Soil shader {\n response .03 .5 .12 4\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return Surface(base,0.,vec3(0.),.8,0.,1.); }"\n}\ncube {\n material Soil\n imprints { stamp 0 0 0 .24 1 }\n}',
    ],
    [
      "glsl surface",
      "Mulmo3D 8.34.0+. Return Surface(color, height, emission, roughness, metallicity, 1.0) from a five-argument shade. Emission adds to glow. Use literal 1.0 for coverage unless the shader declares coverageMode blend (8.35.0+), cutout (8.36.0+) or mask (8.47.0+ for overlay mixing). Use opacity for uniform transparency.",
      "鱗 反射 光沢 粗さ 金属度 発光 roughness metallicity emission scales",
      'define Alloy shader {\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return Surface(base,0.0,vec3(0.0),mix(.15,.95,step(0.0,p.x)),.8,1.0); }"\n}\nsphere { material Alloy }',
    ],
    [
      "glsl coverage",
      "Mulmo3D 8.35.0+. Inside a shader, coverageMode blend lets Surface vary coverage from 0 to 1. It multiplies opacity and any overlay coverage. Transparent layers do not write depth. No cutout shadows.",
      "透過 半透明 被覆率 不透明度 opacity blend alpha",
      'define Veil shader {\n coverageMode blend\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return Surface(base,0.0,vec3(0.0),.6,0.0,smoothstep(-.45,.45,p.x)); }"\n}\ncube { material Veil }',
    ],
    [
      "glsl cutout",
      "Mulmo3D 8.36.0+. Set coverageMode cutout on one named Surface shader. Fragments below 0.5 opacity times coverage are removed, including from shadows. Keep the rest opaque. Avoid overlays, maps, toon and refraction.",
      "切り抜き 穴 影 被覆率 coverage shadow mask alpha test",
      'define Screen shader {\n coverageMode cutout\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return Surface(base,0.0,vec3(0.0),.6,0.0,step(.25,length(fract(p.xy*8.0)-.5))); }"\n}\ncube {\n size 1 1 .01\n material Screen\n}',
    ],
    [
      "glsl shells",
      "Mulmo3D 8.37.0+. Add 0–32 shells on a static mesh. With positive shells use positive thickness and a Surface with float layer, from 0 at the base to 1 outside. Cutout coverage controls each layer.",
      "芝 苔 絨毯 毛足 層 pile moss thickness layer",
      'define Pile shader {\n shells 8\n thickness .02\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) { return Surface(base*(.5+.5*layer),0.0,vec3(0.0),.9,0.0,1.0-step(.8-.56*layer,length(fract(p*48.0)-.5))*step(.001,layer)); }"\n}\nsphere { material Pile }',
    ],
    [
      "thin film",
      "Mulmo3D 8.37.0+. For angle-dependent reflections set iridescence (0–1), filmThickness (1–2000 nm) and filmIOR (1–3) inside finish.",
      "鱗 薄膜 干渉 虹色 iridescence filmIOR filmThickness scales",
      "sphere {\n finish {\n iridescence 1\n filmThickness 390\n filmIOR 1.46\n }\n}",
    ],
    [
      "vertex",
      "Mulmo3D 8.49.0+. Apply a bounded GPU offset in an exported material or on a primitive, indexed mesh or parametric surface. On a scatter material only copies move. p is relative to the root in world axes, root and n are world position and normal. Return a world offset limited to maxOffset. Separate vertex params, fixed placement seed and absolute time in seconds. Provide enough vertices. Shadows and lighting normals follow the bend. Use root.xz for travelling ripples and seed for individual variation on instanced plants.",
      "頂点変形 変位 揺れ 風 deform bend offset GLSL",
      `export define Pulse material {
 color .16 .51 .72
 vertex {
  maxOffset .12
  duration 4
  params .1 4 7 0
  glsl "vec3 deform(vec3 p, vec3 root, vec3 n, vec4 params, float time, float seed) {
    float phase = 6.2831853 * (fract(time / params.y) + seed);
    return n * (params.x * sin(params.z * p.y + phase));
  }"
 }
}
sphere {
 detail 64
 material Pulse
}`,
    ],
    [
      "wind",
      "Mulmo3D 8.49.0+. Add wind on the receiving shape of any scatter material, including older imported forests. Keep static prototypes rooted at Y=0. Direction is normalized. Amplitude and wavelength are scene units, period seconds. Higher stiffness concentrates bending near tips. For custom motions see vertex.",
      "風 そよ風 竹林 杉林 揺れ gust sway forest scatter",
      `define Grove material {
 scatter {
  density .2
  cone {
   position 0 1 0
   size .5 2 .5
  }
 }
}
cube {
 size 10 .02 10
 material Grove
 wind {
  direction 1 0 .3
  amplitude .3
  period 12
  wavelength 15
  stiffness 2.5
 }
}`,
    ],
    [
      "pixel lod",
      "Mulmo3D 8.50.0+. Inside material scatter use lod with descending pixel thresholds per prototype unit at the root. Keep the same root across levels. Replace thin leaves with wider clumps, then a broad low-poly canopy. Seeded transitions, batching and distant highlight filtering are automatic. Add postprocess samples 4 for edges and temporal .6 for WebGL live playback (gradual camera motion supported from 8.72).",
      "遠景 ちらつき 稲 植生 間引き アンチエイリアス LOD foliage aliasing temporal MSAA",
      `export define Field material {
 scatter {
  density 12
  lod {
   near pixels 180 { sphere { size .22 } }
   medium pixels 60 { cone { size .25 } }
   far { cube { size .28 } }
  }
 }
}
cube {
 size 4 .01 4
 material Field
}
postprocess {
 samples 4
 temporal .6
}`,
    ],
    [
      "material scatter",
      "Mulmo3D 8.48.0+. A reusable material can place geometry on the upward faces of a static shape. Omit surface. Here params sets candidates per square unit, minimum spacing, scale variation and random seed. Override all four after material. Publish as kind material.",
      "森林 杉林 竹林 林 樹木 植生 密度 forest bamboo grove trees density seed minSpacing params",
      `export define Grove material {
 color .2 .3 .1
 params .1 1 .2 42
 scatter {
  density params.x
  seed params.w
  minSpacing params.y
  size 1 - params.z 1 + params.z
  turn 1
  cone {
   position 0 1 0
   size 1 2 1
   color .03 .16 .045
  }
 }
}
cube {
 size 10 .02 10
 material Grove
 params .2 1 .2 43
}`,
    ],
    [
      "scatter exclusion",
      "Mulmo3D 8.37.0+. Exclude sites matching a boolean expression and thin accepted sites by 3D distance without resampling.",
      "除外 間隔 道 exclude minSpacing",
      "scatter {\n count 120\n seed 42\n exclude abs(site.x) < .2\n minSpacing .1\n surface { sphere {} }\n sphere { size .05 }\n}",
    ],
    [
      "surfaceMask",
      "Mulmo3D 8.38.0+. On a shape with a named shader and positive shells, surfaceMask up limits the shader and extra layers to local unit normal Y above 0.5. Other faces keep the constant material.",
      "上面 芝 苔 毛足 層 法線 mask up shells",
      'define Moss shader {\n shells 8\n thickness .03\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) { return Surface(vec3(.14,.3,.02),0.0,vec3(0.0),.9,0.0,1.0-step(.8-.56*layer,length(fract(p.xz*48.0)-.5))); }"\n}\ncube {\n material Moss\n surfaceMask up\n}',
    ],
    [
      "grow",
      "Mulmo3D 8.41.0+. Bend near gridXZ or surface strands with one vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed). xyz offsets the centerline up to maxBend, w is half-width up to maxWidth. Roots stay fixed. Use segments 1 to 8. For middle distance, match the motion in shade.",
      "風 揺れ 芝 苔 毛先 bend blades strands gridXZ maxBend",
      '// One shader, two patches. The same clock drives the blades and their shadows.\nbackground .033 .054 .071\ncamera {\n position .92 .47 1.44\n target 0 .08 0\n fov .17\n}\nlight { color .58 .74 1 .69 }\nlight {\n orientation 0 .14 .16\n color 1 .8 .52 2.2\n shadow { size 2048 }\n}\nexport define Field shader {\n color .16 .29 .07\n params 54 .069 .32 4\n shells 16\n thickness .14\n strands gridXZ\n maxWidth .007\n maxBend .08\n segments 4\n lod 3 7\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {\n  float phase=6.2831853*time/params.w+4.0*p.z;\n  float wind=params.y*sin(phase)*layer*layer;\n  vec2 cell=fract((p.xz-vec2(wind,0.0))*params.x)-.5;\n  float r=params.z*(1.0-.91*layer);\n  float cover=1.0-step(r,length(cell))*step(.001,layer);\n  float k=sin(p.x*25.0+sin(12.0*p.z));\n  vec3 dye=base*(.24+layer*(1.25+.23*k))+vec3(.17,.12,.01)*layer*layer;\n  return Surface(dye,0.0,vec3(0.0),.8,0.0,cover);\n }"\n grow "vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed) {\n  float phase=6.2831853*time/params.w+4.0*root.z;\n  float wind=params.y*sin(phase)*layer*layer;\n  float width=params.z*(1.0-.91*layer)/params.x;\n  return vec4(wind,-.03*seed*layer,.0,width);\n }"\n}\nanimate {\n key 0 position 0 0 0\n key 4 position 0 0 0\n cube {\n  material Field\n  surfaceMask up\n  position -.38 -.056 0\n  size .7 .112 .86\n }\n cube {\n  material Field\n  surfaceMask up\n  color .48 .24 .038\n  params 64 .03 .4 2\n  position .38 -.056 0\n  size .7 .112 .86\n }\n}',
    ],
    [
      "strands surface",
      "WebGPU and WebGL. Grow fibres along interpolated normals on a static mesh. Use a layered Surface shader with positive shells, thickness, maxWidth and 0 < near < far in lod. Set params.x >= 1 for params.x squared roots per square scene unit. Optional grow bends fibres. Add surfaceMask up on the shape to keep only upward roots.",
      "曲面 毛皮 芝 苔 毛足 法線 fur velvet fibres curved strands shells maxWidth grow",
      '// A velvet seed pod. Move the camera past 3.5 and 7 units for shells and base.\nbackground .043 .057 .084\ncamera {\n position 1.5 1.15 2.4\n target 0 0 0\n fov .19\n}\nlight { color .68 .78 1 .72 }\nlight {\n orientation 0 .16 .22\n color 1 .86 .64 1.8\n shadow { size 1024 }\n}\nexport define Velvet shader {\n color .056 .32 .27\n params 49 .008 0 0\n shells 12\n thickness .058\n strands surface\n maxWidth .009\n maxBend .02\n segments 2\n lod 3.5 7\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {\n  vec3 cell = floor(p*params.x);\n  float speck = fract(sin(dot(cell,vec3(43.1,71.3,12.2)))*3147.0);\n  float cover = step(layer,.04+.96*speck);\n  float band = smoothstep(.42,.75,sin(p.y*21.0+2.2*n.x));\n  vec3 dye = mix(base,vec3(.61,.31,.069),band)*(.55+layer+.2*speck);\n  return Surface(dye,0.0,vec3(0.0),.95,0.0,cover);\n }"\n grow "vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed) {\n  return vec4(-n*.018*seed*layer,params.y*(1.0-layer*.93));\n }"\n}\nsphere {\n material Velvet\n size 1.38 .97 1.08\n}',
    ],
    [
      "strands gridXZ",
      "Mulmo3D 8.40.0+. WebGPU and WebGL. Crossed blades on a cube with surfaceMask up. Use grow for wind. A positive-shell Surface shader uses params.x roots per unit along X and Z. Set maxWidth and positive lod near far. Blades replace shells within near.",
      "芝 毛足 絨毯 苔 草 blades pile gridXZ strands maxWidth",
      'define Tufts shader {\n color .13 .36 .04\n params 60 .39 0 0\n shells 10\n thickness .05\n strands gridXZ\n maxWidth .006\n lod 2 8\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {\n  vec2 cell=fract(p.xz*params.x)-.5;\n  float mask=1.0-step(params.y*(1.0-.8*layer),length(cell))*step(.001,layer);\n  return Surface(base*(.5+.75*layer),0.0,vec3(0.0),.85,0.0,mask);\n }"\n}\ncube {\n material Tufts\n surfaceMask up\n size 1 .04 1\n}',
    ],
    [
      "shell lod",
      "Mulmo3D 8.39.0+. Inside a named shader with positive shells, lod 0 12 hides only the extra layers from 12 scene units away. The layers thin over the last 10% before far. Use 0 <= near < far. Only far applies for shells alone.",
      "遠景 距離 間引き 苔 毛足 shells distance culling",
      'define Velvet shader {\n shells 8\n thickness .03\n lod 0 12\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) { return Surface(base*(.6+.4*layer),0.0,vec3(0.0),.9,0.0,1.0-step(.8-.56*layer,length(fract(p.xz*48.0)-.5))); }"\n}\ncube {\n material Velvet\n surfaceMask up\n}',
    ],
    [
      "glsl named params",
      "Mulmo3D 8.64.0+. Declare four named defaults, one per line in params.xyzw order. Override selected names after material on a shape or shader variant. Importing a published variant retains its names.",
      "名前付きパラメータ 設定値 鱗 樹皮 named parameters partial overrides",
      'define Bands shader {\n params {\n  density 24\n  contrast .4\n  phase 0\n  bias .6\n }\n glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return base*(params.w+params.y*sin(p.y*params.x+params.z)); }"\n}\nsphere {\n material Bands\n params { density 60 }\n}',
    ],
    [
      "glsl variant",
      "Name a new set of defaults for an earlier five-argument shader or pinned import. Use only material Parent followed by params inside the shader. Publish with export define.",
      "派生シェーダー 既定値 鱗 樹皮 shader variant named defaults params",
      'define Bands shader {\n glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return base * (.6 + .4*sin(p.y*params.x)); }"\n}\ndefine FineBands shader {\n material Bands\n params 64 0 0 0\n}\nsphere { material FineBands }',
    ],
    [
      "glsl overlay",
      "In 8.47.0+, add up to four overlay Name lines after material Rock. The base can use a plain colour, texture, noise, grain or GLSL. Each layer uses a named GLSL material or shader and its own params. Layers run in order. A vec3 or vec4 function receives the preceding colour as base. For local pigment, relief, emission, roughness and metallicity, return Surface with coverageMode mask. Its coverage mixes the layer without making the backing transparent. Optional displacement .01 moves vertices by signed height. The sum of declared limits bounds displacement. Use dense geometry for silhouettes and shadows. overlay none clears the stack. To share one export, use part.kind material and pin each import. The root overlay { ... } block draws screen titles.",
      "重ね塗り 上塗り 重ねる フジツボ 藤壺 苔 コケ 錆 サビ 汚れ 積雪 付着 レイヤー 立体化 頂点変位 変位 ディスプレイスメント overlay overlays layer layered barnacle barnacles moss rust dirt lichen weathering mask displacement",
      'define Rock material {\n color .05 .08 .09\n roughness .2\n}\nexport define Barnacles material {\n coverageMode mask\n displacement .01\n glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {\n  float d = length(fract(p * 7.0) - .5);\n  float m = 1.0 - smoothstep(.3, .36, d);\n  float pit = smoothstep(.06, .12, d);\n  vec3 shell = vec3(.82, .8, .72) * (.35 + .65 * pit);\n  return Surface(shell,.009 * pit * (1.0 - 2.0 * d),vec3(0.0),.72,0.0,m);\n }"\n}\nsphere {\n detail 96\n material Rock\n overlay Barnacles\n}',
    ],
    [
      "finish",
      "Clearcoat and anisotropy",
      "コート clearcoat",
      "sphere { finish { clearcoat .8 } }",
    ],
    ["toon", "Cel shading", "セル画", "sphere { toon }"],
    [
      "texture",
      "Image mapping",
      "テクスチャ 画像 textures png",
      'sphere { texture "texture.png" }',
    ],
    [
      "decal",
      "Cropped image on a surface",
      "デカール ロゴ ステッカー logo decals crop",
      'sphere {\ndecal {\ntexture "texture.png"\nposition 0 0 1\nsize .5 .2\n}\n}',
    ],
  ],
  Geometry: [
    ["cube", "Box primitive", "立方体 直方体", "cube { size 1 2 1 }"],
    ["sphere", "Round primitive", "球 球体", "sphere { size 2 }"],
    [
      "icosphere",
      "Triangulated sphere",
      "正二十面体",
      "icosphere { detail 2 }",
    ],
    ["cylinder", "Cylinder", "円柱", "cylinder { size 1 2 }"],
    ["cone", "Cone", "円錐", "cone { size 1 2 }"],
    ["torus", "Ring", "輪 ドーナツ", "torus { size 2 .3 2 }"],
    ["circle", "Circular profile", "円", "circle"],
    ["square", "Square profile", "正方形", "square"],
    ["roundrect", "Rounded rectangle", "角丸長方形", "roundrect { radius .1 }"],
    ["polygon", "Polygon profile", "多角形", "polygon { sides 6 }"],
    ["group", "Local transform scope", "グループ", "group { sphere }"],
    [
      "CSG",
      "Boolean operations",
      "union difference intersection 合成 差分",
      "difference {\ncube\nsphere { size 1.2 }\n}",
    ],
    [
      "path",
      "Outline and curves",
      "経路 曲線 arc curve",
      "extrude { path {\npoint 0 0\npoint 1 0\npoint 0 1\npoint 0 0\n} }",
    ],
    [
      "extrude",
      "Extrude a profile",
      "押し出し along",
      "extrude polygon { sides 3 }",
    ],
    ["fill", "Flat face", "塗りつぶし", "fill { square }"],
    [
      "lathe",
      "Revolve a profile",
      "回転体",
      "lathe { path {\npoint 0 0\npoint 1 0\npoint .5 1\npoint 0 1\n} }",
    ],
    [
      "loft",
      "Join cross sections",
      "断面",
      "loft {\nsquare\ncircle { position 0 0 1 }\n}",
    ],
    ["bevel", "Rounded edges", "面取り 角丸", "bevel {\nradius .1\ncube\n}"],
    [
      "tube",
      "Pipe along points",
      "管 パイプ",
      "tube {\nradius .1\npoint 0 0 0\npoint 1 1 0\n}",
    ],
    [
      "hull",
      "Convex envelope",
      "凸包",
      "hull {\ncube\nsphere { position 2 0 0 }\n}",
    ],
    [
      "mesh",
      "Explicit polygon faces",
      "メッシュ",
      "mesh { polygon {\npoint 0 0 0\npoint 1 0 0\npoint 0 1 0\n} }",
    ],
    [
      "parametric",
      "Formula surface",
      "曲面 数式 パラメトリック",
      "parametric { point u v (.2 * sin(u * pi)) }",
    ],
    [
      "smoothUnion",
      "Blended solids",
      "smoothDifference smoothIntersection shell 融合",
      "smoothUnion {\nblend .1\nball 0 0 0 radius .5\nball .6 0 0 radius .5\n}",
    ],
    [
      "subdivision",
      "Smooth a loft",
      "細分化",
      "subdivision { loft {\nsquare\nsquare { position 0 0 1 }\n} }",
    ],
    [
      "mirror",
      "Reflect geometry",
      "鏡映 対称",
      "mirror { sphere { position 1 0 0 } }",
    ],
    ["bend", "Curve a solid", "曲げ", "bend {\nangle .25\ncube\n}"],
    ["twist", "Twist a solid", "ねじり", "twist {\nangle .25\ncube\n}"],
    ["taper", "Narrow one end", "先細り", "taper {\nfactor .5\ncube\n}"],
    [
      "text",
      "3D lettering and signs with font, weight, depth and bevel",
      `立体文字 文字 テキスト 看板 立体タイトル lettering letters sign signage 3dtext weight depth bevel ${fontKeywords}`,
      'text {\n font "Noto Sans JP"\n weight 700\n depth 0.12\n bevel 0.003\n "メリークリスマス"\n}',
    ],
    [
      "overlay",
      "Screen titles, subtitles, kinetic text, 2D shapes, charts and counters with timed fades and safe areas. To paint a shader over a material (overlay Name in a shape) see glsl overlay",
      `テロップ 字幕 タイトル エンドカード エンドロール キネティック グラフ カウンター title titles subtitle subtitles caption captions credits endcard fadeIn fadeOut kinetic typography stagger chart bars counter safe portrait ${fontKeywords}`,
      'overlay {\n text "Happy Holidays!"\n font "Great Vibes"\n size 72\n color #FFD700\n align center\n x 0.5\n y 0.85\n start 8\n fadeIn 1\n end 12\n fadeOut 1\n}',
    ],
    ["model", "Host-supplied GLB", "glb gltf", 'model "model.glb"'],
  ],
  Characters: [
    [
      "vrm",
      "Avatar model",
      "アバター キャラクター avatar",
      'vrm "Ani.vrm" { name "ani" }',
    ],
    [
      "gesture",
      "Avatar gestures",
      "身振り ジェスチャー",
      'vrm "Ani.vrm" { gesture wave right start 0 duration 2 }',
    ],
    [
      "face",
      "Avatar expressions",
      "表情",
      'vrm "Ani.vrm" { face { key 0 expression smile } }',
    ],
    [
      "life",
      "Idle motion on rig anime. Strengths 0..1, integer seed, up to 120 s. Explicit gaze overrides eyeMotion. Add cheeks and jaw (-1..1), pupil (.6..1.5), build (.8..1.2), skinGloss (0..1) on separate lines inside animeHead.",
      "呼吸 瞬き 視線 表情 重心 人物 acting performance portrait pupil",
      "rig anime {\n life {\n seed 42\n breathing .6\n blink .65\n eyeMotion .4\n weightShift .35\n secondaryMotion .4\n }\n}",
    ],
    [
      "gaze",
      "Look direction: gaze camera on a vrm, and on a rig anime in the same words",
      "視線 カメラ目線 目線 eyes eyeline",
      'vrm "Ani.vrm" { gaze camera duration 3 }',
    ],
    [
      "reach",
      "Hand target. On rig anime in 8.110+ use reach right { lock 0 2 position .31 1.1 .19 } for the wrist or plant left { lock 0 2 position 0 0 -.083 } for the sole, in rig coordinates.",
      "手を伸ばす",
      'vrm "Ani.vrm" { reach right target -.25 1.3 .32 duration 5 }',
    ],
    [
      "dialogue",
      'Speech and captions; a recorded line takes sound at "part" near N far F (heard from there by the camera) and volume keys',
      "台詞 セリフ 会話 音声 字幕 立体音響 空間音響 空間オーディオ 音の定位 音量 ボリューム 距離減衰 spatial stereo panning volume loudness",
      'vrm "Ani.vrm" { name "ani" }\ndialogue {\nspeech device\nline "ani" at 1 "Hello"\n}',
    ],
    [
      "dance",
      "Beat-synced moves",
      "踊り ダンス",
      "rig anime { dance { step beats 4 } }",
    ],
    [
      "rig",
      "Built-in character bodies",
      "リグ humanoid chibi robot quadruped bird",
      "rig humanoid { height 1.8 }",
    ],
    [
      "animeHead",
      "Anime head in rig anime",
      "アニメ顔",
      "rig anime { animeHead { } }",
    ],
    [
      "skeleton",
      "Custom joints",
      "骨格 bone",
      'skeleton { bone "root" { sphere } }',
    ],
    [
      "ik",
      "Inverse kinematics: planted feet and hands that hold; a limb that stands still is solved once",
      "逆運動学 インバースキネマティクス 接地 足の固定 足滑り planted foothold",
      'skeleton {\nbone "leg" {\nbone "shin" {\nposition 0 -1 0\nbone "foot" {\nposition 0 -1 0\nsphere { size .2 }\n}\n}\n}\nik "foot" {\npole 1 0 0\nlock 0 2 position 0 -1.8 0\n}\n}',
    ],
  ],
  Language: [
    [
      "define",
      "Variables and custom shapes",
      "定義",
      "define diameter 2\nsphere { size diameter }",
    ],
    [
      "option",
      "Custom block parameters",
      "引数",
      "define Bead {\noption diameter .2\nsphere { size diameter }\n}\nBead { diameter .4 }",
    ],
    [
      "for",
      "Iteration",
      "繰り返し ループ loops",
      "for i in 1 to 3 { sphere { position i 0 0 } }",
    ],
    ["if", "Conditional", "条件", "if true { sphere }"],
    [
      "switch",
      "Branch by value",
      "分岐",
      "switch 2 {\ncase 2\nsphere\nelse\ncube\n}",
    ],
    [
      "functions",
      "Math and built-ins",
      "関数 数学 sin cos",
      "sphere { size (1 + sin(.5)) }",
    ],
    [
      "units",
      "Half turns and radians",
      "単位 回転 角度 orientation radians",
      "cube { orientation 0 .25 0 }",
    ],
    [
      "seed",
      "Deterministic random values",
      "乱数 rnd random",
      "seed 42\nsphere { size (1 + rnd) }",
    ],
  ],
};

export const features: Feature[] = Object.entries(groups).flatMap(
  ([category, entries]) =>
    entries.map(([name, description, keywords, example]) => ({
      name,
      category,
      description,
      keywords: keywords.split(" ").filter(Boolean),
      example,
    })),
);
