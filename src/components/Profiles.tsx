"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  Pencil,
  Trash2,
  User,
  X,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { profileInitial } from "@/lib/cash-profiles";
import type { CashProfile } from "@/types/ledger";

export interface ProfileControls {
  profiles: CashProfile[];
  activeProfileId: string | null;
  activeProfileName: string | null;
  usedProfileIds: ReadonlySet<string>;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (
    name: string,
    opts?: { select?: boolean }
  ) => CashProfile | null;
  onRenameProfile: (profileId: string, name: string) => boolean;
  onDeleteProfile: (profileId: string) => void;
}

const EMPTY_USED = new Set<string>();

const defaultProfileControls: ProfileControls = {
  profiles: [],
  activeProfileId: null,
  activeProfileName: null,
  usedProfileIds: EMPTY_USED,
  onSelectProfile: () => {},
  onCreateProfile: () => null,
  onRenameProfile: () => false,
  onDeleteProfile: () => {},
};

export const ProfileContext = React.createContext<ProfileControls>(
  defaultProfileControls
);

export function useProfileControls(): ProfileControls {
  return React.useContext(ProfileContext);
}

function ProfileAvatar({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground",
        className
      )}
    >
      {profileInitial(name)}
    </span>
  );
}

/**
 * Quiet `By: <Name> ▾` pill for the Cashbook composer and edit rows. One tap
 * overrides who the entry is attributed to for that entry only.
 */
export function ByProfilePill({
  valueId,
  onChange,
  allowUnassigned = false,
  compact = false,
  touch = false,
  className,
}: {
  valueId: string | null;
  onChange: (profileId: string | null) => void;
  allowUnassigned?: boolean;
  /** Composer variant: avatar-led, `By:`-free and width-capped to keep the meta row on one line. */
  compact?: boolean;
  /** Mobile composer tile: 44px target, full tile width and a clear "By ..." label. */
  touch?: boolean;
  className?: string;
}) {
  const { profiles } = useProfileControls();
  const [open, setOpen] = React.useState(false);
  const selected = profiles.find((profile) => profile.id === valueId);
  const displayName = selected?.name ?? (valueId ? valueId : "Unassigned");
  const triggerText = touch
    ? `By ${selected?.name ?? (valueId || "Person")}`
    : compact
      ? (selected?.name ?? (valueId || "Person"))
      : `By: ${displayName}`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Handled by ${displayName}`}
            className={cn(
              "inline-flex shrink-0 items-center rounded-full border border-border bg-card font-normal whitespace-nowrap text-body-ink transition-colors hover:border-primary/40 hover:text-foreground",
              touch
                ? "h-11 w-full min-w-0 justify-between gap-1 rounded-xl px-2.5 text-[13px]"
                : "h-6 gap-1 px-2 text-[11px]",
              compact && !touch && "px-1.5",
              className
            )}
          >
            {touch ? (
              <>
                <span className="truncate">{triggerText}</span>
                <ChevronDown
                  className="size-3.5 shrink-0 text-muted-foreground"
                  strokeWidth={1.6}
                />
              </>
            ) : compact ? (
              <>
                <User
                  aria-hidden="true"
                  className="size-3 shrink-0 text-muted-foreground"
                  strokeWidth={1.6}
                />
                <span className="max-w-[84px] truncate">{triggerText}</span>
                <ChevronDown
                  className="size-3 shrink-0 text-muted-foreground"
                  strokeWidth={1.6}
                />
              </>
            ) : (
              <>
                <span>{triggerText}</span>
                <ChevronDown
                  className="size-3 shrink-0 text-muted-foreground"
                  strokeWidth={1.6}
                />
              </>
            )}
          </button>
        }
      />
      <PopoverContent align="start" className="w-48 p-1.5">
        <PopoverHeader className="px-1.5 pb-1">
          <PopoverTitle className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Handled by
          </PopoverTitle>
        </PopoverHeader>
        <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
          {profiles.map((profile) => {
            const isSelected = profile.id === valueId;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => {
                  onChange(profile.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                  isSelected
                    ? "bg-primary-soft font-medium text-primary"
                    : "font-normal text-body-ink hover:bg-muted hover:text-foreground"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <ProfileAvatar name={profile.name} className="size-4 text-[9px]" />
                  <span className="truncate">{profile.name}</span>
                </span>
                {isSelected && (
                  <Check className="size-3.5 shrink-0" strokeWidth={1.8} />
                )}
              </button>
            );
          })}
          {allowUnassigned && (
            <>
              <Separator className="my-1" />
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                  !valueId
                    ? "bg-primary-soft font-medium text-primary"
                    : "font-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <span>Unassigned</span>
                {!valueId && (
                  <Check className="size-3.5 shrink-0" strokeWidth={1.8} />
                )}
              </button>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Sidebar / TopBar active-profile pill with switching + compact Manage
 * Profiles section (create, rename, remove unused profiles).
 */
export function ProfileMenu({ variant }: { variant: "sidebar" | "topbar" }) {
  const {
    profiles,
    activeProfileId,
    activeProfileName,
    usedProfileIds,
    onSelectProfile,
    onCreateProfile,
    onRenameProfile,
    onDeleteProfile,
  } = useProfileControls();
  const [open, setOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameValue, setRenameValue] = React.useState("");

  const displayName = activeProfileName ?? "Pick profile";
  const mobileLabel = activeProfileName
    ? `${profileInitial(activeProfileName)} · ${activeProfileName}`
    : "Pick profile";

  const startRename = (profile: CashProfile) => {
    setRenamingId(profile.id);
    setRenameValue(profile.name);
  };

  const commitRename = (profileId: string) => {
    if (onRenameProfile(profileId, renameValue)) {
      setRenamingId(null);
      setRenameValue("");
    }
  };

  const handleCreate = () => {
    const created = onCreateProfile(newName);
    if (created) {
      setNewName("");
    }
  };

  const trigger =
    variant === "sidebar" ? (
      <button
        type="button"
        aria-label={`Active on this device: ${displayName}. Switch or manage profiles`}
        className="flex w-full shrink-0 items-center justify-between gap-1.5 rounded-md border border-sidebar-border px-2 py-1.5 text-left text-[11px] leading-tight font-normal text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
      >
        <span className="truncate">
          Active on this device:{" "}
          <span className="font-medium text-sidebar-title">{displayName}</span>
        </span>
        <ChevronDown className="size-3 shrink-0 text-sidebar-muted" strokeWidth={1.6} />
      </button>
    ) : (
      <button
        type="button"
        aria-label={`Active profile: ${displayName}. Switch or manage profiles`}
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-warm md:hidden"
      >
        <span className="max-w-20 truncate">{mobileLabel}</span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.6} />
      </button>
    );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align={variant === "sidebar" ? "start" : "end"}
        side={variant === "sidebar" ? "top" : "bottom"}
        className="w-72 p-2.5"
      >
        <PopoverHeader className="px-1 pb-1.5">
          <PopoverTitle className="text-xs font-semibold text-foreground">
            Cashbook profiles
          </PopoverTitle>
        </PopoverHeader>

        <div className="flex flex-col gap-0.5">
          {profiles.map((profile) => {
            const isActive = profile.id === activeProfileId;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => {
                  onSelectProfile(profile.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                  isActive
                    ? "bg-primary-soft font-medium text-primary"
                    : "font-normal text-body-ink hover:bg-muted hover:text-foreground"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <ProfileAvatar name={profile.name} />
                  <span className="truncate">{profile.name}</span>
                </span>
                {isActive && (
                  <Check className="size-3.5 shrink-0" strokeWidth={1.8} />
                )}
              </button>
            );
          })}
        </div>

        <Separator className="my-2" />

        <div className="flex flex-col gap-1.5 px-1">
          <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
            Manage Profiles
          </span>

          {profiles.map((profile) => {
            const isRenaming = renamingId === profile.id;
            const isInUse = usedProfileIds.has(profile.id);
            const canRemove = profiles.length > 1 && !isInUse;

            if (isRenaming) {
              return (
                <div
                  key={profile.id}
                  className="flex items-center gap-1"
                >
                  <Input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitRename(profile.id);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setRenamingId(null);
                      }
                    }}
                    aria-label={`Rename ${profile.name}`}
                    className="h-7 min-w-0 flex-1 bg-card px-2 text-xs"
                    autoFocus
                  />
                  <button
                    type="button"
                    aria-label={`Save name for ${profile.name}`}
                    onClick={() => commitRename(profile.id)}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground"
                  >
                    <Check className="size-3.5" strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel rename"
                    onClick={() => setRenamingId(null)}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-3.5" strokeWidth={1.8} />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={profile.id}
                className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2 py-1"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <ProfileAvatar name={profile.name} className="size-4 text-[9px]" />
                  <span className="truncate text-xs text-foreground">
                    {profile.name}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`Rename ${profile.name}`}
                    title="Rename profile"
                    onClick={() => startRename(profile)}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Pencil className="size-3" strokeWidth={1.6} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${profile.name}`}
                    title={
                      isInUse
                        ? "In use by tagged entries — rename it instead"
                        : profiles.length <= 1
                          ? "At least one profile is required"
                          : "Remove profile"
                    }
                    disabled={!canRemove}
                    onClick={() => {
                      onDeleteProfile(profile.id);
                    }}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-expense-soft hover:text-expense disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                  >
                    <Trash2 className="size-3" strokeWidth={1.6} />
                  </button>
                </span>
              </div>
            );
          })}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreate();
            }}
            className="flex items-center gap-1 pt-0.5"
          >
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Add profile name"
              aria-label="New profile name"
              className="h-7 min-w-0 flex-1 bg-card px-2 text-xs"
            />
            <Button
              type="submit"
              size="xs"
              variant="outline"
              disabled={!newName.trim()}
              className="h-7 shrink-0 px-2 text-xs"
            >
              + Add
            </Button>
          </form>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Lightweight, non-blocking first-visit picker shown only on a device that has
 * never stored an active profile. A single pick persists for this device.
 */
export function FirstVisitProfilePicker() {
  const { profiles, onCreateProfile, onSelectProfile } = useProfileControls();
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState("");

  const handleAdd = () => {
    const created = onCreateProfile(name, { select: true });
    if (created) {
      setName("");
      setAdding(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Who is using this device?"
      className="no-print border-b border-primary-soft-border bg-primary-soft px-4 py-2.5 sm:px-6"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">
            Who is using this device?
          </p>
          <p className="text-[11px] text-muted-foreground">
            Stored on this device only — sets who new entries are filed under.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {profiles.map((profile) => (
            <button
              key={profile.id}
              type="button"
              onClick={() => onSelectProfile(profile.id)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-primary-soft-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
            >
              <ProfileAvatar name={profile.name} className="size-4 text-[9px]" />
              {profile.name}
            </button>
          ))}
          {adding ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAdd();
              }}
              className="flex items-center gap-1"
            >
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name"
                aria-label="New profile name"
                className="h-8 w-28 bg-card px-2 text-xs"
                autoFocus
              />
              <Button
                type="submit"
                size="sm"
                disabled={!name.trim()}
                className="h-8 px-2.5 text-xs"
              >
                Add
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Cancel add profile"
                onClick={() => {
                  setAdding(false);
                  setName("");
                }}
                className="h-8 w-8"
              >
                <X className="size-3.5" strokeWidth={1.6} />
              </Button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex h-8 shrink-0 items-center rounded-full border border-dashed border-primary-soft-border bg-card px-3 text-xs font-medium text-primary transition-colors hover:border-primary"
            >
              + Add
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
