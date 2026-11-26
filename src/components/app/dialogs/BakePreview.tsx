import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three/webgpu";

import type { FieldGroupConstraint } from "@tweakpad/ui";
import {
  Alert,
  AspectRatio,
  Button,
  EmptyState,
  Field,
  FieldGroup,
  Input,
  InputGroup,
  Select,
  Skeleton,
  Stack,
} from "@tweakpad/ui/react";
import { ImageEditor } from "@tweakpad/ui/widgets/react";

import { SliderField } from "@/components/sidebar/fields";
import { createSkyboxManifest } from "@/effects/skybox-manifest";
import {
  disposeSkyboxImageTextures,
  loadSkyboxImageTextures,
} from "@/lib/skybox-image-textures";
import {
  DEFAULT_EXPORTER_ID,
  getSkyboxExporter,
  listSkyboxExporters,
} from "@/lib/skybox-exporters";
import type { TextureBakeWorkerResponse } from "@/processes/texture-baking.worker";
import {
  createSkyboxGpuBakeService,
  migrateManifestToV2,
  type BakedSkyboxImageData,
  type SkyboxGpuBakeService,
  type SkyboxManifest,
  type SkyboxManifestNode,
  type SkyboxStarfieldQuality,
} from "@/runtime/index";
import {
  createStarfieldGpuBakeService,
  type StarfieldGpuBakeService,
} from "@/runtime/starfield";
import { useWorkspaceStore } from "@/store/app";

const MIN_EXPORT_WIDTH = 256;
const MAX_EXPORT_WIDTH = 8192;
const MIN_EXPORT_HEIGHT = 128;
const MAX_EXPORT_HEIGHT = 4096;
// An equirectangular panorama spans 360° by 180°: width is twice the height.
const EQUIRECT_RATIO = 2;
// Image export flattens the starfield to a static texture, so the quality setting (a runtime memory
// budget) no longer applies — always bake at the highest quality for the sharpest result.
const IMAGE_EXPORT_STARFIELD_QUALITY: SkyboxStarfieldQuality = "high";

type ExportPreset = {
  height: number;
  label: string;
  value: string;
  width: number;
};

const EXPORT_PRESETS: ExportPreset[] = [
  { height: 960, label: "1080p · 1920×960", value: "1080p", width: 1920 },
  { height: 1024, label: "2K · 2048×1024", value: "2K", width: 2048 },
  { height: 2048, label: "4K · 4096×2048", value: "4K", width: 4096 },
  { height: 4096, label: "8K · 8192×4096", value: "8K", width: 8192 },
];
const DEFAULT_PRESET = EXPORT_PRESETS[1];
const CUSTOM_PRESET_VALUE = "custom";

type BakeStatus = "idle" | "loading" | "ready" | "error";

function clampWidth(value: number) {
  if (!Number.isFinite(value)) {
    return DEFAULT_PRESET.width;
  }

  return Math.min(
    MAX_EXPORT_WIDTH,
    Math.max(MIN_EXPORT_WIDTH, Math.round(value)),
  );
}

function clampHeight(value: number) {
  if (!Number.isFinite(value)) {
    return DEFAULT_PRESET.height;
  }

  return Math.min(
    MAX_EXPORT_HEIGHT,
    Math.max(MIN_EXPORT_HEIGHT, Math.round(value)),
  );
}

function matchPresetValue(width: number, height: number) {
  const preset = EXPORT_PRESETS.find(
    (entry) => entry.width === width && entry.height === height,
  );

  return preset?.value ?? CUSTOM_PRESET_VALUE;
}

type Dimension = "height" | "width";

type DimensionField = {
  dimension: Dimension;
  label: string;
  max: number;
  min: number;
  prefix: string;
  step: number;
};

// Width steps by 2 so a locked height (width / 2) stays a whole pixel.
const DIMENSION_FIELDS: DimensionField[] = [
  {
    dimension: "width",
    label: "Width",
    max: MAX_EXPORT_WIDTH,
    min: MIN_EXPORT_WIDTH,
    prefix: "W",
    step: 2,
  },
  {
    dimension: "height",
    label: "Height",
    max: MAX_EXPORT_HEIGHT,
    min: MIN_EXPORT_HEIGHT,
    prefix: "H",
    step: 1,
  },
];

// Holds the output at 2:1 while engaged: editing one side writes the other.
function createEquirectConstraint(engaged: boolean): FieldGroupConstraint {
  return {
    engaged,
    label: "Keep 2:1 ratio",
    members: ["width", "height"],
    rule: ({ source, values }) => {
      const value = values[source];

      if (!Number.isFinite(value)) {
        return undefined;
      }

      return source === 0
        ? [undefined, value / EQUIRECT_RATIO]
        : [value * EQUIRECT_RATIO, undefined];
    },
  };
}

const PREVIEW_CONTROLS = ["zoom", "fit", "reset"] as const;

// Two equal columns once the dialog is wide enough.
const COLUMN_STYLE = { flex: "1 1 0", minInlineSize: 0 };

function formatExportTimestamp(date = new Date()) {
  const pad = (value: number) => value.toString().padStart(2, "0");

  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

// The CPU worker bake produces bottom-up rows (legacy convention); flip to top-down so the stored
// bytes match the GPU readback and the canvas exporters (which never flip).
function flipRowsTopDown(
  data: Uint8ClampedArray,
  width: number,
  height: number,
) {
  const flipped = new Uint8ClampedArray(data.length);

  for (let y = 0; y < height; y += 1) {
    const sourceOffset = y * width * 4;
    const targetOffset = (height - y - 1) * width * 4;

    flipped.set(
      data.subarray(sourceOffset, sourceOffset + width * 4),
      targetOffset,
    );
  }

  return flipped;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function collectStarfieldLayers(
  nodes: SkyboxManifestNode[],
  layers: Extract<SkyboxManifestNode, { type: "starfield" }>[] = [],
) {
  nodes.forEach((node) => {
    if (!node.enabled) {
      return;
    }

    if (node.type === "group") {
      collectStarfieldLayers(node.children, layers);
      return;
    }

    if (node.type === "starfield") {
      layers.push(node);
    }
  });

  return layers;
}

type GpuBakeContext = {
  renderer: THREE.WebGPURenderer;
  skyboxService: SkyboxGpuBakeService;
  starfieldService: StarfieldGpuBakeService;
};

type LdrBake = { data: Uint8ClampedArray; height: number; width: number };

const EXPORTERS = listSkyboxExporters();

function defaultExporterSelects(formatId: string): Record<string, string> {
  return Object.fromEntries(
    (getSkyboxExporter(formatId)?.selects ?? []).map((select) => [
      select.id,
      select.default,
    ]),
  );
}

const QUALITY_FORMAT: Intl.NumberFormatOptions = {
  maximumFractionDigits: 0,
  style: "percent",
};

// Rendered inside the Image export Dialog: the content plus the Dialog's footer actions.
export function BakePreview({ onCancel }: { onCancel: () => void }) {
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<BakeStatus>("idle");
  const [dimensions, setDimensions] = useState({
    height: DEFAULT_PRESET.height,
    width: DEFAULT_PRESET.width,
  });
  const [sizeLocked, setSizeLocked] = useState(true);
  // The text of the size value being typed, so partial input is not reformatted mid-edit.
  const [sizeDraft, setSizeDraft] = useState<{
    dimension: Dimension;
    text: string;
  } | null>(null);
  const focusedDimensionRef = useRef<Dimension | null>(null);
  const [format, setFormat] = useState(DEFAULT_EXPORTER_ID);
  const [quality, setQuality] = useState(1);
  const [exporterSelects, setExporterSelects] = useState<
    Record<string, string>
  >(() => defaultExporterSelects(DEFAULT_EXPORTER_ID));
  const [isSaving, setIsSaving] = useState(false);
  const [gpuReady, setGpuReady] = useState(true);
  const requestIdRef = useRef(0);
  const workerRef = useRef<Worker | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const gpuRef = useRef<GpuBakeContext | null>(null);
  const bakedRef = useRef<LdrBake | null>(null);
  const effectLayers = useWorkspaceStore((state) => state.effectLayers);
  const skyGeometryType = useWorkspaceStore((state) => state.skyGeometryType);
  const exportWidth = clampWidth(dimensions.width);
  const exportHeight = clampHeight(dimensions.height);
  const preset = matchPresetValue(exportWidth, exportHeight);
  const sizeConstraints = useMemo(
    () => [createEquirectConstraint(sizeLocked)],
    [sizeLocked],
  );
  const manifest = useMemo(
    () => createSkyboxManifest(effectLayers, null, { type: skyGeometryType }),
    [effectLayers, skyGeometryType],
  );
  const currentExporter = getSkyboxExporter(format);

  const clearPreviewUrl = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  const applyPreviewBlob = (blob: Blob) => {
    clearPreviewUrl();
    const nextPreviewUrl = URL.createObjectURL(blob);

    previewUrlRef.current = nextPreviewUrl;
    setError("");
    setPreviewUrl(nextPreviewUrl);
    setStatus("ready");
  };

  const failPreview = (message: string) => {
    clearPreviewUrl();
    bakedRef.current = null;
    setPreviewUrl(null);
    setError(message);
    setStatus("error");
  };

  // Encode the canonical (top-down) baked bytes to an SDR PNG for on-screen preview, regardless of
  // the selected output format (EXR can't be shown in an <img>). Reuses the PNG baker extension.
  const encodePreview = (baked: LdrBake) => {
    const pngExporter = getSkyboxExporter(DEFAULT_EXPORTER_ID);

    if (!pngExporter) {
      return Promise.reject(new Error("PNG exporter is not registered."));
    }

    return pngExporter.encode({
      data: baked.data,
      height: baked.height,
      kind: "ldr",
      width: baked.width,
    });
  };

  // Lazily create a single WebGPU renderer + bake services and reuse them across every bake.
  // The starfield service caches per (params, width), and re-init of the renderer is the dominant
  // cost, so persisting both keeps re-bakes (preset switches) cheap.
  const ensureGpuContext = async (): Promise<GpuBakeContext> => {
    if (gpuRef.current) {
      return gpuRef.current;
    }

    const canvas = document.createElement("canvas");
    const renderer = new THREE.WebGPURenderer({
      alpha: true,
      antialias: false,
      canvas,
    });

    await renderer.init();

    const starfieldService = createStarfieldGpuBakeService(renderer);
    const skyboxService = createSkyboxGpuBakeService(renderer);

    if (!starfieldService || !skyboxService) {
      renderer.dispose();
      throw new Error("GPU skybox export bake is not available.");
    }

    gpuRef.current = { renderer, skyboxService, starfieldService };

    return gpuRef.current;
  };

  // Bake every enabled starfield layer to a full-equirect texture at export width. The composition
  // bake samples these as plain textures (`getStarfieldTexture`), so we hand back the service's
  // cached textures directly — they must NOT be disposed here (the service owns them).
  //
  // Image export always bakes starfields at the highest quality regardless of the layer's selected
  // quality: that setting only governs the procedural runtime's memory budget, which is irrelevant
  // once the field is flattened to a static texture here.
  const bakeStarfieldTextures = (
    starfieldService: StarfieldGpuBakeService,
    bakeManifest: SkyboxManifest,
    width: number,
  ) => {
    const starfieldLayers = collectStarfieldLayers(
      migrateManifestToV2(bakeManifest).nodes,
    );
    const textures = new Map<string, THREE.Texture>();

    starfieldLayers.forEach((layer) => {
      const params = {
        ...layer.params,
        quality: IMAGE_EXPORT_STARFIELD_QUALITY,
      };
      const key = starfieldService.createBakeKey(params, width);
      const texture = starfieldService.bakeTexture(params, key, width);

      textures.set(layer.id, texture);
    });

    return textures;
  };

  // Single-pass GPU composition bake → top-down RGBA bytes. Throws if WebGPU is unavailable so the
  // caller can fall back to the CPU worker.
  const runGpuBake = async (
    bakeManifest: SkyboxManifest,
    width: number,
    height: number,
  ): Promise<BakedSkyboxImageData> => {
    const { skyboxService, starfieldService } = await ensureGpuContext();
    const starfieldTextures = bakeStarfieldTextures(
      starfieldService,
      bakeManifest,
      width,
    );
    const imageTextures = await loadSkyboxImageTextures(bakeManifest);

    try {
      return await skyboxService.bakeImageData(bakeManifest, {
        height,
        imageTextures,
        starfieldTextures,
        width,
      });
    } finally {
      disposeSkyboxImageTextures(imageTextures);
    }
  };

  useEffect(() => {
    const worker = new Worker(
      new URL("../../../processes/texture-baking.worker.ts", import.meta.url),
      { type: "module" },
    );

    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<TextureBakeWorkerResponse>) => {
      const response = event.data;

      if (response.id !== requestIdRef.current) {
        return;
      }

      if (
        response.error ||
        !response.data ||
        !response.width ||
        !response.height
      ) {
        failPreview(response.error ?? "Skybox export failed.");
        return;
      }

      const baked: LdrBake = {
        data: flipRowsTopDown(
          new Uint8ClampedArray(response.data),
          response.width,
          response.height,
        ),
        height: response.height,
        width: response.width,
      };

      bakedRef.current = baked;
      void encodePreview(baked)
        .then((blob) => {
          if (response.id !== requestIdRef.current) {
            return;
          }

          applyPreviewBlob(blob);
        })
        .catch((nextError: unknown) => {
          if (response.id !== requestIdRef.current) {
            return;
          }

          failPreview(
            nextError instanceof Error
              ? nextError.message
              : "Preview encode failed.",
          );
        });
    };
    worker.onerror = () => {
      failPreview("Skybox export worker failed.");
    };

    return () => {
      requestIdRef.current += 1;
      worker.terminate();
      workerRef.current = null;
      clearPreviewUrl();

      if (gpuRef.current) {
        gpuRef.current.skyboxService.dispose();
        gpuRef.current.starfieldService.dispose();
        gpuRef.current.renderer.dispose();
        gpuRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      const id = requestIdRef.current + 1;

      requestIdRef.current = id;
      clearPreviewUrl();
      bakedRef.current = null;
      setError("");
      setPreviewUrl(null);
      setStatus("loading");

      void (async () => {
        try {
          const baked = await runGpuBake(manifest, exportWidth, exportHeight);

          if (id !== requestIdRef.current) {
            return;
          }

          setGpuReady(true);
          bakedRef.current = baked;
          const blob = await encodePreview(baked);

          if (id !== requestIdRef.current) {
            return;
          }

          applyPreviewBlob(blob);
        } catch {
          // GPU unavailable or failed — fall back to the CPU worker bake (which CPU-bakes
          // starfield itself when no GPU bakes are supplied). EXR export needs WebGPU, so disable it.
          if (id !== requestIdRef.current) {
            return;
          }

          setGpuReady(false);

          const worker = workerRef.current;

          if (!worker) {
            failPreview("Skybox export failed.");
            return;
          }

          worker.postMessage(
            { height: exportHeight, id, manifest, width: exportWidth },
            [],
          );
        }
      })();
    }, 200);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [exportWidth, exportHeight, manifest]);

  // Every complete number applies live (the bake clamps it); the 2:1 constraint writes the other
  // side through its own change. Leaving the field settles both sides into range.
  function handleDimensionChange(dimension: Dimension, text: string) {
    if (focusedDimensionRef.current === dimension) {
      setSizeDraft({ dimension, text });
    }

    const value = Number(text);

    if (/\d$/.test(text.trim()) && Number.isFinite(value)) {
      const next = Math.round(value);

      // The constraint only follows typed input; a stepper press or an Arrow key changes the Input
      // without an `input` event. While locked, the side being edited also writes the other one.
      if (sizeLocked && focusedDimensionRef.current === dimension) {
        setDimensions(
          dimension === "width"
            ? { height: Math.round(next / EQUIRECT_RATIO), width: next }
            : { height: next, width: next * EQUIRECT_RATIO },
        );
      } else {
        setDimensions((current) => ({ ...current, [dimension]: next }));
      }
    }
  }

  function settleDimensions() {
    focusedDimensionRef.current = null;
    setSizeDraft(null);
    setDimensions((current) => {
      const width = clampWidth(current.width);

      return {
        height: sizeLocked
          ? Math.round(width / EQUIRECT_RATIO)
          : clampHeight(current.height),
        width,
      };
    });
  }

  function handlePresetChange(value: string) {
    if (value === CUSTOM_PRESET_VALUE) {
      return;
    }

    const nextPreset = EXPORT_PRESETS.find((entry) => entry.value === value);

    if (!nextPreset) {
      return;
    }

    setSizeLocked(true);
    setDimensions({ height: nextPreset.height, width: nextPreset.width });
  }

  function handleFormatChange(value: string) {
    setFormat(value);
    setQuality(getSkyboxExporter(value)?.quality?.default ?? 1);
    setExporterSelects(defaultExporterSelects(value));
  }

  async function handleSave() {
    const exporter = currentExporter;

    if (!exporter || status !== "ready") {
      return;
    }

    setError("");

    try {
      if (exporter.hdr) {
        const gpu = gpuRef.current;

        if (!gpu) {
          throw new Error("EXR export requires WebGPU.");
        }

        const starfieldTextures = bakeStarfieldTextures(
          gpu.starfieldService,
          manifest,
          exportWidth,
        );
        const moonTextures = await gpu.skyboxService.prepareMoonTextures(
          manifest,
          exportHeight,
        );
        const imageTextures = await loadSkyboxImageTextures(manifest);

        setIsSaving(true);

        try {
          // The exporter decides the target precision (half/full) from its own options and disposes
          // the target it requests. We just supply the bake closure + texture inputs.
          const blob = await exporter.encode(
            {
              kind: "hdr",
              renderer: gpu.renderer,
              createTarget: ({ float }) =>
                gpu.skyboxService.bakeRenderTarget(manifest, {
                  // EXRExporter flips scanlines unconditionally (assumes WebGL bottom-up readback);
                  // our WebGPU readback is top-down, so pre-flip here to keep the EXR upright.
                  flipY: true,
                  float,
                  hdr: true,
                  height: exportHeight,
                  imageTextures,
                  moonTextures,
                  starfieldTextures,
                  width: exportWidth,
                }),
            },
            { selects: exporterSelects },
          );

          downloadBlob(
            blob,
            `skybox-studio-${formatExportTimestamp()}.${exporter.extension}`,
          );
        } finally {
          disposeSkyboxImageTextures(imageTextures);
          setIsSaving(false);
        }

        return;
      }

      const baked = bakedRef.current;

      if (!baked) {
        return;
      }

      const blob = await exporter.encode(
        {
          data: baked.data,
          height: baked.height,
          kind: "ldr",
          width: baked.width,
        },
        { quality },
      );

      downloadBlob(
        blob,
        `skybox-studio-${formatExportTimestamp()}.${exporter.extension}`,
      );
    } catch (nextError) {
      setError(
        nextError instanceof Error ? nextError.message : "Export failed.",
      );
    }
  }

  const exrUnavailable = Boolean(currentExporter?.hdr) && !gpuReady;
  // "idle" only precedes the first (debounced) bake.
  const isBaking = status === "idle" || status === "loading";
  const canSave = status === "ready" && !isSaving && !exrUnavailable;

  return (
    <>
      <Stack gap={4}>
        <Stack direction={{ sm: "row", xs: "column" }} gap={4}>
          <Field legend="Resolution" legendScale="field" style={COLUMN_STYLE}>
            <Stack gap={2} slot="group">
              <Select
                label="Preset"
                onValueChange={(event) =>
                  handlePresetChange(String(event.detail.value))
                }
                value={preset}
                variant="inline"
                copyable={false}
              >
                {EXPORT_PRESETS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
                {preset === CUSTOM_PRESET_VALUE ? (
                  <option value={CUSTOM_PRESET_VALUE}>
                    Custom · {exportWidth}×{exportHeight}
                  </option>
                ) : null}
              </Select>

              <FieldGroup
                constraints={sizeConstraints}
                expanded
                label="Size"
                onTpConstraintChange={(event) =>
                  setSizeLocked(event.detail.value)
                }
                variant="inline"
              >
                {DIMENSION_FIELDS.map((field) => (
                  <InputGroup key={field.dimension}>
                    <span slot="prefix">{field.prefix}</span>
                    <Input
                      label={field.label}
                      max={String(field.max)}
                      min={String(field.min)}
                      name={field.dimension}
                      onBlur={settleDimensions}
                      onFocus={() => {
                        focusedDimensionRef.current = field.dimension;
                      }}
                      onValueChange={(event) =>
                        handleDimensionChange(
                          field.dimension,
                          event.detail.value ?? "",
                        )
                      }
                      precision={0}
                      step={String(field.step)}
                      type="number"
                      value={
                        sizeDraft?.dimension === field.dimension
                          ? sizeDraft.text
                          : String(dimensions[field.dimension])
                      }
                    />
                    <span slot="suffix">px</span>
                  </InputGroup>
                ))}
              </FieldGroup>
            </Stack>
          </Field>

          <Field
            description={
              currentExporter?.hdr
                ? "HDR · linear float. Preview shown in SDR."
                : undefined
            }
            legend="Format"
            legendScale="field"
            style={COLUMN_STYLE}
          >
            <Stack gap={2} slot="group">
              <Select
                label="File type"
                onValueChange={(event) =>
                  handleFormatChange(String(event.detail.value))
                }
                value={format}
                variant="inline"
                copyable={false}
              >
                {EXPORTERS.map((exporter) => (
                  <option
                    disabled={exporter.hdr && !gpuReady}
                    key={exporter.id}
                    value={exporter.id}
                  >
                    {exporter.label}
                    {exporter.hdr && !gpuReady ? " · needs WebGPU" : ""}
                  </option>
                ))}
              </Select>

              {currentExporter?.quality ? (
                <SliderField
                  format={QUALITY_FORMAT}
                  label="Quality"
                  max={currentExporter.quality.max}
                  min={currentExporter.quality.min}
                  onValueChange={(value) => setQuality(value)}
                  step={currentExporter.quality.step}
                  value={quality}
                />
              ) : null}

              {currentExporter?.selects?.map((select) => (
                <Select
                  key={select.id}
                  label={select.label}
                  onValueChange={(event) =>
                    setExporterSelects((current) => ({
                      ...current,
                      [select.id]: String(event.detail.value),
                    }))
                  }
                  value={exporterSelects[select.id] ?? select.default}
                  variant="inline"
                  copyable={false}
                >
                  {select.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              ))}
            </Stack>
          </Field>
        </Stack>

        <AspectRatio
          aria-busy={isBaking || undefined}
          aria-label={isBaking ? "Rendering preview" : undefined}
          ratio={EQUIRECT_RATIO}
        >
          {previewUrl ? (
            <ImageEditor
              alt="Baked skybox export preview"
              controls={PREVIEW_CONTROLS}
              crop="none"
              fit="contain"
              label="Export preview"
              src={previewUrl}
            >
              <EmptyState slot="fallback" title="Preview could not be shown" />
            </ImageEditor>
          ) : isBaking ? (
            <Skeleton />
          ) : (
            <EmptyState title="No preview" />
          )}
        </AspectRatio>

        {error ? (
          <Alert announcement="polite" severity="danger" title="Export failed">
            {error}
          </Alert>
        ) : null}
      </Stack>

      <Button onClick={onCancel} slot="footer" variant="ghost">
        Cancel
      </Button>
      <Button
        disabled={!canSave}
        onClick={() => void handleSave()}
        slot="footer"
      >
        {isSaving
          ? "Saving…"
          : `Save ${currentExporter?.extension.toUpperCase() ?? ""}`.trim()}
      </Button>
    </>
  );
}
