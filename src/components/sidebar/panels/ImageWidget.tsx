import { useEffect, useMemo, useRef, useState } from "react";
import type { FieldGroupConstraint } from "@tweakpad/ui";
import {
  AspectRatio,
  Attachment,
  Button,
  Dialog,
  EmptyState,
  FieldGroup,
  FileUpload,
  Input,
  InputGroup,
} from "@tweakpad/ui/react";
import { ImageEditor } from "@tweakpad/ui/widgets/react";

import { NumberField } from "@/components/sidebar/fields";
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

type ScaleAxis = "x" | "y";
type Scale = Record<ScaleAxis, number>;

const SCALE_AXES: ScaleAxis[] = ["x", "y"];
const SCALE_MIN_NORMALIZED = 0.01;
// Scale edits at the resolution it is shown in, so a value the lock writes stays on the step.
const SCALE_STEP = SCALE_MIN_NORMALIZED;
const SCALE_DECIMALS = 2;
const PREVIEW_RATIO = 16 / 9;
const PREVIEW_CONTROLS = ["zoom", "fit", "reset"] as const;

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

function clampScaleValue(value: number) {
  return Math.max(SCALE_MIN_NORMALIZED, value);
}

function normalizeRotation(rotation: number) {
  return ((Math.round(rotation) % 360) + 360) % 360;
}

export function ImageWidget() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [scaleLocked, setScaleLocked] = useState(true);
  // The text of the scale value being typed, so partial input is not reformatted mid-edit.
  const [scaleDraft, setScaleDraft] = useState<{
    axis: ScaleAxis;
    text: string;
  } | null>(null);
  const focusedScaleAxisRef = useRef<ScaleAxis | null>(null);
  // The scale when the current edit began: the ratio the lock holds while it is engaged.
  const scaleReferenceRef = useRef<Scale>({ x: 1, y: 1 });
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

  const imageDetails = `${image.width} × ${image.height} · ${formatBytes(image.byteSize)}`;
  const imageInfo = hasImage
    ? `${image.fileName || "Image"} · ${imageDetails}`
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

  const updatePlacementScale = (axis: ScaleAxis, value: number) => {
    const latestImagePlacement = getLatestImagePlacement();

    if (!latestImagePlacement) {
      return;
    }

    const nextScale = {
      ...scaleFromPlacement(latestImagePlacement.placement),
      [axis]: clampScaleValue(value),
    };

    // The Field group's constraint only follows typed input: a stepper press or an Arrow key
    // changes the Input without an `input` event, so the lock would let the axes drift. While
    // locked, the axis being edited also writes the other one; values the constraint writes into
    // the other (unfocused) axis are stored as they are, so the two writers never feed back.
    if (scaleLocked && focusedScaleAxisRef.current === axis) {
      const other: ScaleAxis = axis === "x" ? "y" : "x";
      const reference = scaleReferenceRef.current;

      if (reference.x > 0 && reference.y > 0) {
        nextScale[other] = clampScaleValue(
          (value * reference[other]) / reference[axis],
        );
      }
    }

    setImagePlacement(
      latestImagePlacement.layerId,
      placementFromScale(latestImagePlacement.placement, nextScale),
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
  const placementScale = image.placement
    ? scaleFromPlacement(image.placement)
    : null;

  // While engaged, editing one scale axis writes the other in the ratio the scale had when the
  // edit began (re-read on every focus, so a scale changed elsewhere is not overridden).
  const scaleConstraints = useMemo<FieldGroupConstraint[]>(
    () => [
      {
        engaged: scaleLocked,
        label: "Keep scale ratio",
        members: SCALE_AXES,
        rule: ({ source, values }) => {
          const value = values[source];
          const { x, y } = scaleReferenceRef.current;

          if (!Number.isFinite(value) || x <= 0 || y <= 0) {
            return undefined;
          }

          return source === 0
            ? [undefined, (value * y) / x]
            : [(value * x) / y, undefined];
        },
      },
    ],
    [scaleLocked],
  );

  // Focus brackets one scale edit as a single undo step; the axis the lock writes is part of it.
  const beginScaleEdit = (axis: ScaleAxis) => {
    const latestImagePlacement = getLatestImagePlacement();

    focusedScaleAxisRef.current = axis;

    if (latestImagePlacement) {
      scaleReferenceRef.current = scaleFromPlacement(
        latestImagePlacement.placement,
      );
    }

    beginPlacement();
  };

  const endScaleEdit = () => {
    focusedScaleAxisRef.current = null;
    setScaleDraft(null);
    commitPlacement();
  };

  const handleScaleChange = (axis: ScaleAxis, text: string) => {
    if (focusedScaleAxisRef.current === axis) {
      setScaleDraft({ axis, text });
    }

    const value = Number(text);

    if (/\d$/.test(text.trim()) && Number.isFinite(value)) {
      updatePlacementScale(axis, value);
    }
  };

  return (
    <Widget title="Image" value="image">
      {hasImage && image.src ? (
        <Attachment
          description={imageDetails}
          filename={image.fileName || "Image"}
          mediaTreatment="image"
          onTpRemove={clearImage}
          removable
          status="complete"
        >
          <img alt="" slot="media" src={image.src} />
          <Button
            aria-label={`Preview ${imageAlt}`}
            onClick={() => setIsDialogOpen(true)}
            slot="trigger"
          />
        </Attachment>
      ) : null}

      {/* Without `multiple` a dropped or picked file replaces the current image; paste is
          document-wide (above). Duplicates are allowed so a removed image can be loaded again. */}
      <FileUpload
        accept="image/*"
        allowDuplicates
        onTpValueChange={(event) => void loadImageFile(event.detail.value[0])}
        showItems={false}
        size="sm"
      >
        <span slot="title">
          {hasImage
            ? "Drop an Image or Click to replace"
            : "Drop an Image or Click to load"}
        </span>
        <span slot="description">Supported: PNG, JPG, WebP, GIF, SVG</span>
      </FileUpload>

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
          <FieldGroup
            constraints={scaleConstraints}
            expanded
            label="Scale"
            onTpConstraintChange={(event) =>
              setScaleLocked(event.detail.value)
            }
            variant="inline"
          >
            {SCALE_AXES.map((axis) => (
              <InputGroup key={axis}>
                <span slot="prefix">{axis.toUpperCase()}</span>
                <Input
                  label={`Scale ${axis.toUpperCase()}`}
                  min={String(SCALE_MIN_NORMALIZED)}
                  name={axis}
                  onBlur={endScaleEdit}
                  onFocus={() => beginScaleEdit(axis)}
                  onValueChange={(event) =>
                    handleScaleChange(axis, event.detail.value ?? "")
                  }
                  precision={SCALE_DECIMALS}
                  step={String(SCALE_STEP)}
                  type="number"
                  value={
                    scaleDraft?.axis === axis
                      ? scaleDraft.text
                      : (placementScale?.[axis] ?? 1).toFixed(SCALE_DECIMALS)
                  }
                />
              </InputGroup>
            ))}
          </FieldGroup>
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
        {/* Mounted only while open, like the previous dialog: the library Dialog keeps closed
            content mounted. */}
        {isDialogOpen ? (
          <AspectRatio ratio={PREVIEW_RATIO}>
            {image.src ? (
              <ImageEditor
                alt={imageAlt}
                controls={PREVIEW_CONTROLS}
                crop="none"
                fit="contain"
                label="Image preview"
                src={image.src}
              >
                <EmptyState slot="fallback" title="Image could not be loaded" />
              </ImageEditor>
            ) : (
              <EmptyState title="No image" />
            )}
          </AspectRatio>
        ) : null}
      </Dialog>
    </Widget>
  );
}
