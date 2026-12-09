import { useState } from "react";
import { msg } from "gt-react";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import { useAuth } from "@clerk/react";
import { Link } from "@tanstack/react-router";
import {
  AgentFeedbackMode,
  DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
  DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT,
  MAX_WORKFLOW_SKIPPED_RUNS_KEPT,
  type PromptSuggestionsVertexThinkingLevel,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";
import { ScopedSwitch } from "./ScopedSwitch";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useOptionalSettingsScope, useSettingsScope } from "./SettingsScopeContext";
import { firstManagedDenial, usePrimaryManagedPolicy } from "~/state/managedPolicy";
import { threadPopoutsSupported } from "~/threadPopoutStore";

/** Features still settling in. */
export function LabsSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="beta" title={gt`Beta`}>
        <BoringSidebarRow />
        <ThreadGroupsRow />
        {threadPopoutsSupported ? <ThreadPopoutWindowsRow /> : null}
        {/* Clerk is only mounted when this build has T3 Connect. */}
        {hasCloudPublicConfig() ? <GuestLinksRowWithSignIn /> : <GuestLinksRow />}
        <LinkedEnvironmentsRow />
        <WorkflowsRow />
        <WorkflowSkippedRunsRow />
        <PromptSuggestionsRow />
        <McpGatewayRow />
        <SimlockHostsRow />
        <FastWorktreeCheckoutRow />
        <AgentFeedbackRow />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function BoringSidebarRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("boring-sidebar")}
      devicePreference
      description={gt`Group sidebar threads into project folders. Pinned threads stay on top, and Snoozed and Settled stay below the folders.`}
      control={
        <Switch
          checked={settings.boringSidebarEnabled}
          onCheckedChange={(checked) => updateSettings({ boringSidebarEnabled: Boolean(checked) })}
          aria-label={gt`Boring sidebar (group by project)`}
        />
      }
    >
      {settings.boringSidebarEnabled ? (
        <div className="mt-2 mb-2 border-l-2 border-border/60 ps-3">
          <BoringSidebarMultilineRow />
        </div>
      ) : null}
    </SettingsRow>
  );
}

function ThreadGroupsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("thread-groups")}
      settingKeys={["threadGroupsEnabled"]}
      description={gt`Keep this machine's related threads together in the sidebar, with threads from other projects and machines. Its agents can read and change groups. Turn it on for each machine. While off, its threads keep their groups but nothing shows them.`}
      control={
        <ScopedSwitch
          settingKeys={["threadGroupsEnabled"]}
          checked={settings.threadGroupsEnabled}
          onCheckedChange={(checked) => updateSettings({ threadGroupsEnabled: Boolean(checked) })}
          aria-label={gt`Thread groups`}
        />
      }
    />
  );
}

function BoringSidebarMultilineRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("boring-sidebar-multiline")}
      devicePreference
      className="px-0 py-2 sm:px-0"
      description={gt`Show folder threads on two lines: the title, then the items you place on the sidebar thread card in Appearance.`}
      control={
        <Switch
          checked={settings.boringSidebarMultilineRows}
          onCheckedChange={(checked) =>
            updateSettings({ boringSidebarMultilineRows: Boolean(checked) })
          }
          aria-label={gt`Two-line folder rows`}
        />
      }
    />
  );
}

function ThreadPopoutWindowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("thread-popout-windows")}
      devicePreference
      description={gt`Right-click a thread to open it in its own window.`}
      control={
        <Switch
          checked={settings.threadPopoutWindowsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ threadPopoutWindowsEnabled: Boolean(checked) })
          }
          aria-label={gt`Thread pop-out windows`}
        />
      }
    />
  );
}

/** Signed out of T3 Connect, the row offers to sign in instead of its switch. */
function GuestLinksRowWithSignIn() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const { isSignedIn } = useAuth();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  // `isSignedIn` is undefined until Clerk loads.
  if (isSignedIn !== false) return <GuestLinksRow />;
  return (
    <SettingsRow
      {...searchableSetting("guest-links")}
      description={gt`Share a thread with a guest who watches it live in a browser and sends messages you approve. Sign in to T3 Connect to use guest links.`}
      control={
        <Button size="sm" variant="outline" onClick={openAuthPrompt}>
          <T>Sign in</T>
        </Button>
      }
    />
  );
}

function GuestLinksRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const messages = useMessages();
  const scope = useOptionalSettingsScope();
  const primaryPolicy = usePrimaryManagedPolicy();
  // Guests arrive through T3 Connect, so a policy that turns Connect off turns this off too.
  const connectDenial = firstManagedDenial(
    scope
      ? scope.connectedEnvironments.map((environment) => environment.serverConfig?.managedPolicy)
      : [primaryPolicy],
    (policy) => managedCapabilityDenial(policy, "connect", messages),
  );
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("guest-links")}
      settingKeys={["guestSharingEnabled"]}
      // Turning guest links off still works without T3 Connect.
      managed={settings.guestSharingEnabled ? undefined : connectDenial}
      description={
        <T>
          Share a thread with a guest who watches it live in a browser and sends messages you
          approve. Needs T3 Connect: sign in and link this machine in{" "}
          <Link to="/settings/access" className="underline underline-offset-2">
            Sharing & access
          </Link>
          . Turning it off stops every guest link.
        </T>
      }
      control={
        <ScopedSwitch
          settingKeys={["guestSharingEnabled"]}
          checked={settings.guestSharingEnabled}
          onCheckedChange={(checked) => updateSettings({ guestSharingEnabled: Boolean(checked) })}
          aria-label={gt`Guest links`}
        />
      }
    />
  );
}

function LinkedEnvironmentsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("linked-environments-beta")}
      settingKeys={["linkedEnvironmentsEnabled"]}
      description={
        <T>
          Let agents here work on your other machines, and theirs here. Turn it on for each machine,
          then link them in{" "}
          <Link to="/settings/connections" className="underline underline-offset-2">
            Connections
          </Link>
          . While off, nothing new starts over a link; running tasks finish.
        </T>
      }
      control={
        <ScopedSwitch
          settingKeys={["linkedEnvironmentsEnabled"]}
          checked={settings.linkedEnvironmentsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ linkedEnvironmentsEnabled: Boolean(checked) })
          }
          aria-label={gt`Linked environments`}
        />
      }
    />
  );
}

function WorkflowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("workflows-beta")}
      settingKeys={["workflowsEnabled"]}
      description={gt`Run multi-step workflows from files in the workflows folder of this server's T3 home. Open them from the command palette. While off, nothing in that folder runs; runs wait until it is on again.`}
      control={
        <ScopedSwitch
          settingKeys={["workflowsEnabled"]}
          checked={settings.workflowsEnabled}
          onCheckedChange={(checked) => updateSettings({ workflowsEnabled: Boolean(checked) })}
          aria-label={gt`Workflows`}
        />
      }
    />
  );
}

const NO_GROUPING: Intl.NumberFormatOptions = { useGrouping: false };

function WorkflowSkippedRunsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["workflowSkippedRunsKept"]);
  const gt = useGT();
  if (!settings.workflowsEnabled) return null;
  const kept = settings.workflowSkippedRunsKept;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("workflow-skipped-runs")}
      settingKeys={["workflowSkippedRunsKept"]}
      description={gt`How many skipped runs each workflow keeps in its history. Older skipped runs are deleted; runs that did something are always kept.`}
      resetAction={
        mixed || kept !== DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT ? (
          <SettingResetButton
            ariaLabel={gt`Reset skipped runs kept to default`}
            onClick={() =>
              updateSettings({ workflowSkippedRunsKept: DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT })
            }
          />
        ) : null
      }
      control={
        <div className="w-24">
          <NumberField
            value={mixed ? null : kept}
            min={0}
            max={MAX_WORKFLOW_SKIPPED_RUNS_KEPT}
            format={NO_GROUPING}
            size="sm"
            onValueCommitted={(value) => {
              if (value === null || !Number.isInteger(value) || (!mixed && value === kept)) return;
              updateSettings({ workflowSkippedRunsKept: value });
            }}
          >
            <NumberFieldGroup>
              <NumberFieldInput
                aria-label={gt`Skipped runs kept`}
                placeholder={mixed ? gt`Mixed` : undefined}
                onKeyDown={commitNumberFieldOnEnter}
              />
            </NumberFieldGroup>
          </NumberField>
        </div>
      }
    />
  );
}

const VERTEX_PROMPT_PRESET_VALUES = new Set<string>([
  DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-3-flash-preview",
]);

function PromptSuggestionsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const modelPresets = [
    {
      value: DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
      label: gt`Gemini 3.1 Flash-Lite (fastest)`,
    },
    { value: "gemini-4-hydrogen", label: gt`Gemini 4 Hydrogen (GCP Project, global)` },
    { value: "gemini-4-neon", label: gt`Gemini 4 Neon (GCP Project, global)` },
    { value: "gemini-3-flash-preview", label: gt`Gemini 3 Flash Preview` },
    { value: "__custom__", label: gt`Custom model…` },
  ] as const;
  const thinkingLevelOptions: ReadonlyArray<{
    readonly value: PromptSuggestionsVertexThinkingLevel;
    readonly label: string;
  }> = [
    { value: "auto", label: gt`Auto (Minimal on 3.1 Flash, Low on Gemini 4)` },
    { value: "minimal", label: gt`Minimal (Gemini 3 Flash only)` },
    { value: "low", label: gt`Low` },
    { value: "medium", label: gt`Medium` },
    { value: "high", label: gt`High` },
  ];
  const detailedModelPresets = [
    { value: "__same__", label: gt`Same as short suggestion` },
    ...modelPresets,
  ] as const;
  const vertex = settings.promptSuggestionsVertex;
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

  return (
    <>
      <SettingsRow
        serverScoped
        {...searchableSetting("prompt-suggestions-beta")}
        settingKeys={["promptSuggestionsEnabled"]}
        description={gt`Show a predicted next message in the empty composer after a Claude, Codex, or Antigravity (Gemini) turn. Tab uses it. Claude and Codex use an extra cached request on your plan (Codex 0.165+; Claude updates on restart). Antigravity uses your Vertex AI API key.`}
        control={
          <ScopedSwitch
            settingKeys={["promptSuggestionsEnabled"]}
            checked={settings.promptSuggestionsEnabled}
            onCheckedChange={(checked) =>
              updateSettings({ promptSuggestionsEnabled: Boolean(checked) })
            }
            aria-label={gt`Suggest next prompt`}
          />
        }
      />
      {settings.promptSuggestionsEnabled ? (
        <div className="space-y-3 border-t border-border/50 pt-3 pl-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-foreground">
              {gt`Antigravity / Gemini Vertex AI settings`}
            </div>
            <p className="text-xs text-muted-foreground">
              {gt`Optional if T3_VERTEX_API_KEY or VERTEX_API_KEY is set in the server environment. Leave Project empty for Express Mode (Gemini 3.1 Flash-Lite), or enter your GCP Project (with Location empty for global) to use Gemini 4 Hydrogen / Neon.`}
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
              <label
                className="text-xs text-muted-foreground"
                htmlFor="vertex-detailed-prompt-model"
              >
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
      ) : null}
    </>
  );
}

function McpGatewayRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("mcp-gateway-beta")}
      settingKeys={["mcpGatewayEnabled"]}
      description={gt`Agents reach HTTP MCP servers through T3 Code, which signs them in and keeps the sign-in out of the agent's config. Servers signed in elsewhere sign in again here. Open threads switch over when their agent restarts.`}
      control={
        <ScopedSwitch
          settingKeys={["mcpGatewayEnabled"]}
          checked={settings.mcpGatewayEnabled}
          onCheckedChange={(checked) => updateSettings({ mcpGatewayEnabled: Boolean(checked) })}
          aria-label={gt`MCP gateway`}
        />
      }
    />
  );
}

function SimlockHostsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("simlock-hosts")}
      settingKeys={["simlockDeviceHostsEnabled"]}
      description={
        <T>
          Let the Device panel lease simulators and emulators from your own{" "}
          <a
            href="https://incubator.callstack.com/simlock/"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Simlock
          </a>{" "}
          pool, added in{" "}
          <Link to="/settings/devices" className="underline underline-offset-2">
            Devices
          </Link>
          . An alpha that may change or break. T3 Code never installs Simlock.
        </T>
      }
      control={
        <ScopedSwitch
          settingKeys={["simlockDeviceHostsEnabled"]}
          checked={settings.simlockDeviceHostsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ simlockDeviceHostsEnabled: Boolean(checked) })
          }
          aria-label={gt`Simlock device hosts`}
        />
      }
    />
  );
}

/** Shows only when every machine in scope is a Mac, since only macOS servers honor it. */
function FastWorktreeCheckoutRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.fastWorktreeCheckout !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("worktree-fast-checkout")}
      settingKeys={["fastWorktreeCheckout"]}
      description={gt`On a Mac, clone new worktrees from a checkout cached in the T3 home folder instead of writing every file. Uses Git’s normal checkout when it can’t. Turning it off deletes the cache.`}
      control={
        <ScopedSwitch
          settingKeys={["fastWorktreeCheckout"]}
          checked={settings.fastWorktreeCheckout}
          onCheckedChange={(checked) => updateSettings({ fastWorktreeCheckout: Boolean(checked) })}
          aria-label={gt`Fast worktree checkout`}
        />
      }
    />
  );
}

/** Shows only when every machine in scope honors it; older servers drop the setting. */
const AGENT_FEEDBACK_MODES = AgentFeedbackMode.literals;
const AGENT_FEEDBACK_MODE_LABELS: Record<AgentFeedbackMode, string> = {
  off: msg("Off"),
  "on-request": msg("When I ask"),
  auto: msg("Automatic"),
};
const AGENT_FEEDBACK_MODE_DESCRIPTIONS: Record<AgentFeedbackMode, string> = {
  off: msg("Agents send no feedback to the T3 team."),
  "on-request": msg(
    "When you ask, agents show you a short report about T3 Code and send it to the T3 team if you approve.",
  ),
  auto: msg(
    "Agents also report T3 Code problems they hit on their own, such as a T3 tool that failed.",
  ),
};

function AgentFeedbackRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const m = useMessages();
  const mixed = useScopedSettingsMixed(["agentFeedback"]);
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) => environment.serverConfig?.environment.capabilities.agentFeedback !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("agent-feedback")}
      settingKeys={["agentFeedback"]}
      description={
        mixed
          ? gt`The selected machines use different agent feedback modes.`
          : m(AGENT_FEEDBACK_MODE_DESCRIPTIONS[settings.agentFeedback.mode])
      }
      control={
        <Select
          value={mixed ? null : settings.agentFeedback.mode}
          onValueChange={(mode) => {
            if (mode !== null) updateSettings({ agentFeedback: { mode } });
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-40" aria-label={gt`Agent feedback`}>
            <SelectValue>
              {(mode: AgentFeedbackMode | null) =>
                mode === null ? gt`Mixed` : m(AGENT_FEEDBACK_MODE_LABELS[mode])
              }
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {AGENT_FEEDBACK_MODES.map((mode) => (
              <SelectItem key={mode} hideIndicator value={mode}>
                {m(AGENT_FEEDBACK_MODE_LABELS[mode])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
