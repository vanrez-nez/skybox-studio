import { type DragEvent, useEffect, useState } from "react";
import { Maximize2, Trash2 } from "lucide-react";
import { Button, Dialog, FileUpload, Image } from "@tweakpad/ui/react";

import { ImagePreview } from "@/components/common/image-preview";
import { NumberField } from "@/components/sidebar/fields";
import {
  Point2Input,
  type LockConfig,
  type LockPair,
  type Point2Value,
  type PointInputChangeOptions,
} from "@/components/ui/composables/point-input";
import { Widget } from "./Widget";
import { createImageAssetId, putImageAsset } from "@/lib/image-assets";
import {
  IMAGE_PLACEMENT_ELEVATION_LIMIT,
  placementFromPosition,
  placementFromRotation,
  placementFromScale,
  positionFromPlacement,
  rotationFromPlacement,
  scaleFromPlacement,
} from "@/runtime/image-placement-transform";
import * as imageOps from "@/effects/layers/image/operations";
import {
  createDefaultImageState,
  IMAGE_PLACEMENT_TRANSACTION_SCOPE,
  type ImagePlacement,
  type ImageState,
} from "@/effects/layers/image/state";
import { useWorkspaceStore } from "@/store/app";
import { useSelectedLayerParams } from "@/store/use-selected-layer";

const SCALE_LOCKS: LockConfig[] = [
  { pair: ["x", "y"], optional: true, defaultLocked: true },
];
const SCALE_LOCK_PAIR: LockPair = ["x", "y"];
const SCALE_MIN_NORMALIZED = 0.01;

function formatBytes(bytes: number) {
  if (bytes <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  const unitIndex = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** unitIndex;

  return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener("load", () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }

      reject(new Error("Image file could not be read."));
    });
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("Image file could not be read.")),
    );
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const imageElement = new window.Image();

    imageElement.addEventListener("load", () => resolve(imageElement));
    imageElement.addEventListener("error", () =>
      reject(new Error("Image dimensions could not be read.")),
    );
    imageElement.src = src;
  });
}

function getImageFileFromDataTransfer(dataTransfer: DataTransfer) {
  const files = Array.from(dataTransfer.files);
  const fileFromFiles = files.find((file) => file.type.startsWith("image/"));

  if (fileFromFiles) {
    return fileFromFiles;
  }

  return (
    Array.from(dataTransfer.items)
      .find((item) => item.type.startsWith("image/"))
      ?.getAsFile() ?? null
  );
}

function hasImageDragData(dataTransfer: DataTransfer) {
  return Array.from(dataTransfer.items).some(
    (item) => item.kind === "file" && item.type.startsWith("image/"),
  );
}

function mergeChangedPointValue(
  currentValue: Point2Value,
  nextValue: Point2Value,
  options?: PointInputChangeOptions,
): Point2Value {
  const changedAxes = options?.changedAxes?.length
    ? new Set(options.changedAxes)
    : new Set(["x", "y"]);

  return {
    x: changedAxes.has("x") ? nextValue.x : currentValue.x,
    y: changedAxes.has("y") ? nextValue.y : currentValue.y,
  };
}

function isScalePairLocked(lockedPairs: LockPair[]) {
  return lockedPairs.some(
    ([firstAxis, secondAxis]) =>
      firstAxis === SCALE_LOCK_PAIR[0] && secondAxis === SCALE_LOCK_PAIR[1],
  );
}

function preserveNormalizedScaleRatio(
  nextScale: Point2Value,
  options?: PointInputChangeOptions,
): Point2Value {
  if (!options?.sourceAxis) {
    return nextScale;
  }

  if (options.sourceAxis === "x" || options.sourceAxis === "y") {
    const scale = nextScale[options.sourceAxis];

    return { x: scale, y: scale };
  }

  return nextScale;
}

function clampScaleValue(value: number) {
  return Math.max(SCALE_MIN_NORMALIZED, value);
}

function normalizeRotation(rotation: number) {
  return ((Math.round(rotation) % 360) + 360) % 360;
}

function formatScaleValue(value: number) {
  const roundedValue = Number(value.toFixed(2));

  return Number.isInteger(roundedValue)
    ? roundedValue.toFixed(0)
    : `${roundedValue}`;
}

export function ImageWidget() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [scaleLockedPairs, setScaleLockedPairs] = useState<LockPair[]>([
    SCALE_LOCK_PAIR,
  ]);
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );
  const selectedLayerId = useWorkspaceStore((state) => state.selectedLayerId);
  const updateLayerParams = useWorkspaceStore(
    (state) => state.updateLayerParams,
  );
  const updateSelectedLayerParams = useWorkspaceStore(
    (state) => state.updateSelectedLayerParams,
  );
  const image =
    useSelectedLayerParams<ImageState>("image") ?? createDefaultImageState();
  const clearImage = () =>
    updateSelectedLayerParams((params) =>
      imageOps.clearImageState(params as ImageState),
    );
  const setImage = (nextImage: ImageState) =>
    updateSelectedLayerParams(() => imageOps.replaceImageState(nextImage));
  const setImagePlacement = (
    layerId: string,
    placement: ImagePlacement | null,
    options?: { history?: "checkpoint" | "skip" },
  ) =>
    updateLayerParams(
      layerId,
      (params) => imageOps.setImagePlacement(params as ImageState, placement),
      options,
    );
  const hasImage = Boolean(image.src);

  const loadImageFile = async (file: File | null | undefined) => {
    if (!file || !file.type.startsWith("image/")) {
      return;
    }

    const assetId = createImageAssetId();
    const src = URL.createObjectURL(file);

    await putImageAsset(assetId, file);
    const imageElement = await getImageDimensions(src);
    const nextImage: ImageState = {
      assetId,
      byteSize: file.size,
      fileName: file.name || "Pasted image",
      height: imageElement.naturalHeight,
      loadedAt: Date.now(),
      mimeType: file.type,
      pixels: null,
      placement: image.placement,
      src,
      width: imageElement.naturalWidth,
    };

    setImage(nextImage);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!hasImageDragData(event.dataTransfer)) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    const file = getImageFileFromDataTransfer(event.dataTransfer);

    if (!file) {
      return;
    }

    event.preventDefault();
    void loadImageFile(file);
  };

  useEffect(() => {
    const handleDocumentPaste = (event: globalThis.ClipboardEvent) => {
      if (!event.clipboardData) {
        return;
      }

      const file = getImageFileFromDataTransfer(event.clipboardData);

      if (!file) {
        return;
      }

      event.preventDefault();
      void loadImageFile(file);
    };

    document.addEventListener("paste", handleDocumentPaste);

    return () => {
      document.removeEventListener("paste", handleDocumentPaste);
    };
  });

  const imageInfo = hasImage
    ? `${image.fileName || "Image"} · ${image.width} x ${image.height} · ${formatBytes(image.byteSize)}`
    : "";
  const canEditPlacement = Boolean(
    hasImage && image.placement && selectedLayerId,
  );

  const getLatestImagePlacement = () => {
    const state = useWorkspaceStore.getState();
    const layerId = selectedLayerId || state.selectedLayerId;
    const layer = state.effectLayers.find(
      (effectLayer) =>
        effectLayer.id === layerId && effectLayer.type === "image",
    );

    if (!layer || layer.type !== "image") {
      return null;
    }

    const params = layer.params as ImageState;

    if (!params.placement) {
      return null;
    }

    return {
      layerId,
      placement: params.placement,
    };
  };

  const updatePlacementPosition = (axis: "x" | "y", value: number) => {
    const latestImagePlacement = getLatestImagePlacement();

    if (!latestImagePlacement) {
      return;
    }

    const nextPosition = {
      ...positionFromPlacement(latestImagePlacement.placement),
      [axis]: value,
    };

    setImagePlacement(
      latestImagePlacement.layerId,
      placementFromPosition(latestImagePlacement.placement, nextPosition),
    );
  };

  const updatePlacementScale = (
    scale: Point2Value,
    options?: PointInputChangeOptions,
  ) => {
    const latestImagePlacement = getLatestImagePlacement();

    if (!latestImagePlacement) {
      return;
    }

    const currentScale = scaleFromPlacement(latestImagePlacement.placement);
    const mergedScale = mergeChangedPointValue(currentScale, scale, options);
    const nextScale = isScalePairLocked(scaleLockedPairs)
      ? preserveNormalizedScaleRatio(mergedScale, options)
      : mergedScale;
    const clampedScale = {
      x: clampScaleValue(nextScale.x),
      y: clampScaleValue(nextScale.y),
    };

    setImagePlacement(
      latestImagePlacement.layerId,
      placementFromScale(latestImagePlacement.placement, clampedScale),
      options,
    );
  };

  const updatePlacementRotation = (
    rotation: number,
    options?: { history?: "checkpoint" | "skip" },
  ) => {
    const latestImagePlacement = getLatestImagePlacement();

    if (!latestImagePlacement) {
      return;
    }

    setImagePlacement(
      latestImagePlacement.layerId,
      placementFromRotation(latestImagePlacement.placement, rotation),
      options,
    );
  };

  const beginPlacement = () =>
    beginHistoryTransaction(IMAGE_PLACEMENT_TRANSACTION_SCOPE);
  const commitPlacement = () =>
    commitHistoryTransaction(IMAGE_PLACEMENT_TRANSACTION_SCOPE);
  const imageAlt = image.fileName || "Image layer";

  return (
    <Widget title="Image" value="image">
      {hasImage && image.src ? (
        // Loaded: the thumbnail still takes a dropped image to replace it (paste is document-wide).
        <div
          className="transparent-checker relative overflow-hidden rounded-md border"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <Image alt={imageAlt} fit="contain" ratio={16 / 9} src={image.src} />
          <div className="absolute top-2 right-2 flex gap-2">
            <Button
              onClick={() => setIsDialogOpen(true)}
              size="icon-sm"
              variant="secondary"
            >
              <Maximize2 aria-hidden slot="icon-start" />
              Preview image
            </Button>
            <Button onClick={clearImage} size="icon-sm" variant="secondary">
              <Trash2 aria-hidden slot="icon-start" />
              Remove image
            </Button>
          </div>
        </div>
      ) : (
        <FileUpload
          accept="image/*"
          onTpValueChange={(event) => void loadImageFile(event.detail.value[0])}
          showItems={false}
          size="sm"
        >
          <span slot="title">Drop an Image or Click to load</span>
          <span slot="description">Supported: PNG, JPG, WebP, GIF, SVG</span>
        </FileUpload>
      )}

      {canEditPlacement && image.placement ? (
        <>
          <NumberField
            label="Position X"
            max={180}
            min={-180}
            onInteractionEnd={commitPlacement}
            onInteractionStart={beginPlacement}
            onValueChange={(value) => updatePlacementPosition("x", value)}
            precision={1}
            step={1}
            value={positionFromPlacement(image.placement).x}
          />
          <NumberField
            label="Position Y"
            max={IMAGE_PLACEMENT_ELEVATION_LIMIT}
            min={-IMAGE_PLACEMENT_ELEVATION_LIMIT}
            onInteractionEnd={commitPlacement}
            onInteractionStart={beginPlacement}
            onValueChange={(value) => updatePlacementPosition("y", value)}
            precision={1}
            step={1}
            value={positionFromPlacement(image.placement).y}
          />
          {/* Lockable pair: no library equivalent yet, so this stays the shadcn-based Point2Input. */}
          <Point2Input
            fields={{
              x: { label: "X" },
              y: { label: "Y" },
            }}
            formatValue={formatScaleValue}
            label="Scale"
            layout="vertical"
            lockedPairs={scaleLockedPairs}
            locks={SCALE_LOCKS}
            min={SCALE_MIN_NORMALIZED}
            onBlur={commitPlacement}
            onFocus={beginPlacement}
            onInteractionEnd={commitPlacement}
            onInteractionStart={beginPlacement}
            onLockedPairsChange={setScaleLockedPairs}
            onValueChange={updatePlacementScale}
            step={0.1}
            value={scaleFromPlacement(image.placement)}
          />
          <NumberField
            label="Rotation"
            onInteractionEnd={commitPlacement}
            onInteractionStart={beginPlacement}
            onValueChange={(rotation) =>
              updatePlacementRotation(normalizeRotation(rotation))
            }
            precision={0}
            step={1}
            value={normalizeRotation(rotationFromPlacement(image.placement))}
          />
        </>
      ) : null}

      <Dialog
        description={imageInfo}
        label="Image preview"
        onOpenChange={(event) => setIsDialogOpen(event.detail.value)}
        open={isDialogOpen}
      >
        <ImagePreview
          alt={imageAlt}
          className="aspect-video w-full"
          naturalHeight={image.height}
          naturalWidth={image.width}
          src={image.src ?? null}
        />
      </Dialog>
    </Widget>
  );
}
