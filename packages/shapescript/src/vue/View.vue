<template>
  <div class="present3d-container" data-testid="shapescript-view">
    <!-- Title on its own line, then the toolbar: side by side, a long title
         (CJK titles have no break opportunities) squeezed into a one-glyph
         column and pushed the buttons off the edge. The toolbar follows the
         chrome-row sizing in docs/ui-controls.md (32px controls, 8px gaps,
         8/12px row padding). -->
    <div class="header">
      <h1 class="title" :title="selectedResult.title || t.untitled">
        {{ selectedResult.title || t.untitled }}
      </h1>
      <div ref="toolbarRef" class="toolbar" data-testid="shapescript-toolbar">
        <!-- Icon tools: their words are the tooltip and the accessible name, so
             the four controls fit one row of a narrow pane. -->
        <button
          class="control-btn icon-btn"
          :title="t.resetCamera"
          data-testid="shapescript-reset-camera"
          @click="resetCamera"
        >
          <span class="material-icons" aria-hidden="true"
            >center_focus_strong</span
          >
          <span class="sr-only">{{ t.resetCamera }}</span>
        </button>
        <button
          class="control-btn icon-btn"
          :title="t.wireframe"
          :aria-pressed="showWireframe"
          data-testid="shapescript-wireframe"
          @click="toggleWireframe"
        >
          <span class="material-icons" aria-hidden="true">deployed_code</span>
          <span class="sr-only">{{ t.wireframe }}</span>
        </button>
        <button
          class="control-btn icon-btn"
          :title="t.grid"
          :aria-pressed="showGrid"
          data-testid="shapescript-grid"
          @click="toggleGrid"
        >
          <span class="material-icons" aria-hidden="true">grid_on</span>
          <span class="sr-only">{{ t.grid }}</span>
        </button>
        <!-- Opt-in, to compare against the default lights: an environment
             map made in the page, tone mapping and a shadow on the ground.
             Display only: the model, its report and the downloads are the
             same under either. -->
        <button
          class="control-btn icon-btn"
          :title="t.studioLighting"
          :aria-pressed="studioLighting"
          data-testid="shapescript-studio-lighting"
          @click="toggleStudioLighting"
        >
          <span class="material-icons" aria-hidden="true">light_mode</span>
          <span class="sr-only">{{ t.studioLighting }}</span>
        </button>
        <span class="toolbar-spacer" aria-hidden="true" />
        <!-- One Download menu instead of a button per format: three
             "Download X" buttons were most of the toolbar. Disabled while the
             source panel holds unapplied edits: the export is built from the
             APPLIED script, which is also what the viewport renders, so a
             dirty editor would otherwise download a model the user is no
             longer looking at. -->
        <!-- A disclosure, not an ARIA `menu`: `role="menu"` promises
             arrow-key focus movement this does not implement (codex on
             #3187). As a disclosure the items are plain buttons next in
             tab order, and Escape closes the panel and returns focus to
             the trigger. -->
        <div
          ref="downloadMenuRef"
          class="download-menu"
          @keydown.escape="closeDownloadMenu"
        >
          <button
            ref="downloadTriggerRef"
            class="control-btn"
            :disabled="!canExport"
            :aria-expanded="downloadMenuOpen"
            :aria-controls="downloadPanelId"
            data-testid="shapescript-download-menu"
            @click="downloadMenuOpen = !downloadMenuOpen"
          >
            <span class="material-icons">download</span>
            {{ t.download }}
            <span class="material-icons">{{
              downloadMenuOpen ? "expand_less" : "expand_more"
            }}</span>
          </button>
          <div
            v-if="downloadMenuOpen"
            :id="downloadPanelId"
            ref="downloadPanelRef"
            class="download-menu-panel"
            :style="{ left: `${downloadPanelShift}px` }"
            data-testid="shapescript-download-menu-panel"
          >
            <button
              v-for="format in downloadFormats"
              :key="format.testId"
              class="download-menu-item"
              :disabled="!canExport"
              :data-testid="`shapescript-download-${format.testId}`"
              @click="downloadModel(format)"
            >
              <span class="download-menu-format">{{ format.name }}</span>
              <span class="download-menu-hint">{{ t[format.label] }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="parseError" class="error" data-testid="shapescript-parse-error">
      <strong>{{ t.parseError }}</strong> {{ parseError }}
    </div>

    <div v-if="saveError" class="error" data-testid="shapescript-save-error">
      <strong>{{ t.saveError }}</strong> {{ saveError }}
    </div>

    <div
      v-if="exportError"
      class="error"
      data-testid="shapescript-export-error"
    >
      <strong>{{ t.exportError }}</strong> {{ exportError }}
    </div>

    <div
      v-if="sceneWarnings.length"
      class="notice"
      data-testid="shapescript-warnings"
    >
      <strong>{{ t.sceneWarnings }}</strong> {{ sceneWarnings.join(" · ") }}
    </div>

    <div
      v-if="modelWarnings.length"
      class="notice"
      data-testid="shapescript-model-warnings"
    >
      <strong>{{ t.modelWarnings }}</strong> {{ modelWarnings.join(" · ") }}
    </div>

    <pre
      v-if="printOutput.length"
      class="notice output"
      data-testid="shapescript-output"
    ><strong>{{ t.printOutput }}</strong> {{ printOutput.join("\n") }}</pre>

    <div
      v-if="modelSummary"
      class="summary"
      data-testid="shapescript-model-summary"
    >
      {{ modelSummary }}
    </div>

    <div ref="viewport" class="viewport" data-testid="shapescript-viewport">
      <!-- What a model with a `dialogue` says at the time it stands at, over
           the bottom of the model. None between lines. -->
      <div
        v-if="modelDialogue"
        class="captions"
        role="status"
        aria-live="polite"
        :aria-label="t.captions"
        data-testid="shapescript-captions"
      >
        <p v-for="(caption, index) in captions" :key="index" class="caption">
          <span class="caption-speaker">{{ caption.speaker }}</span>
          {{ caption.text }}
        </p>
      </div>
    </div>

    <!-- Only for a model that moves (`animate` blocks with keys after time
         0): play or pause, and the time in seconds, to drag. A model that
         stands still has no such row. -->
    <div
      v-if="playbackDuration > 0"
      class="playback"
      data-testid="shapescript-playback"
    >
      <button
        class="control-btn icon-btn"
        :title="playbackPlaying ? t.pause : t.play"
        data-testid="shapescript-play"
        @click="togglePlayback"
      >
        <span class="material-icons" aria-hidden="true">{{
          playbackPlaying ? "pause" : "play_arrow"
        }}</span>
        <span class="sr-only">{{ playbackPlaying ? t.pause : t.play }}</span>
      </button>
      <input
        class="playback-time"
        type="range"
        min="0"
        :max="playbackDuration"
        step="any"
        :value="playbackTime"
        :aria-label="t.playbackTime"
        :aria-valuetext="playbackText"
        data-testid="shapescript-playback-time"
        @input="scrubPlayback"
        @pointerdown="holdPlayback(true)"
        @pointerup="holdPlayback(false)"
        @pointercancel="holdPlayback(false)"
        @change="holdPlayback(false)"
        @blur="holdPlayback(false)"
      />
      <span class="playback-label" data-testid="shapescript-playback-label">{{
        playbackText
      }}</span>
      <!-- Only for a model with a `jingle`. Silent until this is pressed. -->
      <button
        v-if="hasMusic"
        class="control-btn icon-btn"
        :title="soundWanted ? t.soundOff : t.soundOn"
        :aria-busy="soundState === 'preparing'"
        :data-sound="soundState"
        data-testid="shapescript-sound"
        @click="toggleSound"
      >
        <span class="material-icons" aria-hidden="true">{{
          SOUND_ICONS[soundState]
        }}</span>
        <span class="sr-only">{{ soundWanted ? t.soundOff : t.soundOn }}</span>
      </button>
      <span
        v-if="speechProgress"
        class="speech-progress"
        role="status"
        data-testid="shapescript-speech-progress"
        >{{ speechProgress }}</span
      >
    </div>

    <div v-if="soundError" class="error" data-testid="shapescript-sound-error">
      <strong>{{ t.soundError }}</strong> {{ soundError }}
    </div>
    <div
      v-if="speechNote && soundWanted"
      class="notice"
      data-testid="shapescript-speech"
    >
      <strong>{{ t.speech }}</strong> {{ speechNote }}
    </div>

    <details class="script-source">
      <!-- The Copy button sits at the right end of the bar. A click inside a
           <summary> toggles the panel, so it is stopped here: copying the
           source must not open or close the editor. -->
      <summary>
        <span>{{ t.editSource }}</span>
        <button
          class="control-btn copy-btn"
          data-testid="shapescript-copy-script"
          @click.prevent.stop="copyScript"
        >
          <span class="material-icons">{{
            copied ? "check" : "content_copy"
          }}</span>
          {{ copied ? t.copied : t.copyScript }}
        </button>
      </summary>
      <!-- `aria-label`, because the only visible text near this control is the
           <summary> that toggles the panel — a screen reader otherwise
           announces an unlabelled text area. -->
      <textarea
        v-model="editableScript"
        class="script-editor"
        spellcheck="false"
        :aria-label="t.scriptEditorLabel"
        @input="handleScriptEdit"
      />
      <button class="apply-btn" :disabled="!hasChanges" @click="applyScript">
        {{ t.applyChanges }}
      </button>
    </details>
  </div>
</template>

<script setup lang="ts">
import {
  ref,
  computed,
  onMounted,
  onUnmounted,
  watch,
  nextTick,
  useId,
} from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useRuntime } from "gui-chat-protocol/vue";
import type { ToolResult } from "gui-chat-protocol";
import type { PresentShapeScriptData } from "../core/types";
import { readLoadShapeResult, readSaveShapeResult } from "../core/contract";
import { parseShapeScript } from "../shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ScriptCamera,
} from "../shapescript/toThreeJS";
import { shapeReportOf, type ShapeReport } from "../shapescript/report";
import { disposeObject3D } from "../shapescript/dispose";
import {
  createViewerLighting,
  VIEWER_FOV,
  type ViewerLighting,
} from "../display/lighting";
import { readViewpoint, type Viewpoint } from "../display/comparison";
import { createViewerCamera, type ViewerCamera } from "../display/camera";
import { createPostprocess } from "../display/postprocess";
import {
  createModelDisplay,
  setLodViewport,
  type ModelDisplay,
} from "../display/instancing";
import {
  createModelPlayback,
  motionReach,
  playbackLabel,
  prefersReducedMotion,
  type ModelPlayback,
} from "../display/playback";
import { createModelSound, hasModelSound, type SoundState } from "../sound";
import {
  captionsAt,
  type Caption,
  type ScriptDialogue,
} from "../shapescript/dialogue";
import { shapeScriptToVtt, VTT_EXTENSION, VTT_MIME_TYPE } from "../export/vtt";
import {
  shapeScriptToUsdz,
  USDZ_EXTENSION,
  USDZ_MIME_TYPE,
} from "../export/usdz";
import { canBakeColour } from "../export/bakePlan";
import { shapeScriptToGlb, GLB_EXTENSION, GLB_MIME_TYPE } from "../export/glb";
import { shapeScriptToStl, STL_EXTENSION, STL_MIME_TYPE } from "../export/stl";
import type { Messages } from "../lang/messages";
import { slugify } from "../core/paths";
import { useT } from "../lang";
import { resultKey, SourceSync } from "./sourceSync";

/** The camera the user left this result with (`viewState.cameraState`), or
 *  null. `viewState` is rehydrated from a session's JSONL, which nothing
 *  validates on the way in: a legacy or hand-edited entry can carry a missing
 *  axis or a string, and a camera at NaN renders an empty viewport with no
 *  error to explain it. A position with no usable target looks at the origin,
 *  as it always did. */
function savedCamera(viewState: unknown): Viewpoint | null {
  const state = (viewState as { cameraState?: unknown } | undefined)
    ?.cameraState;
  if (typeof state !== "object" || state === null) return null;
  return (
    readViewpoint(state) ??
    readViewpoint({
      position: (state as { position?: unknown }).position,
      target: { x: 0, y: 0, z: 0 },
    })
  );
}

/** The viewpoint a host named for this result (`viewState.initialCamera`), or
 *  null: where the View opens and where Reset Camera returns to, in place of
 *  the script's own `camera` and of the fitted view. The View never writes
 *  it. */
function hostCamera(viewState: unknown): Viewpoint | null {
  return readViewpoint(
    (viewState as { initialCamera?: unknown } | undefined)?.initialCamera,
  );
}

const props = defineProps<{
  selectedResult: ToolResult<PresentShapeScriptData>;
}>();

const emit = defineEmits<{
  updateResult: [result: ToolResult<PresentShapeScriptData>];
}>();

const t = useT();

const { dispatch } = useRuntime();

const editableScript = ref(props.selectedResult.data?.script ?? "");

// State
const viewport = ref<HTMLDivElement | null>(null);
const parseError = ref<string | null>(null);
/** Commands the script used that this viewer does not draw (`texture`,
 *  `font`, …), and what of its `camera` and its `light`s was not used. */
const sceneWarnings = ref<string[]>([]);
/** The script's `print` lines. */
const printOutput = ref<string[]>([]);
/** The report of the model as drawn here: computed from this build, so it
 *  follows an edit the tool never saw. Null while nothing is built. */
const modelReport = ref<ShapeReport | null>(null);
const modelWarnings = computed(() => modelReport.value?.warnings ?? []);
/** A length for the summary: three decimals at most, no trailing zeros. */
const summaryLength = (value: number): string =>
  Number(value.toFixed(3)).toString();
const modelSummary = computed(() => {
  const size = modelReport.value?.size;
  if (!modelReport.value || !size) return "";
  return t.value.modelSummary
    .replace("{size}", size.map(summaryLength).join(" × "))
    .replace("{meshes}", String(modelReport.value.meshes))
    .replace("{triangles}", modelReport.value.triangles.toLocaleString());
});
const saveError = ref<string | null>(null);
const exportError = ref<string | null>(null);
const exporting = ref(false);
/** True for a moment after a successful copy, so the button can confirm it. */
const copied = ref(false);
let copiedTimeout: number | null = null;
/** Set by `cleanup()`, so a clipboard write still pending at unmount does not
 *  set state or start a timer on a component that is gone. */
let disposed = false;
/** Which in-flight read or write may still change what this View shows, and
 *  the order writes reach the host in. Not reactive: no template reads it. */
const sourceSync = new SourceSync();
const currentKey = (): string => resultKey(props.selectedResult);
const showWireframe = ref(false);
const showGrid = ref(true);
/** The studio lights in place of the default ones. Not kept with the result:
 *  a view opens under the default lights. */
const studioLighting = ref(false);

// Check if script has been modified
const hasChanges = computed(() => {
  return editableScript.value !== props.selectedResult.data?.script;
});

/** One downloadable format: how it is built, and how the file is named. */
interface DownloadFormat {
  /** The format's name as shown in the menu; not translated. */
  name: string;
  /** What the format is for — the menu item's hint. */
  label: keyof Messages;
  testId: string;
  extension: string;
  mimeType: string;
  serialise: (
    script: string,
    options?: { time?: number; animation?: boolean },
  ) => Promise<Uint8Array<ArrayBuffer>>;
  /** The file plays the model's whole motion: offered only for a model that
   *  moves, and only this item asks for it. */
  animated?: true;
  baked?: true;
  /** The model's captions: offered only for a model that speaks. */
  captions?: true;
}

/** The formats the Download menu offers, in menu order: USDZ for AR Quick
 *  Look, GLB for the web and game engines, STL for slicers, and for a model
 *  that moves the two that can play, with its motion. */
const DOWNLOAD_FORMATS: readonly DownloadFormat[] = [
  {
    name: "USDZ",
    label: "downloadUsdz",
    testId: "usdz",
    extension: USDZ_EXTENSION,
    mimeType: USDZ_MIME_TYPE,
    serialise: shapeScriptToUsdz,
  },
  {
    name: "GLB",
    label: "downloadGlb",
    testId: "glb",
    extension: GLB_EXTENSION,
    mimeType: GLB_MIME_TYPE,
    serialise: shapeScriptToGlb,
  },
  {
    name: "USDZ + PNG",
    label: "downloadBaked",
    testId: "usdz-baked",
    extension: USDZ_EXTENSION,
    mimeType: USDZ_MIME_TYPE,
    baked: true,
    serialise: (script) => shapeScriptToUsdz(script, { bakeTextureSize: 512 }),
  },
  {
    name: "GLB + PNG",
    label: "downloadBaked",
    testId: "glb-baked",
    extension: GLB_EXTENSION,
    mimeType: GLB_MIME_TYPE,
    baked: true,
    serialise: (script) => shapeScriptToGlb(script, { bakeTextureSize: 512 }),
  },
  {
    name: "STL",
    label: "downloadStl",
    testId: "stl",
    extension: STL_EXTENSION,
    mimeType: STL_MIME_TYPE,
    serialise: shapeScriptToStl,
  },
  {
    name: "USDZ (animated)",
    label: "downloadAnimated",
    testId: "usdz-animated",
    extension: USDZ_EXTENSION,
    mimeType: USDZ_MIME_TYPE,
    serialise: shapeScriptToUsdz,
    animated: true,
  },
  {
    name: "GLB (animated)",
    label: "downloadAnimated",
    testId: "glb-animated",
    extension: GLB_EXTENSION,
    mimeType: GLB_MIME_TYPE,
    serialise: shapeScriptToGlb,
    animated: true,
  },
  {
    name: "Captions (WebVTT)",
    label: "downloadCaptions",
    testId: "vtt",
    extension: VTT_EXTENSION,
    mimeType: VTT_MIME_TYPE,
    serialise: shapeScriptToVtt,
    captions: true,
  },
];

// Inspect the model only while the download menu is open.
const offersBake = computed(
  () =>
    downloadMenuOpen.value &&
    modelReport.value &&
    playbackDuration.value === 0 &&
    sceneObjects.length === 1 &&
    sceneObjects.every(({ source }) => canBakeColour(source, 512)),
);
const downloadFormats = computed(() =>
  DOWNLOAD_FORMATS.filter(
    (format) =>
      (!format.baked || offersBake.value) &&
      (!format.animated || playbackDuration.value > 0) &&
      (!format.captions || modelDialogue.value !== null),
  ),
);

/** Download is offered only for a model there is something to export
 *  from: an applied, non-empty, valid script with no unapplied edits. An
 *  empty script is a valid way to clear the scene, but an empty USDZ helps
 *  nobody, so the button disables rather than clicking through to nothing
 *  (CodeRabbit on #3065). */
const canExport = computed(
  () =>
    !exporting.value &&
    !parseError.value &&
    !hasChanges.value &&
    Boolean(props.selectedResult.data?.script),
);

/** The Download menu: open state plus the wrapper that holds the trigger and
 *  the panel. A document `mousedown` listener closes it from outside, tested
 *  with `composedPath()` rather than `contains()`: a plugin mounted in
 *  MulmoTerminal's PluginFrame lives in a shadow root, where `event.target`
 *  is retargeted to the shadow host. The listener exists only while open. */
const downloadMenuOpen = ref(false);
const downloadMenuRef = ref<HTMLElement | null>(null);
const downloadTriggerRef = ref<HTMLButtonElement | null>(null);

/** Escape and a picked format: close, and put focus back on the trigger so
 *  a keyboard user is not left on an item that no longer exists. */
function closeDownloadMenu() {
  if (!downloadMenuOpen.value) return;
  downloadMenuOpen.value = false;
  downloadTriggerRef.value?.focus();
}

function closeDownloadMenuFromOutside(event: MouseEvent) {
  if (
    downloadMenuRef.value &&
    event.composedPath().includes(downloadMenuRef.value)
  )
    return;
  downloadMenuOpen.value = false;
}

watch(downloadMenuOpen, async (isOpen) => {
  if (isOpen)
    document.addEventListener("mousedown", closeDownloadMenuFromOutside);
  else document.removeEventListener("mousedown", closeDownloadMenuFromOutside);
  downloadPanelShift.value = 0;
  if (!isOpen) return;
  await nextTick();
  fitDownloadPanel();
});

/** Per instance: the stack layout mounts every result's view at once, and
 *  `aria-controls` must name THIS view's panel, not the first one's (codex on
 *  #3187). */
const downloadPanelId = `shapescript-download-panel-${useId()}`;
const toolbarRef = ref<HTMLElement | null>(null);
const downloadPanelRef = ref<HTMLElement | null>(null);
/** How far left of the trigger the panel is drawn, in px (0 or negative). */
const downloadPanelShift = ref(0);
/** The toolbar's side padding — the same 12px as `.toolbar` in the styles. */
const TOOLBAR_SIDE_PADDING_PX = 12;

/** The panel hangs off the trigger's left edge, and the trigger is the last
 *  control in a row that wraps, so in a narrow pane the panel can run past
 *  the canvas, which clips it (CodeRabbit on #3187). Its width is already
 *  capped to the toolbar's, so pulling it left by the overrun always fits. */
function fitDownloadPanel() {
  const panel = downloadPanelRef.value;
  const toolbar = toolbarRef.value;
  if (!panel || !toolbar) return;
  const overrun =
    panel.getBoundingClientRect().right -
    (toolbar.getBoundingClientRect().right - TOOLBAR_SIDE_PADDING_PX);
  downloadPanelShift.value = overrun > 0 ? -overrun : 0;
}

/** Measure again from the trigger's own edge: the shift that fitted the old
 *  width is wrong for the new one in both directions (codex on #3187). */
async function refitDownloadPanel() {
  if (!downloadMenuOpen.value) return;
  downloadPanelShift.value = 0;
  await nextTick();
  fitDownloadPanel();
}

// An edit or a parse error while the menu is open takes the export away;
// close rather than leave a panel of items that can no longer be clicked.
watch(canExport, (ok) => {
  if (!ok) downloadMenuOpen.value = false;
});

let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let renderer: THREE.WebGLRenderer;
let fx: ReturnType<typeof createPostprocess> | undefined;
let controls: OrbitControls;
/** Where the camera stands, by the rules the MCP view has too: the camera the
 *  user left, else the host's viewpoint, else the script's own `camera`, else
 *  fitted to the model. */
let viewerCamera: ViewerCamera | undefined;
/** The `camera` block of the script now drawn, or null: none, or no script
 *  that builds. */
let scriptCamera: ScriptCamera | null = null;
let animationId: number;
let gridHelper: THREE.GridHelper;
let lighting: ViewerLighting | undefined;
/** The model drawn (one, or none) with what the scene holds for it: the model
 *  itself, or a tree beside it where its repeated shapes are instances. The
 *  camera, the ground and the report read the model. */
let sceneObjects: ModelDisplay[] = [];
/** The playback of the model drawn, where it moves: none for a model that
 *  stands still. What the row under the viewport shows of it is below. */
let playback: ModelPlayback | null = null;
/** The result the playback is of: the same result built again (an edit, a
 *  wireframe) goes on from where it was, another starts from its own start. */
let playbackKey: string | null = null;
/** The room a model that moves takes over its motion: what the camera and
 *  the ground are fitted to in place of its box. Null for any other. */
let modelReach: THREE.Box3 | null = null;
/** Where a playback was, to go on from. */
interface PlaybackState {
  time: number;
  playing: boolean;
}
const playbackDuration = ref(0);
const playbackTime = ref(0);
const playbackPlaying = ref(false);
const playbackText = computed(() =>
  playbackLabel(playbackTime.value, playbackDuration.value),
);
/** The music of the model drawn, where its script has a `jingle`: silent until
 *  the user turns it on, and off again for another result. */
const modelSound = createModelSound({
  onChange: showSound,
  // The speech of `yomi` lines is made: built again, the mouths follow it.
  onVoiced: () => loadShapeScript(),
});
/** How far that speech is, while it is being made. */
const speechProgress = ref("");
const hasMusic = ref(false);
const soundState = ref<SoundState>("off");
const soundError = ref("");
/** What the sound says of the device's own voice, for a `speech device`
 *  dialogue: shown while the sound is on. */
const speechNote = ref("");
/** The lines of the model drawn, where its script has a `dialogue`; and the
 *  captions shown at the time it stands at. */
const modelDialogue = ref<ScriptDialogue | null>(null);
const captions = ref<Caption[]>([]);
const soundWanted = computed(
  () => soundState.value === "on" || soundState.value === "preparing",
);
const SOUND_ICONS: Record<SoundState, string> = {
  off: "volume_off",
  preparing: "hourglass_empty",
  on: "volume_up",
  failed: "volume_off",
};
let cameraChangeTimeout: number | null = null;
let resizeObserver: ResizeObserver | null = null;

// Lifecycle
onMounted(() => {
  initScene();
  loadShapeScript();
  openCamera(true);
  animate();
  void refreshFromDisk();
});

/** Re-read a file-backed source, so an edit made outside this view — by the
 *  agent, or in an editor — is what gets rendered rather than the copy frozen
 *  into the tool result when it was created. Only the drift case emits: an
 *  unchanged file must not rewrite conversation state on every open.
 *
 *  A failure is deliberately silent. The result already carries a renderable
 *  script, so the view works; raising a banner for a file the user did not
 *  just ask to save would report a problem they cannot act on. */
async function refreshFromDisk(): Promise<void> {
  const filePath = props.selectedResult.data?.filePath;
  if (!filePath) return;
  // The read is in flight while the user can still hit Apply. Without this
  // token a load that started BEFORE the save resolves after it, and the
  // pre-save script is emitted over the freshly-written one — the edit
  // silently reverts in the session (CodeRabbit on #3056).
  const ticket = sourceSync.begin(currentKey());
  try {
    const { script } = await dispatch(
      { kind: "loadShape", path: filePath },
      readLoadShapeResult,
    );
    // Superseded by an edit or an Apply while the read was in flight, or the
    // View now shows another result.
    if (!sourceSync.isCurrent(ticket, currentKey())) return;
    if (script === props.selectedResult.data?.script) return;
    editableScript.value = script;
    emit("updateResult", {
      ...props.selectedResult,
      // (Whatever else the result carries, its `time`, stays.)
      data: { ...props.selectedResult.data, script, filePath },
    });
  } catch {
    // Keep the script the result carries.
  }
}

onUnmounted(() => {
  cleanup();
});

// Watch for script changes
watch(
  () => props.selectedResult.data?.script,
  () => {
    loadShapeScript();
  },
);

// Watch for wireframe toggle - reload scene with new setting
watch(showWireframe, () => {
  loadShapeScript();
});

// Watch for grid toggle
watch(showGrid, (value) => {
  if (gridHelper) {
    gridHelper.visible = value;
  }
});

// The grid in the card's own text colour, faint: light lines on a dark theme
// and dark ones on a light theme. Read again when the page's theme changes,
// since the colour comes from the host's custom properties.
const GRID_OPACITY = 0.28;
let themeObserver: MutationObserver | null = null;

function tintGrid() {
  if (!gridHelper || !viewport.value) return;
  const material = gridHelper.material;
  if (!(material instanceof THREE.LineBasicMaterial)) return;
  material.vertexColors = false;
  material.color.setStyle(getComputedStyle(viewport.value).color);
  material.transparent = true;
  material.opacity = GRID_OPACITY;
  material.needsUpdate = true;
}

// Methods
function initScene() {
  if (!viewport.value) return;

  // Create scene
  scene = new THREE.Scene();
  scene.background = null;

  // Create camera
  const width = viewport.value.clientWidth;
  const height = viewport.value.clientHeight;
  // (Its shape and its planes are `viewerCamera`'s to set, below.)
  camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);

  // Create renderer
  // Transparent, so the viewport's own ground (in the host theme's colours)
  // shows behind a model whose script names no background.
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setSize(width, height);
  renderer.setPixelRatio(window.devicePixelRatio);
  viewport.value.appendChild(renderer.domElement);

  // Add controls
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;

  // Save camera state when the user moves the camera: not when it is fitted,
  // reset or stepped back for a frame that changed shape.
  viewerCamera = createViewerCamera(camera, controls, {
    onAdjust: handleCameraChange,
  });
  viewerCamera.resize(width, height);

  // Lights: a sky/ground fill so no face goes black, a key light from above
  // and the front, and a weaker fill from the other side. With one light and
  // a flat ambient, the faces of a model read as one colour. The same as the
  // MCP view's (../display/lighting), which also holds the studio ones.
  lighting = createViewerLighting(scene, renderer);

  // Add grid helper
  gridHelper = new THREE.GridHelper(20, 20);
  gridHelper.visible = showGrid.value;
  scene.add(gridHelper);
  tintGrid();
  themeObserver = new MutationObserver(tintGrid);
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-appearance", "data-theme", "class", "style"],
  });

  // Handle window resize
  window.addEventListener("resize", handleResize);

  // Watch for viewport size changes (e.g., when details panel opens/closes)
  resizeObserver = new ResizeObserver(() => {
    handleResize();
  });
  resizeObserver.observe(viewport.value);
}

function handleResize() {
  if (!viewport.value) return;

  const width = viewport.value.clientWidth;
  const height = viewport.value.clientHeight;

  // A viewport with no size (a pane not laid out yet) is not a shape to fit.
  if (width > 0 && height > 0) {
    // A fitted view is fitted to the new shape; the user's own steps back as
    // the frame narrows, so what was in sight stays in sight.
    viewerCamera?.resize(width, height);
    renderer.setSize(width, height);
  }
  // The viewport is as wide as the toolbar, so this fires for every pane
  // resize (window, sidebar toggle) while the Download panel is open.
  void refitDownloadPanel();
}

// `scene.remove` only drops the reference; the GPU buffers live until each
// geometry and material is disposed, and this runs again on every script edit
// and wireframe toggle, so the leak ends in a lost WebGL context.
function clearScene() {
  fx?.dispose();
  fx = undefined;
  // Before the model goes: the lights hold it, to fit the ground under it.
  lighting?.setSubject(null);
  playback?.dispose();
  playback = null;
  modelReach = null;
  showPlayback();
  modelSound.attach(null, undefined);
  hasMusic.value = false;
  modelDialogue.value = null;
  captions.value = [];
  for (const display of sceneObjects) {
    scene?.remove(display.object);
    // What the display made, then what the model holds (which it drew with).
    display.dispose();
    disposeObject3D(display.source);
  }
  sceneObjects = [];
}

/** What the row under the viewport says: the playback's time and whether it
 *  plays, or no row for a model with none. */
function showPlayback() {
  playbackDuration.value = playback?.duration ?? 0;
  playbackTime.value = playback?.time ?? 0;
  playbackPlaying.value = playback?.playing ?? false;
}

function togglePlayback() {
  if (playback?.playing) playback.pause();
  else playback?.play();
}

function showSound() {
  soundState.value = modelSound.state;
  soundError.value = modelSound.problem;
  speechNote.value = modelSound.speech;
  const progress = modelSound.progress;
  speechProgress.value = progress
    ? `${progress.done + 1}/${progress.total}`
    : "";
}

/** The captions at the time the model stands at: a function of the time
 *  alone, so a seek shows the right ones at once. */
function showCaptions() {
  const next = captionsAt(
    modelDialogue.value ?? undefined,
    playback?.time ?? 0,
  );
  const same =
    next.length === captions.value.length &&
    next.every(
      (caption, index) =>
        caption.text === captions.value[index]?.text &&
        caption.speaker === captions.value[index]?.speaker,
    );
  if (!same) captions.value = next;
}

function toggleSound() {
  // (In the press itself: a browser lets a page sound only from one.)
  if (soundWanted.value) modelSound.turnOff();
  else void modelSound.turnOn();
}

function scrubPlayback(event: Event) {
  playback?.seek(Number((event.target as HTMLInputElement).value));
}

/** While the time is dragged it does not pass, so the model stays under the
 *  pointer; let go, a model that was playing goes on from there. */
function holdPlayback(held: boolean) {
  playback?.hold(held);
}

/** The time the result asks to be shown at, or none: `data` comes back from
 *  a session's JSONL unchecked, so anything but a time is none. */
function openingTime(): number | undefined {
  const time = props.selectedResult.data?.time;
  return typeof time === "number" && Number.isFinite(time) && time >= 0
    ? time
    : undefined;
}

function renderScript(script: string, before: PlaybackState | null) {
  const group = astToThreeJS(parseShapeScript(script), {
    wireframe: showWireframe.value,
    yomiAudio: modelSound.voiced,
  });
  // The model stands at time 0 here, as the report and the camera's fit read
  // it: a model that does not move is never anywhere else, and has no reach
  // but its own box.
  modelReport.value = shapeReportOf(group);
  const motion = motionReach(group);
  modelReach = motion?.room ?? null;
  const display = createModelDisplay(group);
  scene.add(display.object);
  sceneObjects.push(display);
  const info = sceneInfoOf(group);
  if (info.postprocess)
    fx = createPostprocess(renderer, info.postprocess, info.volumes);
  // The script's own `light` blocks: lit under the default lights, and kept
  // unlit while the studio ones are on.
  lighting?.setScript(info.lights ?? null);
  // The ground and the shadow are fitted to everywhere a moving model goes,
  // as the camera is (`loadShapeScript`).
  lighting?.setSubject(group, display.object, modelReach, motion?.poses);
  // Somebody who asked for less motion sees the model at its start, and
  // plays it when they choose. A result that names a time (`data.time`, the
  // tool's `time`) opens standing there, paused, the first time it is built.
  const opening = openingTime();
  playback = createModelPlayback(
    display,
    before ??
      (opening === undefined
        ? { reducedMotion: prefersReducedMotion() }
        : { time: opening, playing: false }),
  );
  playback?.listen(showPlayback);
  // The shadow goes where the model does, from where it opens.
  playback?.listen(() => lighting?.update());
  lighting?.update();
  // And the script's camera and lights that move (`key`, `target`).
  playback?.listen(() => {
    lighting?.setTime(playback?.time ?? 0);
    viewerCamera?.setTime(playback?.time ?? 0);
  });
  lighting?.setTime(playback?.time ?? 0);
  showPlayback();
  hasMusic.value =
    playback !== null && hasModelSound(info.jingle, info.dialogue);
  modelSound.attach(playback, info.jingle, info.dialogue);
  // Its lines' captions, kept with the time it stands at.
  modelDialogue.value = playback ? (info.dialogue ?? null) : null;
  playback?.listen(showCaptions);
  showCaptions();
  showSound();
  scriptCamera = info.camera ?? null;
  sceneWarnings.value = info.warnings;
  printOutput.value = info.logs;
  // `background r g b` from the script, else none: the viewport's own ground.
  scene.background = info.background
    ? new THREE.Color(
        info.background[0],
        info.background[1],
        info.background[2],
      )
    : null;
}

function loadShapeScript() {
  // The same result built again goes on from where its playback was.
  const key = currentKey();
  const before: PlaybackState | null =
    playback && playbackKey === key
      ? { time: playback.time, playing: playback.playing }
      : null;
  // Sound turned on for one result is not heard from another unasked.
  if (playbackKey !== key) modelSound.turnOff();
  playbackKey = key;
  try {
    clearScene();
    scriptCamera = null;
    // No script, or one that does not build, has no lights of its own.
    lighting?.setScript(null);
    sceneWarnings.value = [];
    printOutput.value = [];
    modelReport.value = null;
    // An empty or invalid script must not keep the previous script's background.
    scene.background = null;
    const script = props.selectedResult.data?.script;
    // An empty script is valid and clears the scene — reached when a result
    // moves from an INVALID script to an empty one, where leaving the previous
    // error on screen described geometry that is no longer there.
    if (script) renderScript(script, before);
    parseError.value = null;
  } catch (error) {
    parseError.value = error instanceof Error ? error.message : "Unknown error";
    console.error("Mulmo3DScript parse error:", error);
  }
  // The model as it now is, or none, and the `camera` its script has, or
  // none: a view nobody turned goes to that camera, or is fitted to the model
  // again (an edit may have moved or resized it), and one the user turned
  // stays where they left it. A camera that moves is where it is at the
  // time the model opens at.
  viewerCamera?.setTime(playback?.time ?? 0);
  viewerCamera?.setScript(scriptCamera);
  viewerCamera?.setSubject(modelReach ?? sceneObjects[0]?.source ?? null);
}

function animate(now?: number) {
  animationId = requestAnimationFrame(animate);
  setLodViewport(camera, renderer.domElement.height);
  // (The first call is the View's own, with no time: no time has passed.)
  const previousTime = playback?.time;
  if (now !== undefined) playback?.frame(now);
  controls.update();
  if (fx) fx.render(scene, camera, playback?.time, undefined, previousTime);
  else renderer.render(scene, camera);
}

function cancelCameraSave() {
  if (cameraChangeTimeout !== null) clearTimeout(cameraChangeTimeout);
  cameraChangeTimeout = null;
}

/** Back to where the result opens for somebody who never turned it: the
 *  host's viewpoint, the script's `camera`, or the fitted view. The saved
 *  camera goes with it, so
 *  the view is fitted again when the model changes and when it is next
 *  opened, rather than held where the fit happened to be today. */
function resetCamera() {
  if (!viewerCamera) return;
  cancelCameraSave();
  viewerCamera.reset();
  const { cameraState, ...kept } = props.selectedResult.viewState ?? {};
  // Only where there was one: an unchanged result is not written again.
  if (cameraState === undefined) return;
  emit("updateResult", { ...props.selectedResult, viewState: kept });
}

/** Puts the camera where the result shown says. The camera the user left
 *  (`viewState.cameraState`) comes first; without one, the host's viewpoint
 *  (`viewState.initialCamera`), else the script's `camera`, else the fitted
 *  view. `fresh` is true for a
 *  result not shown here until now, which starts from there; the result
 *  already shown keeps a camera the user is turning and has not yet saved. */
function openCamera(fresh: boolean) {
  if (!viewerCamera) return;
  const { viewState } = props.selectedResult;
  if (fresh) cancelCameraSave();
  viewerCamera.setHome(hostCamera(viewState));
  const saved = savedCamera(viewState);
  if (saved) viewerCamera.look(saved);
  else if (fresh) viewerCamera.reset();
}

function handleCameraChange() {
  // Debounce camera state updates to avoid excessive emits
  cancelCameraSave();
  cameraChangeTimeout = window.setTimeout(() => {
    cameraChangeTimeout = null;
    updateCameraState();
  }, 500); // Wait 500ms after user stops moving camera
}

function updateCameraState() {
  if (!viewerCamera) return;
  const updatedResult: ToolResult<PresentShapeScriptData> = {
    ...props.selectedResult,
    viewState: {
      // Spread first: `viewState` is a free-form bag, so replacing it outright
      // would drop whatever else the host or a future feature persisted there.
      ...props.selectedResult.viewState,
      cameraState: viewerCamera.viewpoint(),
    },
  };

  emit("updateResult", updatedResult);
}

/** How long the object URL outlives the click. The download is started
 *  asynchronously by the browser, and revoking the URL before it has opened
 *  the blob cancels it in some engines (codex on #3065); a minute is far past
 *  any such window and the blob is a few hundred kilobytes. */
const OBJECT_URL_REVOKE_DELAY_MS = 60_000;

/** Hand the browser a file to save. */
function triggerBlobDownload(
  bytes: Uint8Array<ArrayBuffer>,
  filename: string,
  mimeType: string,
) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), OBJECT_URL_REVOKE_DELAY_MS);
}

/** Build the file in the browser from the script the viewport is rendering —
 *  the APPLIED one — with no round trip and no file layer, so it works on a
 *  host with neither. The buttons are disabled unless `canExport`, and this
 *  re-checks so a stale click cannot export a model that differs from the one
 *  on screen. The scene is rebuilt solid rather than reusing the on-screen
 *  objects, which may be wireframe.
 *
 *  A model that moves is downloaded as it stood when the format was picked:
 *  the playback's time is read here, before anything is awaited, and the
 *  file is made from a model of its own, built from the script and stood at
 *  that time. The one on screen is not touched, and goes on playing. An
 *  "(animated)" item's file stands the same way, and plays the whole motion
 *  as well. */
async function downloadModel(format: DownloadFormat) {
  // First, and never after an await: the time of the click.
  const time = playback?.time;
  // The same close as Escape: picking a format removes the focused item, so
  // focus goes back to the trigger rather than to the document body.
  closeDownloadMenu();
  const script = props.selectedResult.data?.script;
  if (!script || !canExport.value) return;
  exporting.value = true;
  exportError.value = null;
  try {
    // (A model that stands still has no playback, and is asked for as it
    // always was.)
    const bytes = await (time === undefined
      ? format.serialise(script)
      : format.serialise(
          script,
          format.animated ? { time, animation: true } : { time },
        ));
    triggerBlobDownload(
      bytes,
      `${slugify(props.selectedResult.title)}${format.extension}`,
      format.mimeType,
    );
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : String(error);
  } finally {
    exporting.value = false;
  }
}

/** How long the Copy button reads "Copied" before reverting. */
const COPIED_FEEDBACK_MS = 1500;

/** Copy the source as shown in the editor — unapplied edits included, since
 *  that is the text the user is looking at. Success feedback is local (the
 *  label and icon swap for a moment); a rejected write (blocked clipboard,
 *  unfocused document) simply shows no confirmation. */
async function copyScript() {
  try {
    await navigator.clipboard.writeText(editableScript.value);
  } catch {
    return;
  }
  if (disposed) return;
  copied.value = true;
  if (copiedTimeout !== null) clearTimeout(copiedTimeout);
  copiedTimeout = window.setTimeout(() => {
    copied.value = false;
    copiedTimeout = null;
  }, COPIED_FEEDBACK_MS);
}

function toggleWireframe() {
  showWireframe.value = !showWireframe.value;
}

function toggleGrid() {
  showGrid.value = !showGrid.value;
}

function toggleStudioLighting() {
  if (!lighting) return;
  const studio = !studioLighting.value;
  try {
    lighting.setMode(studio ? "studio" : "default");
    studioLighting.value = studio;
  } catch (error) {
    // The environment map could not be made (a lost context): the default
    // lights are still on, and the button says so.
    studioLighting.value = false;
    console.error("Mulmo3D studio lighting failed:", error);
  }
}

function cleanup() {
  disposed = true;
  document.removeEventListener("mousedown", closeDownloadMenuFromOutside);
  cancelCameraSave();
  viewerCamera?.dispose();
  viewerCamera = undefined;
  if (copiedTimeout !== null) {
    clearTimeout(copiedTimeout);
  }
  modelSound.dispose();
  // The model (which lets go of the lights' hold on it), then the lights:
  // their environment and shadow maps are the renderer's to free while it is
  // still there.
  clearScene();
  lighting?.dispose();
  lighting = undefined;
  // (`clearScene` above stopped the playback; no frame is drawn after this.)
  if (animationId) {
    cancelAnimationFrame(animationId);
  }
  if (renderer) {
    renderer.dispose();
  }
  if (controls) {
    controls.dispose();
  }
  if (resizeObserver) {
    resizeObserver.disconnect();
  }
  themeObserver?.disconnect();
  themeObserver = null;
  window.removeEventListener("resize", handleResize);
}

function handleScriptEdit() {
  // The edit itself is not applied — that is the Apply button's job. What this
  // does do is take ownership of the buffer: a `loadShape` started at mount can
  // still be in flight, and without invalidating it here the disk copy lands on
  // top of whatever the user has just typed (codex on #3056).
  sourceSync.supersede();
}

async function applyScript() {
  const script = editableScript.value;
  try {
    // Run the same semantic/geometry validation as the tool before saving.
    disposeObject3D(
      astToThreeJS(parseShapeScript(script), { drawTextures: false }),
    );
  } catch (error) {
    parseError.value =
      error instanceof Error ? error.message : "Invalid Mulmo3DScript";
    console.error("Script validation failed:", error);
    return;
  }
  parseError.value = null;

  // Persist BEFORE updating the result: the file is the source of truth for a
  // file-backed model, so a result that advanced past a failed write would
  // render a script the next `loadShape` cannot find. A host with no file
  // layer leaves `filePath` unset and the result stays the only copy.
  const filePath = props.selectedResult.data?.filePath;
  const ticket = sourceSync.begin(currentKey());
  if (filePath) {
    try {
      // Queued behind any save still in flight, so a later Apply's script is
      // the one the host writes last.
      await sourceSync.enqueue(() =>
        dispatch(
          { kind: "saveShape", path: filePath, script },
          readSaveShapeResult,
        ),
      );
    } catch (error) {
      // A newer Apply superseded this one; its outcome is the one to report.
      if (!sourceSync.isCurrent(ticket, currentKey())) return;
      saveError.value = error instanceof Error ? error.message : String(error);
      return;
    }
  }
  // Another apply (or a refresh) landed while this one was writing — that one
  // owns the result now — or the View now shows another result.
  if (!sourceSync.isCurrent(ticket, currentKey())) return;
  saveError.value = null;

  // Update the result (preserve existing viewState); the watch re-renders.
  const updatedResult: ToolResult<PresentShapeScriptData> = {
    ...props.selectedResult,
    data: {
      ...props.selectedResult.data,
      script,
      ...(filePath ? { filePath } : {}),
    },
  };
  emit("updateResult", updatedResult);
}

// Watch for external changes to selectedResult (when user clicks different result)
watch(
  () => props.selectedResult.data?.script,
  (newScript) => {
    // `undefined` means "no data yet" and keeps whatever is in the box; an
    // empty STRING is a valid script that cleared the scene, and leaving the
    // old source visible invited the user to re-apply what they just removed.
    if (newScript !== undefined) editableScript.value = newScript;
  },
);

// Another result shown in this View makes every read and write in flight
// stale (gui-chat-plugins#16).
watch(currentKey, () => sourceSync.supersede());

// Watch for selectedResult changes to restore camera state. Another result
// starts from its own camera; the same result written again (a saved camera,
// an applied edit) keeps the one it has.
watch(
  () => props.selectedResult,
  (now, before) => {
    // (A result with nothing to tell it by is another one when its script
    // is: a camera saved with it is still looked from.)
    const fresh =
      resultKey(now) !== resultKey(before) ||
      (resultKey(now) === "" && now.data?.script !== before.data?.script);
    nextTick(() => {
      openCamera(fresh);
    });
  },
);
</script>

<style scoped>
/* The host theme's colours when it has them (custom properties reach a shadow
   root), else the viewer's own dark ones — which is all a host without a theme
   ever saw. */
.present3d-container {
  --s3-bg: var(--bg-panel, #1a1a1a);
  --s3-deep: var(--bg-deep, #141414);
  --s3-raised: var(--bg-elevated, #2a2a2a);
  --s3-control: var(--bg-elevated, #3a3a3a);
  --s3-hover: var(--bg-hover, #4a4a4a);
  --s3-selected: var(--bg-selected, #3a3a3a);
  --s3-border: var(--border, #444);
  --s3-text: var(--text, #ffffff);
  --s3-muted: var(--text-muted, #aaaaaa);
  --s3-accent: var(--accent, #4caf50);
  --s3-accent-bg: var(--accent-bg, #4caf50);
  --s3-on-accent: var(--on-accent, #ffffff);
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--s3-bg);
  color: var(--s3-text);
  border: 1px solid var(--s3-border);
  border-radius: 10px;
  overflow: hidden;
}

.header {
  background: var(--s3-raised);
  border-bottom: 1px solid var(--s3-border);
  display: flex;
  flex-direction: column;
}

/* One line, ellipsised: the title must never dictate the toolbar's width. */
.title {
  margin: 0;
  padding: 8px 12px 0;
  min-width: 0;
  font-size: 1.1rem;
  font-weight: 600;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Chrome row per docs/ui-controls.md: 8px between groups, 12/8 outer padding,
   32px-tall controls. Wraps rather than overflows when the pane is narrow. */
.toolbar {
  container-type: inline-size;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
}

.control-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 10px;
  background: var(--s3-control);
  color: var(--s3-text);
  border: 1px solid var(--s3-border);
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
  white-space: nowrap;
  transition: background 0.2s;
}

.control-btn:hover {
  background: var(--s3-hover);
}

.control-btn:focus-visible {
  outline: 2px solid var(--s3-accent);
  outline-offset: 1px;
}

/* An icon tool: no box until it is hovered or switched on. */
.icon-btn {
  width: 32px;
  padding: 0;
  justify-content: center;
  background: transparent;
  border-color: transparent;
  color: var(--s3-muted);
}

.icon-btn:hover {
  color: var(--s3-text);
}

.icon-btn[aria-pressed="true"] {
  background: var(--s3-selected);
  border-color: var(--s3-accent);
  color: var(--s3-text);
}

.toolbar-spacer {
  flex: 1;
}

.control-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.control-btn:disabled:hover {
  background: var(--s3-control);
}

.control-btn .material-icons {
  font-size: 1.2rem;
}

.download-menu {
  position: relative;
}

.download-menu-panel {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 10;
  width: max-content;
  /* Never wider than the toolbar's inner width, so the shift computed in
     fitDownloadPanel() can always bring it fully into view. */
  max-width: min(18rem, calc(100cqw - 24px));
  padding: 4px;
  background: var(--s3-raised);
  border: 1px solid var(--s3-border);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
}

.download-menu-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 6px 10px;
  background: transparent;
  color: var(--s3-text);
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.85rem;
  text-align: left;
}

.download-menu-item:hover {
  background: var(--s3-hover);
}

.download-menu-item:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.download-menu-format {
  font-weight: 600;
  min-width: 3.5em;
}

.download-menu-hint {
  color: var(--s3-muted);
  font-size: 0.8rem;
}

/* The scene is drawn on a transparent canvas, so this is the ground behind a
   model whose script names no background. */
.viewport {
  flex: 1;
  min-height: 0;
  position: relative;
  background: radial-gradient(
    ellipse at 50% 35%,
    var(--s3-raised) 0%,
    var(--s3-deep) 75%
  );
}

/* Under the viewport, only for a model that moves. */
.playback {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px;
  background: var(--s3-raised);
  border-top: 1px solid var(--s3-border);
}

.playback-time {
  flex: 1;
  min-width: 0;
  accent-color: var(--s3-accent);
}

.playback-label {
  color: var(--s3-muted);
  font-family: monospace;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.error {
  padding: 1rem;
  background: #ff000020;
  color: #ff6666;
  font-family: monospace;
  border-bottom: 1px solid #ff000040;
}

.notice {
  padding: 0.5rem 1rem;
  background: #ffaa0020;
  color: #e0b060;
  font-family: monospace;
  font-size: 0.85rem;
  border-bottom: 1px solid #ffaa0040;
}

.summary {
  padding: 0.25rem 1rem;
  color: var(--s3-muted);
  font-family: monospace;
  font-size: 0.8rem;
  border-bottom: 1px solid var(--s3-border);
}

.output {
  margin: 0;
  background: color-mix(in srgb, var(--s3-text) 6%, transparent);
  color: var(--s3-muted);
  white-space: pre-wrap;
}

.script-source {
  padding: 0.5rem;
  background: var(--s3-bg);
  border-top: 1px solid var(--s3-border);
  font-family: monospace;
  font-size: 0.85rem;
}

.script-source summary {
  cursor: pointer;
  user-select: none;
  padding: 0.5rem;
  background: var(--s3-raised);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

/* A flex <summary> loses the disclosure marker in Chromium and Safari; draw
   one so the bar still reads as a toggle. */
.script-source summary::before {
  content: "▸";
  margin-right: 0.5rem;
}

.script-source[open] summary::before {
  content: "▾";
}

.script-source summary > span {
  flex: 1;
}

.copy-btn {
  height: 28px;
  padding: 0 10px;
  font-family: inherit;
}

.script-source[open] summary {
  margin-bottom: 0.5rem;
}

.script-source summary:hover {
  background: var(--s3-hover);
}

.script-editor {
  width: 100%;
  min-height: 150px;
  padding: 1rem;
  background: var(--s3-deep);
  border: 1px solid var(--s3-border);
  border-radius: 6px;
  color: var(--s3-text);
  font-family: "Courier New", monospace;
  font-size: 0.9rem;
  resize: vertical;
  margin-bottom: 0.5rem;
}

.script-editor:focus {
  outline: none;
  border-color: var(--s3-accent);
}

.apply-btn {
  padding: 0.5rem 1rem;
  background: var(--s3-accent-bg);
  color: var(--s3-on-accent);
  border: none;
  border-radius: 6px;
  font-weight: 600;
  cursor: pointer;
  font-size: 0.9rem;
  transition: background 0.2s;
}

.apply-btn:hover:not(:disabled) {
  filter: brightness(1.08);
}

.apply-btn:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

/* Captions over the bottom of the model, as a film's: never in the way of
   the pointer that turns it. */
.captions {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0.75rem;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 0 1rem;
  pointer-events: none;
}

.caption {
  margin: 0;
  max-width: 90%;
  padding: 0.2rem 0.6rem;
  border-radius: 4px;
  background: rgb(0 0 0 / 0.72);
  color: #fff;
  font-size: 1rem;
  line-height: 1.4;
  text-align: center;
}

.caption-speaker {
  margin-right: 0.35rem;
  font-size: 0.8em;
  opacity: 0.75;
}
</style>
