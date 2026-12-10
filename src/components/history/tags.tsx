// Tags in History (DESIGN.md, Tags): managed behind Settings' Tags row,
// attached to a Session in Edit and Add, shown on its row.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  createTag,
  deleteTag,
  liveTags,
  renameTag,
  storedTagIds,
  TAG_MAX,
  type Tag,
  type TagProblem,
} from "@/lib/session/tags";
import { loadTags, removeTag, RETRY_MS, saveTag, untilWritten } from "@/lib/store/tag-store";
import { HISTORY_CHANGED } from "@/lib/sync/client";
import type { TimerController } from "@/components/timer/timer-controller";

const PROBLEMS: Record<TagProblem, string> = {
  empty: "A tag needs a name.",
  taken: "There’s already a tag with that name.",
};

export interface TagsApi {
  /** Every tag stored, deleted ones included. */
  tags: readonly Tag[];
  /** Makes a tag. Returns it, or the problem to show. */
  create(text: string): { tag: Tag } | { problem: string };
  /**
   * Renames a tag. Returns the problem to show, or null. A name another
   * window took meanwhile is refused only when the rename is written: that
   * problem comes later, through `onRefused`.
   */
  rename(id: string, text: string, onRefused?: (problem: string) => void): string | null;
  /** Deletes a tag and takes it off every Session. */
  remove(id: string): void;
  /** Chosen tag ids as shown: a refused new tag shows as the tag stored under its name. */
  shown(ids: readonly string[]): string[];
  /**
   * Once every tag change so far is written: the tags as stored, and `ids`
   * as stored, for a Session's tags to be saved against.
   */
  settled(ids: readonly string[]): Promise<{ tags: readonly Tag[]; ids: string[] }>;
}

/**
 * The tags in the local store, read when History opens and again when the
 * app comes back into view, as another window may have changed them. A
 * change shows at once; changes are written one at a time, in order, each
 * retried until it lands, and read back once the last is written. A read that lands while a change is still to
 * be written, or after a change it began before, is dropped: it can't take
 * that change back off screen.
 */
export function useTags(controller: TimerController): TagsApi {
  const [tags, setTags] = useState<readonly Tag[]>([]);
  // New tags not stored because another window had already stored the name: id → name.
  const refusedIds = useRef(new Map<string, string>());
  const [refused, setRefused] = useState<ReadonlyMap<string, string>>(new Map());
  const writes = useRef(0);
  const pending = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const load = useCallback(() => {
    const before = writes.current;
    return loadTags(controller.store).then(
      (stored) => {
        if (writes.current === before && pending.current === 0) setTags(stored);
      },
      (error) => console.error("Couldn't read the tags", error),
    );
  }, [controller]);

  useEffect(() => {
    void load();
    const onShow = () => {
      if (document.visibilityState === "visible") void load();
    };
    // Another device's change, taken by sync.
    const synced = () => void load();
    window.addEventListener("focus", onShow);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener(HISTORY_CHANGED, synced);
    return () => {
      window.removeEventListener("focus", onShow);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener(HISTORY_CHANGED, synced);
    };
  }, [load]);

  /** Shows `tag` at once, then runs `run` after every earlier change, and reads back. */
  const change = (tag: Tag, run: () => Promise<unknown>) => {
    writes.current += 1;
    pending.current += 1;
    setTags((all) => [...all.filter((other) => other.id !== tag.id), tag]);
    // A write that fails is tried again until it lands; until then the
    // change stays on screen, as no read is shown while one is pending.
    queue.current = queue.current
      .then(() => untilWritten(run))
      .then(() => {
        pending.current -= 1;
        return load();
      });
  };
  // A name another window took meanwhile isn't written: the read-back then
  // shows the tag stored under it. A new tag chosen in Edit or Add becomes
  // that one; a rename keeps the old name and says why.
  const write = (tag: Tag, onRefused: () => void) =>
    change(tag, async () => {
      if (!(await saveTag(controller.store, tag))) onRefused();
    });

  return {
    tags,
    create(text) {
      const made = createTag(tags, crypto.randomUUID(), text, controller.time());
      if ("problem" in made) return { problem: PROBLEMS[made.problem] };
      write(made.tag, () => {
        refusedIds.current.set(made.tag.id, made.tag.name);
        setRefused(new Map(refusedIds.current));
      });
      return made;
    },
    rename(id, text, onRefused) {
      const renamed = renameTag(tags, id, text, controller.time());
      if ("problem" in renamed) return PROBLEMS[renamed.problem];
      if (renamed.tag) write(renamed.tag, () => onRefused?.(PROBLEMS.taken));
      return null;
    },
    remove(id) {
      const now = controller.time();
      const tombstone = deleteTag(tags, id, now);
      if (!tombstone) return;
      change(tombstone, async () => {
        // An edit to a Session's tags still on its way lands first, so the
        // tag comes off it too rather than coming back with it.
        await controller.flushed();
        await removeTag(controller.store, id, now);
        // The Sessions changed under the timer: it reads them again.
        await controller.reload();
      });
    },
    shown: (ids) => storedTagIds(ids, tags, refused),
    async settled(ids) {
      await queue.current;
      // Read until it reads: a Save waits on it, and a failed read mustn't drop the tags.
      let stored: Tag[] | null = null;
      while (!stored) {
        try {
          stored = await loadTags(controller.store);
        } catch (error) {
          console.error("Couldn't read the tags; trying again", error);
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
      }
      return { tags: stored, ids: storedTagIds(ids, stored, refusedIds.current) };
    },
  };
}

const card = "rounded-2xl bg-surface px-4";
const field = "timer-field h-12 min-w-0 flex-1 rounded-[14px] bg-surface px-4 text-base placeholder:text-muted";
const smallButton = "flex h-12 flex-none items-center rounded-[14px] bg-ink px-4 text-base font-semibold text-on-ink";

/** Settings → Tags: make, rename and delete tags. */
export function TagsView({ api }: { api: TagsApi }) {
  const [problem, setProblem] = useState<string | null>(null);
  const live = liveTags(api.tags);
  return (
    <>
      <NewTag api={api} onProblem={setProblem} />
      <p role="alert" className="mt-2 min-h-6 text-[14.5px] text-focus-ink">
        {problem}
      </p>
      {live.length === 0 ? (
        <p className="mt-1 text-base text-muted">No tags yet.</p>
      ) : (
        <ul className={`settings-group mt-1 ${card}`} aria-label="Tags">
          {live.map((tag) => (
            <TagRow key={tag.id} tag={tag} api={api} onProblem={setProblem} />
          ))}
        </ul>
      )}
    </>
  );
}

/** A field and Add: Return adds too. */
function NewTag({
  api,
  onProblem,
  onMade,
  onCancel,
  autoFocus = false,
}: {
  api: TagsApi;
  onProblem: (problem: string | null) => void;
  onMade?: (tag: Tag) => void;
  /** Offers Cancel, and Escape, to close the field without a tag. */
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const add = () => {
    const made = api.create(text);
    if ("problem" in made) {
      onProblem(made.problem);
      return;
    }
    onProblem(null);
    setText("");
    onMade?.(made.tag);
  };
  return (
    <div className="mt-1 flex gap-2">
      <input
        className={field}
        aria-label="New tag"
        placeholder="New tag"
        autoComplete="off"
        enterKeyHint="done"
        // Opened by the person, on the spot they tapped: never on load.
        autoFocus={autoFocus}
        maxLength={TAG_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add();
          }
          if (event.key === "Escape" && onCancel) {
            // Escape closes the field; it doesn't close History.
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <button type="button" className={smallButton} onClick={add}>
        Add
      </button>
      {onCancel && (
        <button type="button" className="h-12 flex-none px-1 text-base font-medium text-muted" onClick={onCancel}>
          Cancel
        </button>
      )}
    </div>
  );
}

/** A tag: its name, with Rename and Delete. Delete asks first. */
function TagRow({ tag, api, onProblem }: { tag: Tag; api: TagsApi; onProblem: (problem: string | null) => void }) {
  const [mode, setMode] = useState<"show" | "rename" | "delete">("show");
  const [typed, setTyped] = useState(tag.name);

  if (mode === "delete") {
    return (
      <li className="flex min-h-14 flex-col justify-center py-1.5 text-base">
        <span className="break-words">
          Delete “{tag.name}”? <span className="text-muted">It comes off every Session.</span>
        </span>
        <span className="-ml-2 flex">
          <button type="button" className="h-11 px-2 font-semibold" onClick={() => api.remove(tag.id)}>
            Delete
          </button>
          <button type="button" className="h-11 px-2 font-medium text-muted" onClick={() => setMode("show")}>
            Cancel
          </button>
        </span>
      </li>
    );
  }
  if (mode === "rename") {
    const save = () => {
      const problem = api.rename(tag.id, typed, onProblem);
      onProblem(problem);
      if (!problem) setMode("show");
    };
    const cancel = () => {
      onProblem(null);
      setMode("show");
    };
    return (
      <li className="flex gap-2 py-2">
        <input
          className={field}
          aria-label={`Rename ${tag.name}`}
          autoComplete="off"
          enterKeyHint="done"
          // Opened by Rename, where the person tapped: never on load.
          autoFocus
          maxLength={TAG_MAX}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              save();
            }
            if (event.key === "Escape") {
              // Escape cancels the rename; it doesn't close History.
              event.preventDefault();
              event.stopPropagation();
              cancel();
            }
          }}
        />
        <button type="button" className={smallButton} onClick={save}>
          Save
        </button>
      </li>
    );
  }
  const icon = "flex size-11 flex-none items-center justify-center rounded-[14px] text-muted";
  return (
    <li className="flex min-h-14 items-center gap-1">
      <span className="mr-auto min-w-0 py-2 text-base break-words">{tag.name}</span>
      <button
        type="button"
        className={icon}
        aria-label={`Rename ${tag.name}`}
        onClick={() => {
          setTyped(tag.name);
          setMode("rename");
        }}
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
        </svg>
      </button>
      <button type="button" className={icon} aria-label={`Delete ${tag.name}`} onClick={() => setMode("delete")}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
        </svg>
      </button>
    </li>
  );
}

/**
 * The tags to choose for a Session in Edit or Add: each a toggle, chosen in
 * `ink`, and "New tag" to make one on the spot, chosen at once.
 */
export function TagPicker({
  api,
  chosen,
  onChange,
}: {
  api: TagsApi;
  chosen: readonly string[];
  onChange: (tagIds: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = liveTags(api.tags);
  const shown = api.shown(chosen);
  const toggle = (id: string, on: boolean) =>
    onChange(on ? [...shown.filter((other) => other !== id), id] : shown.filter((other) => other !== id));
  return (
    <fieldset className="mt-5">
      <legend className="text-[14.5px] font-medium">Tags</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {live.map((tag) => (
          <Chip key={tag.id}>
            <input
              type="checkbox"
              className="sr-only"
              checked={shown.includes(tag.id)}
              onChange={(event) => toggle(tag.id, event.target.checked)}
            />
            {tag.name}
          </Chip>
        ))}
        {!adding && (
          <button
            type="button"
            className="settings-choice flex h-11 items-center gap-1 rounded-full px-3.5 text-[15px] font-medium"
            onClick={() => setAdding(true)}
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            New tag
          </button>
        )}
      </div>
      {adding && (
        <>
          <NewTag
            api={api}
            autoFocus
            onProblem={setProblem}
            onMade={(tag) => {
              onChange([...chosen, tag.id]);
              setAdding(false);
            }}
            onCancel={() => {
              setProblem(null);
              setAdding(false);
            }}
          />
          <p role="alert" className="mt-2 min-h-6 text-[14.5px] text-focus-ink">
            {problem}
          </p>
        </>
      )}
    </fieldset>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <label className="settings-choice relative flex h-11 max-w-full cursor-pointer items-center rounded-full px-3.5 text-[15px] font-medium">
      <span className="truncate">{children}</span>
    </label>
  );
}

/** A Session's tags on its row: small labels on `surface`. */
export function TagLabels({ tags }: { tags: readonly Tag[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {tags.map((tag) => (
        <span key={tag.id} className="history-tag rounded-md bg-surface px-1.5 py-px text-[13px] break-words">
          {tag.name}
        </span>
      ))}
    </span>
  );
}
