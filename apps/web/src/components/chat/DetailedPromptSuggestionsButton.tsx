import type {
  DetailedPromptSuggestionCategory,
  DetailedPromptSuggestionItem,
} from "@t3tools/contracts/orchestrationV2";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { ArrowUpIcon, LightbulbIcon, PencilIcon, RefreshCwIcon } from "lucide-react";
import { useRef, useState } from "react";

import { detailedPromptSuggestionsGenerate } from "../../state/orchestration";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";

function categoryBadgeVariant(
  category: DetailedPromptSuggestionCategory,
): "info" | "success" | "warning" | "secondary" {
  switch (category) {
    case "explain":
      return "info";
    case "implement":
      return "success";
    case "verify":
      return "warning";
    case "refine":
      return "secondary";
  }
}

export function DetailedPromptSuggestionsButton(props: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  disabled?: boolean;
  readDraft: () => string;
  onInsertPrompt: (prompt: string) => void;
  onSendPrompt: (prompt: string) => void;
}) {
  const {
    environmentId,
    threadId,
    disabled = false,
    readDraft,
    onInsertPrompt,
    onSendPrompt,
  } = props;
  const gt = useGT();
  const generateSuggestions = useAtomCommand(detailedPromptSuggestionsGenerate);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<ReadonlyArray<DetailedPromptSuggestionItem>>([]);
  const [lastThreadId, setLastThreadId] = useState<ThreadId | null>(null);
  const requestSeqRef = useRef(0);

  const categoryLabel = (category: DetailedPromptSuggestionCategory): string => {
    switch (category) {
      case "explain":
        return gt`Explain`;
      case "implement":
        return gt`Implement`;
      case "verify":
        return gt`Verify`;
      case "refine":
        return gt`Refine`;
    }
  };

  const runGenerate = async () => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setLoading(true);
    setError(null);
    setLastThreadId(threadId);
    const draft = readDraft().trim();
    const result = await generateSuggestions({
      environmentId,
      input: {
        threadId,
        ...(draft.length > 0 ? { draft } : {}),
      },
    });
    if (requestSeqRef.current !== seq) return;
    setLoading(false);
    if (result._tag === "Failure") {
      setSuggestions([]);
      setError(gt`Could not generate detailed prompt suggestions.`);
      return;
    }
    if (result.value.error) {
      setSuggestions([]);
      setError(result.value.error);
      return;
    }
    setSuggestions(result.value.suggestions);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen && !loading) {
      const threadChanged = lastThreadId !== threadId;
      const hasDraft = readDraft().trim().length > 0;
      if (threadChanged || suggestions.length === 0 || hasDraft) {
        void runGenerate();
      }
    }
  };

  const handleInsert = (prompt: string) => {
    onInsertPrompt(prompt);
    setOpen(false);
  };

  const handleSend = (prompt: string) => {
    onSendPrompt(prompt);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <SharedTooltipTrigger
        label={gt`Detailed prompt ideas`}
        render={
          <PopoverTrigger
            render={
              <Button
                type="button"
                size="icon-sm-pill"
                variant="ghost"
                aria-label={gt`Detailed prompt ideas`}
                disabled={disabled}
                onPointerDown={(event) => event.preventDefault()}
              >
                {loading ? <Spinner aria-hidden size="xs" /> : <LightbulbIcon />}
              </Button>
            }
          />
        }
      />
      <PopoverPopup side="top" align="end" width="lg" padding="compact">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <LightbulbIcon className="size-3.5 text-muted-foreground" />
              <span>{gt`Detailed prompt ideas`}</span>
            </div>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={loading}
              onClick={() => void runGenerate()}
            >
              <RefreshCwIcon className="size-3" />
              <span>{gt`Regenerate`}</span>
            </Button>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-6 justify-center text-xs text-muted-foreground">
              <Spinner aria-hidden size="sm" tone="muted" />
              <span>{gt`Drafting detailed prompt ideas…`}</span>
            </div>
          ) : error ? (
            <div className="flex flex-col gap-2 rounded-md border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="break-words">{error}</p>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void runGenerate()}
                >
                  {gt`Try again`}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex max-h-96 flex-col gap-2 overflow-y-auto pr-0.5">
              {suggestions.map((item) => (
                <div
                  key={`${item.category}-${item.title}-${item.prompt.slice(0, 32)}`}
                  className="flex flex-col gap-2 rounded-md border border-border/70 bg-muted/25 p-2.5"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Badge size="sm" variant={categoryBadgeVariant(item.category)}>
                      {categoryLabel(item.category)}
                    </Badge>
                    <span className="truncate text-xs font-medium text-foreground">
                      {item.title}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                    {item.prompt}
                  </p>
                  <div className="flex items-center justify-end gap-1.5 pt-0.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => handleInsert(item.prompt)}
                    >
                      <PencilIcon className="size-3" />
                      <span>{gt`Edit`}</span>
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="default"
                      onClick={() => handleSend(item.prompt)}
                    >
                      <ArrowUpIcon className="size-3" />
                      <span>{gt`Send`}</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
