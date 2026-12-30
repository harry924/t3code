import { useState } from "react";
import {
  DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
  normalizeVertexPromptModel,
  VERTEX_HELIUM_MODEL,
  type PromptSuggestionsVertexThinkingLevel,
} from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const VERTEX_PROMPT_PRESET_VALUES = new Set<string>([
  DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
  VERTEX_HELIUM_MODEL,
  "gemini-4-neon",
  "gemini-3-flash-preview",
]);

/** Personal: Vertex AI options for Antigravity/Gemini next-prompt suggestions. */
export function PromptSuggestionsVertexSettings() {
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const modelPresets = [
    {
      value: DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
      label: gt`Gemini 3.1 Flash-Lite (fastest)`,
    },
    { value: VERTEX_HELIUM_MODEL, label: gt`Gemini Helium (GCP Project, global)` },
    { value: "gemini-4-neon", label: gt`Gemini 4 Neon (GCP Project, global)` },
    { value: "gemini-3-flash-preview", label: gt`Gemini 3 Flash Preview` },
    { value: "__custom__", label: gt`Custom model…` },
  ] as const;
  const thinkingLevelOptions: ReadonlyArray<{
    readonly value: PromptSuggestionsVertexThinkingLevel;
    readonly label: string;
  }> = [
    { value: "auto", label: gt`Auto (Minimal on 3.1 Flash, Low on Helium and Gemini 4)` },
    { value: "minimal", label: gt`Minimal (Gemini 3 Flash and Helium)` },
    { value: "low", label: gt`Low` },
    { value: "medium", label: gt`Medium` },
    { value: "high", label: gt`High` },
  ];
  const detailedModelPresets = [
    { value: "__same__", label: gt`Same as short suggestion` },
    ...modelPresets,
  ] as const;
  const saved = settings.promptSuggestionsVertex;
  const vertex = {
    ...saved,
    model: normalizeVertexPromptModel(saved.model),
    detailedModel: normalizeVertexPromptModel(saved.detailedModel),
  };
  const hasSavedApiKey = typeof vertex.apiKey === "string" ? vertex.apiKey.length > 0 : true;
  const effectiveModel = vertex.model || DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL;
  const isPresetModel = VERTEX_PROMPT_PRESET_VALUES.has(effectiveModel);
  const [customModelMode, setCustomModelMode] = useState(!isPresetModel);
  const isPresetDetailedModel =
    vertex.detailedModel === "" || VERTEX_PROMPT_PRESET_VALUES.has(vertex.detailedModel);
  const [customDetailedModelMode, setCustomDetailedModelMode] = useState(!isPresetDetailedModel);
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [modelDraft, setModelDraft] = useState(vertex.model);
  const [detailedModelDraft, setDetailedModelDraft] = useState(vertex.detailedModel);
  const [projectDraft, setProjectDraft] = useState(vertex.project);
  const [locationDraft, setLocationDraft] = useState(vertex.location);

  const selectedModelValue = customModelMode || !isPresetModel ? "__custom__" : effectiveModel;
  const selectedDetailedModelValue =
    customDetailedModelMode || !isPresetDetailedModel
      ? "__custom__"
      : vertex.detailedModel || "__same__";

  const saveApiKey = () => {
    const trimmed = apiKeyDraft.trim();
    if (!trimmed) return;
    updateSettings({ promptSuggestionsVertex: { apiKey: trimmed } });
    setApiKeyDraft("");
  };

  const commitField = (
    field: "model" | "detailedModel" | "project" | "location",
    value: string,
  ) => {
    const trimmed = value.trim();
    if (trimmed === vertex[field]) return;
    updateSettings({ promptSuggestionsVertex: { [field]: trimmed } });
  };

  if (!settings.promptSuggestionsEnabled) return null;
  return (
    <div className="space-y-3 border-t border-border/50 pt-3 pl-4">
      <div className="space-y-1">
        <div className="text-xs font-medium text-foreground">
          {gt`Antigravity / Gemini Vertex AI settings`}
        </div>
        <p className="text-xs text-muted-foreground">
          {gt`Optional if T3_VERTEX_API_KEY or VERTEX_API_KEY is set in the server environment. Leave Project empty for Express Mode (Gemini 3.1 Flash-Lite), or enter your GCP Project (with Location empty for global) to use Gemini Helium or Gemini 4 Neon.`}
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-xs text-muted-foreground" htmlFor="vertex-prompt-api-key">
            {gt`Vertex AI API key`}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="vertex-prompt-api-key"
              type="password"
              size="sm"
              value={apiKeyDraft}
              onChange={(event) => setApiKeyDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  saveApiKey();
                }
              }}
              placeholder={
                hasSavedApiKey
                  ? gt`Saved (enter a new key to replace)`
                  : gt`AQ.… or env T3_VERTEX_API_KEY`
              }
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={apiKeyDraft.trim().length === 0}
              onClick={saveApiKey}
            >
              {gt`Save`}
            </Button>
            {hasSavedApiKey ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => updateSettings({ promptSuggestionsVertex: { apiKey: "" } })}
              >
                {gt`Clear`}
              </Button>
            ) : null}
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="vertex-prompt-model">
            {gt`Short suggestion model`}
          </label>
          <Select
            value={selectedModelValue}
            onValueChange={(value) => {
              if (!value) return;
              if (value === "__custom__") {
                setCustomModelMode(true);
                return;
              }
              setCustomModelMode(false);
              setModelDraft(value === DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL ? "" : value);
              updateSettings({
                promptSuggestionsVertex: {
                  model: value === DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL ? "" : value,
                },
              });
            }}
          >
            <SelectTrigger id="vertex-prompt-model" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {modelPresets.map((preset) => (
                <SelectItem key={preset.value} value={preset.value}>
                  {preset.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {selectedModelValue === "__custom__" ? (
            <Input
              id="vertex-prompt-model-custom"
              size="sm"
              value={modelDraft}
              onChange={(event) => setModelDraft(event.target.value)}
              onBlur={() => commitField("model", modelDraft)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitField("model", modelDraft);
                }
              }}
              placeholder={gt`e.g. gemini-4-flash`}
            />
          ) : null}
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="vertex-prompt-thinking">
            {gt`Short suggestion thinking level`}
          </label>
          <Select
            value={vertex.thinkingLevel}
            onValueChange={(value) => {
              if (!value) return;
              updateSettings({
                promptSuggestionsVertex: {
                  thinkingLevel: value as PromptSuggestionsVertexThinkingLevel,
                },
              });
            }}
          >
            <SelectTrigger id="vertex-prompt-thinking" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {thinkingLevelOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="vertex-detailed-prompt-model">
            {gt`Detailed prompt ideas model`}
          </label>
          <Select
            value={selectedDetailedModelValue}
            onValueChange={(value) => {
              if (!value) return;
              if (value === "__custom__") {
                setCustomDetailedModelMode(true);
                return;
              }
              setCustomDetailedModelMode(false);
              const nextModel = value === "__same__" ? "" : value;
              setDetailedModelDraft(nextModel);
              updateSettings({
                promptSuggestionsVertex: {
                  detailedModel: nextModel,
                },
              });
            }}
          >
            <SelectTrigger id="vertex-detailed-prompt-model" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {detailedModelPresets.map((preset) => (
                <SelectItem key={preset.value} value={preset.value}>
                  {preset.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {selectedDetailedModelValue === "__custom__" ? (
            <Input
              id="vertex-detailed-prompt-model-custom"
              size="sm"
              value={detailedModelDraft}
              onChange={(event) => setDetailedModelDraft(event.target.value)}
              onBlur={() => commitField("detailedModel", detailedModelDraft)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitField("detailedModel", detailedModelDraft);
                }
              }}
              placeholder={gt`e.g. gemini-4-neon`}
            />
          ) : null}
        </div>
        <div className="space-y-1">
          <label
            className="text-xs text-muted-foreground"
            htmlFor="vertex-detailed-prompt-thinking"
          >
            {gt`Detailed prompt ideas thinking level`}
          </label>
          <Select
            value={vertex.detailedThinkingLevel}
            onValueChange={(value) => {
              if (!value) return;
              updateSettings({
                promptSuggestionsVertex: {
                  detailedThinkingLevel: value as PromptSuggestionsVertexThinkingLevel,
                },
              });
            }}
          >
            <SelectTrigger id="vertex-detailed-prompt-thinking" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {thinkingLevelOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="vertex-prompt-project">
            {gt`GCP Project (optional)`}
          </label>
          <Input
            id="vertex-prompt-project"
            size="sm"
            value={projectDraft}
            onChange={(event) => setProjectDraft(event.target.value)}
            onBlur={() => commitField("project", projectDraft)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitField("project", projectDraft);
              }
            }}
            placeholder={gt`Express Mode (empty)`}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="vertex-prompt-location">
            {gt`GCP Location (optional)`}
          </label>
          <Input
            id="vertex-prompt-location"
            size="sm"
            value={locationDraft}
            onChange={(event) => setLocationDraft(event.target.value)}
            onBlur={() => commitField("location", locationDraft)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitField("location", locationDraft);
              }
            }}
            placeholder={gt`global (default)`}
          />
        </div>
      </div>
    </div>
  );
}
