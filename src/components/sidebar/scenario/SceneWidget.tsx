import { Field } from "@tweakpad/ui/react";

import { Section, SectionStack } from "@/components/sidebar/section-stack";
import { Widget } from "@/components/sidebar/panels/Widget";
import { createSkyboxManifest } from "@/effects/skybox-manifest";
import { findSkyLightReference } from "@/scenarios/sky-environment";
import {
  ColorField,
  SliderField,
  ToggleField,
} from "@/components/sidebar/fields";
import { useWorkspaceStore } from "@/store/app";

const degrees: Intl.NumberFormatOptions = {
  maximumFractionDigits: 0,
  style: "unit",
  unit: "degree",
  unitDisplay: "narrow",
};
const units: Intl.NumberFormatOptions = { maximumFractionDigits: 0 };

const SCENE_SECTIONS = ["light", "ambient", "fog", "camera"];

// Scene parameters shared by every scenario: the key light, ambient term, fog and camera.
export function SceneWidget() {
  const effectLayers = useWorkspaceStore((state) => state.effectLayers);
  const sceneParams = useWorkspaceStore((state) => state.sceneParams);
  const updateSceneParams = useWorkspaceStore(
    (state) => state.updateSceneParams,
  );
  const { ambient, fog, sun } = sceneParams;
  const lightReference = findSkyLightReference(
    createSkyboxManifest(effectLayers),
  );
  const lightLabel = lightReference?.type === "moon" ? "Moon" : "Sun";
  const linkedReference = sun.linkToSky ? lightReference : null;

  return (
    <Widget title="Scene" value="scene">
      <SectionStack values={SCENE_SECTIONS}>
        <Section title={lightLabel} value="light">
          {lightReference ? (
            <Field
              description={
                linkedReference
                  ? `Direction and colour follow ${linkedReference.name}; strength follows the sky's brightness.`
                  : undefined
              }
            >
              <ToggleField
                checked={sun.linkToSky}
                onCheckedChange={(linkToSky) =>
                  updateSceneParams({ sun: { ...sun, linkToSky } })
                }
              >
                Link to {lightLabel}
              </ToggleField>
            </Field>
          ) : null}
          {linkedReference ? null : (
            <>
              <SliderField
                format={degrees}
                label="Azimuth"
                max={360}
                min={0}
                onValueChange={(azimuth) =>
                  updateSceneParams({ sun: { ...sun, azimuth } })
                }
                step={1}
                value={sun.azimuth}
              />
              <SliderField
                format={degrees}
                label="Elevation"
                max={90}
                min={-15}
                onValueChange={(elevation) =>
                  updateSceneParams({ sun: { ...sun, elevation } })
                }
                step={1}
                value={sun.elevation}
              />
              <ColorField
                label="Colour"
                onChange={(color) =>
                  updateSceneParams({ sun: { ...sun, color } })
                }
                value={sun.color}
              />
            </>
          )}
          <SliderField
            label="Intensity"
            max={8}
            min={0}
            onValueChange={(intensity) =>
              updateSceneParams({ sun: { ...sun, intensity } })
            }
            step={0.05}
            value={sun.intensity}
          />
        </Section>

        <Section title="Ambient" value="ambient">
          <ToggleField
            checked={ambient.matchSky}
            onCheckedChange={(matchSky) =>
              updateSceneParams({ ambient: { ...ambient, matchSky } })
            }
          >
            Match sky
          </ToggleField>
          {ambient.matchSky ? null : (
            <>
              <ColorField
                label="Sky"
                onChange={(skyColor) =>
                  updateSceneParams({ ambient: { ...ambient, skyColor } })
                }
                value={ambient.skyColor}
              />
              <ColorField
                label="Ground"
                onChange={(groundColor) =>
                  updateSceneParams({ ambient: { ...ambient, groundColor } })
                }
                value={ambient.groundColor}
              />
            </>
          )}
          <SliderField
            label="Intensity"
            max={4}
            min={0}
            onValueChange={(intensity) =>
              updateSceneParams({ ambient: { ...ambient, intensity } })
            }
            step={0.05}
            value={ambient.intensity}
          />
          <SliderField
            label="Sky lighting"
            max={3}
            min={0}
            onValueChange={(environmentIntensity) =>
              updateSceneParams({
                ambient: { ...ambient, environmentIntensity },
              })
            }
            step={0.05}
            value={ambient.environmentIntensity}
          />
        </Section>

        <Section title="Fog" value="fog">
          <ToggleField
            checked={fog.enabled}
            onCheckedChange={(enabled) =>
              updateSceneParams({ fog: { ...fog, enabled } })
            }
          >
            Enabled
          </ToggleField>
          <ToggleField
            checked={fog.matchSky}
            onCheckedChange={(matchSky) =>
              updateSceneParams({ fog: { ...fog, matchSky } })
            }
          >
            Match sky
          </ToggleField>
          {fog.matchSky ? null : (
            <ColorField
              label="Colour"
              onChange={(color) =>
                updateSceneParams({ fog: { ...fog, color } })
              }
              value={fog.color}
            />
          )}
          <SliderField
            format={units}
            label="Near"
            max={1000}
            min={0}
            onValueChange={(near) => updateSceneParams({ fog: { ...fog, near } })}
            step={5}
            value={fog.near}
          />
          <SliderField
            format={units}
            label="Far"
            max={3000}
            min={10}
            onValueChange={(far) => updateSceneParams({ fog: { ...fog, far } })}
            step={10}
            value={fog.far}
          />
        </Section>

        <Section title="Camera" value="camera">
          <SliderField
            format={degrees}
            label="Field of view"
            max={110}
            min={20}
            onValueChange={(fov) => updateSceneParams({ fov })}
            step={1}
            value={sceneParams.fov}
          />
        </Section>
      </SectionStack>
    </Widget>
  );
}
