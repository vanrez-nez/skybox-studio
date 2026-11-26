import { TabPanel } from "@/components/common/tab-panel";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  Field,
  Progress,
  Select,
  Stack,
  Switch,
  Tabs,
} from "@tweakpad/ui/react";

import { SliderField } from "@/components/sidebar/fields";
import { HelpHint } from "@/components/help/help-hint";
import { MarkdownDocument } from "@/components/help/markdown-document";
import { getSkyboxExporter } from "@/lib/skybox-exporters";
import {
  buildProjectBundle,
  downloadBlob,
  type BundleAssetFormat,
} from "@/lib/project-export";
import { useWorkspaceStore } from "@/store/app";
import runtimeAssetQualityHelp from "@/help/runtime-asset-quality.md?raw";
import runtimeUsageFolder from "@/help/runtime-usage-folder.md?raw";
import runtimeUsageZip from "@/help/runtime-usage-zip.md?raw";

import { BakePreview } from "./BakePreview";

type ExportDialogProps = {
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

const BUNDLE_FORMATS: { id: BundleAssetFormat; label: string }[] = [
  { id: "png", label: "PNG · lossless" },
  { id: "jpeg", label: "JPEG · lossy" },
  { id: "webp", label: "WebP · lossy" },
];

// Map a bundle format to the matching image exporter so the quality slider reuses the same
// min/max/step/default the Image export dialog uses.
function bundleQualityConfig(format: BundleAssetFormat) {
  if (format === "png") {
    return null;
  }

  return getSkyboxExporter(format)?.quality ?? null;
}

const QUALITY_FORMAT: Intl.NumberFormatOptions = {
  maximumFractionDigits: 0,
  style: "percent",
};

// Tab panels are matched to their tabs by a `value` attribute, which section elements are not
// typed for in JSX.
function RuntimeExportNextSteps() {
  return (
    <Tabs defaultValue="zip" label="Next steps">
      <button slot="tab" type="button" value="zip">
        Use as .zip
      </button>
      <button slot="tab" type="button" value="folder">
        Unzip to folder
      </button>
      <TabPanel value="zip">
        <MarkdownDocument source={runtimeUsageZip} />
      </TabPanel>
      <TabPanel value="folder">
        <MarkdownDocument source={runtimeUsageFolder} />
      </TabPanel>
    </Tabs>
  );
}

export function ImageExportDialog({ onOpenChange, open }: ExportDialogProps) {
  return (
    <Dialog
      description="Bake the current sky to an equirectangular texture."
      label="Export Image"
      onOpenChange={(event) => onOpenChange(event.detail.value)}
      open={open}
    >
      {/* The library Dialog keeps its content mounted while closed, and BakePreview re-bakes the
          whole sky on every document change. Mount it only while the dialog is open, as the
          previous (shadcn) dialog did. */}
      {open ? <BakePreview onCancel={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

export function RuntimeExportDialog({ onOpenChange, open }: ExportDialogProps) {
  const [format, setFormat] = useState<BundleAssetFormat>("png");
  const [quality, setQuality] = useState(1);
  const [visibleOnly, setVisibleOnly] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [exported, setExported] = useState(false);

  // Opening (or closing) the dialog resets back to the options view with defaults.
  useEffect(() => {
    setFormat("png");
    setQuality(1);
    setVisibleOnly(false);
    setIsExporting(false);
    setProgress(0);
    setError("");
    setExported(false);
  }, [open]);

  const qualityConfig = bundleQualityConfig(format);
  // Keep the slider mounted for every format; PNG (no quality config) shows it disabled at 100%.
  const sliderConfig = qualityConfig ?? {
    default: 1,
    max: 1,
    min: 0.1,
    step: 0.01,
  };

  const handleFormatChange = (value: string) => {
    const nextFormat = value as BundleAssetFormat;

    setFormat(nextFormat);
    setQuality(bundleQualityConfig(nextFormat)?.default ?? 1);
  };

  const handleExport = async () => {
    setIsExporting(true);
    setError("");
    setProgress(0);

    try {
      // Read the document when exporting rather than subscribing: a subscription would re-render
      // this (always-mounted) dialog on every layer change.
      const { effectLayers, skyGeometryType } = useWorkspaceStore.getState();
      const { blob, fileName } = await buildProjectBundle(
        effectLayers,
        skyGeometryType,
        {
          format,
          onProgress: (completed, total) =>
            setProgress(total ? completed / total : 1),
          quality: qualityConfig ? quality : undefined,
          visibleOnly,
        },
      );

      downloadBlob(blob, fileName);
      setExported(true);
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : "Project export failed.",
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Dialog
      description={
        exported
          ? "Your project was exported. Next steps to use your skybox in a project:"
          : "Package the project (manifest.json + image assets) for the standalone runtime."
      }
      label="Export Runtime"
      // Exporting can't be interrupted: the close proposal is refused and the close control hidden.
      onOpenChange={(event) =>
        isExporting ? undefined : onOpenChange(event.detail.value)
      }
      open={open}
      showCloseControl={!isExporting}
    >
      {exported ? (
        <>
          <RuntimeExportNextSteps />
          <Button onClick={() => onOpenChange(false)} slot="footer">
            Done
          </Button>
        </>
      ) : (
        <>
          <Stack gap={4}>
            {/* Every row is an inline control inside a Field: the Field's label moves into the
                row and its description sits underneath, so the three rows line up. */}
            <Field
              description="Compression for image layers."
              label="Asset format"
            >
              <Select
                onValueChange={(event) =>
                  handleFormatChange(String(event.detail.value))
                }
                value={format}
                variant="inline"
                copyable={false}
              >
                {BUNDLE_FORMATS.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Quality">
              <SliderField
                disabled={!qualityConfig}
                format={QUALITY_FORMAT}
                max={sliderConfig.max}
                min={sliderConfig.min}
                onValueChange={(value) => setQuality(value)}
                step={sliderConfig.step}
                value={qualityConfig ? quality : 1}
              />
              <span slot="description">
                Lossy formats only.{" "}
                <HelpHint
                  doc={runtimeAssetQualityHelp}
                  label="Asset quality help"
                  trigger="hover"
                />
              </span>
            </Field>

            <Field
              description="Exclude hidden layers and their assets."
              label="Only visible layers"
            >
              <Switch
                checked={visibleOnly}
                onCheckedChange={(event) =>
                  setVisibleOnly(event.detail.value === true)
                }
                variant="inline"
              />
            </Field>

            {isExporting ? (
              <Progress
                label="Exporting"
                maximum={1}
                minimum={0}
                value={progress}
              />
            ) : null}

            {error ? (
              <Alert severity="danger" title="Export failed">
                {error}
              </Alert>
            ) : null}
          </Stack>

          <Button
            disabled={isExporting}
            onClick={() => onOpenChange(false)}
            slot="footer"
            variant="ghost"
          >
            Cancel
          </Button>
          <Button
            disabled={isExporting}
            loadingPosition={isExporting ? "leading" : null}
            onClick={handleExport}
            slot="footer"
          >
            Export project
          </Button>
        </>
      )}
    </Dialog>
  );
}
