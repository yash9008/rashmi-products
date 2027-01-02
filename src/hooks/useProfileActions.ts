"use client";

import * as React from "react";
import { toast } from "sonner";
import type { ProfileControls } from "@/components/Profiles";
import {
  collectUsedProfileIds,
  createProfile,
  normalizeProfiles,
  writeActiveProfileId,
} from "@/lib/cash-profiles";
import { createSyncOp } from "@/lib/sync-client";
import type { CommitMutationFn } from "@/hooks/ledger-helpers";
import type { CashProfile, LedgerStore } from "@/types/ledger";

export interface UseProfileActionsParams {
  storeRef: React.RefObject<LedgerStore>;
  commitMutation: CommitMutationFn;
  profiles: CashProfile[];
  effectiveActiveProfileId: string | null;
  activeProfileName: string | null;
  usedProfileIds: Set<string>;
  setActiveProfileId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useProfileActions({
  storeRef,
  commitMutation,
  profiles,
  effectiveActiveProfileId,
  activeProfileName,
  usedProfileIds,
  setActiveProfileId,
}: UseProfileActionsParams) {
  const persistProfiles = React.useCallback(
    (nextProfiles: CashProfile[]) => {
      const normalized = normalizeProfiles(nextProfiles);
      commitMutation(
        (prev) => ({ ...prev, profiles: normalized }),
        [createSyncOp("update_settings", { profiles: normalized })]
      );
      return normalized;
    },
    [commitMutation]
  );

  const handleSelectProfile = React.useCallback(
    (profileId: string) => {
      const current = normalizeProfiles(storeRef.current.profiles);
      if (!current.some((profile) => profile.id === profileId)) return;
      setActiveProfileId(profileId);
      writeActiveProfileId(profileId);
    },
    [setActiveProfileId, storeRef]
  );

  const handleCreateProfile = React.useCallback(
    (name: string, opts?: { select?: boolean }): CashProfile | null => {
      const current = normalizeProfiles(storeRef.current.profiles);
      if (!name.trim()) {
        toast.error("Enter a profile name");
        return null;
      }
      const created = createProfile(name, current);
      if (!created) {
        toast.error("A profile with that name already exists");
        return null;
      }
      persistProfiles([...current, created]);
      if (opts?.select) {
        setActiveProfileId(created.id);
        writeActiveProfileId(created.id);
      }
      toast.success(`Profile added · ${created.name}`);
      return created;
    },
    [persistProfiles, setActiveProfileId, storeRef]
  );

  const handleRenameProfile = React.useCallback(
    (profileId: string, name: string): boolean => {
      const current = normalizeProfiles(storeRef.current.profiles);
      const trimmed = name.trim();
      if (!trimmed) {
        toast.error("Enter a profile name");
        return false;
      }
      if (!current.some((profile) => profile.id === profileId)) return false;
      if (
        current.some(
          (profile) =>
            profile.id !== profileId &&
            profile.name.trim().toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        toast.error("A profile with that name already exists");
        return false;
      }
      const target = current.find((profile) => profile.id === profileId);
      if (target && target.name === trimmed) return true;
      persistProfiles(
        current.map((profile) =>
          profile.id === profileId ? { ...profile, name: trimmed } : profile
        )
      );
      return true;
    },
    [persistProfiles, storeRef]
  );

  const handleDeleteProfile = React.useCallback(
    (profileId: string) => {
      const current = normalizeProfiles(storeRef.current.profiles);
      if (current.length <= 1) return;
      const inUse = collectUsedProfileIds(storeRef.current.days).has(profileId);
      if (inUse) {
        toast.error("Profile is in use by tagged entries — rename it instead");
        return;
      }
      const removed = current.find((profile) => profile.id === profileId);
      if (!removed) return;
      const next = current.filter((profile) => profile.id !== profileId);
      persistProfiles(next);
      if (effectiveActiveProfileId === profileId && next.length > 0) {
        setActiveProfileId(next[0].id);
        writeActiveProfileId(next[0].id);
      }
      toast(`Removed ${removed.name}`);
    },
    [effectiveActiveProfileId, persistProfiles, setActiveProfileId, storeRef]
  );

  const profileControls = React.useMemo<ProfileControls>(
    () => ({
      profiles,
      activeProfileId: effectiveActiveProfileId,
      activeProfileName,
      usedProfileIds,
      onSelectProfile: handleSelectProfile,
      onCreateProfile: handleCreateProfile,
      onRenameProfile: handleRenameProfile,
      onDeleteProfile: handleDeleteProfile,
    }),
    [
      profiles,
      effectiveActiveProfileId,
      activeProfileName,
      usedProfileIds,
      handleSelectProfile,
      handleCreateProfile,
      handleRenameProfile,
      handleDeleteProfile,
    ]
  );

  return {
    profileControls,
    persistProfiles,
    handleSelectProfile,
    handleCreateProfile,
    handleRenameProfile,
    handleDeleteProfile,
  };
}
