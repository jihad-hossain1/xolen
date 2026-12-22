import { useCallback, useEffect, useState } from "react";
import useSWR, { preload } from "swr";
import type { SshWorkspaceData } from "../types/vfs";
import {
  clearStoredCloudToken,
  cloudFetchConfigs,
  cloudFetchMe,
  cloudForgotPassword,
  cloudLogin,
  cloudRegister,
  cloudSaveConfigs,
  CloudUnauthorizedError,
  getSshSyncApiBaseUrl,
  getStoredAutoSync,
  getStoredCloudToken,
  setStoredAutoSync,
  setStoredCloudToken,
  type CloudConfigResponse,
  type CloudUser,
} from "../lib/sshCloudApi";
import {
  mergeSshWorkspaces,
  type DuplicateIpPolicy,
  type MergeWorkspaceResult,
} from "../lib/sshSyncMerge";

export interface UseSshCloudSyncResult {
  apiConfigured: boolean;
  token: string | null;
  user: CloudUser | null;
  isAuthenticated: boolean;
  loadingSession: boolean;
  cloudConfig: CloudConfigResponse | undefined;
  loadingConfig: boolean;
  syncing: boolean;
  autoSync: boolean;
  setAutoSync: (enabled: boolean) => void;
  prefetchConfigs: () => void;
  login: (email: string, password: string) => Promise<CloudUser>;
  register: (name: string, email: string, password: string) => Promise<{ user: CloudUser | null; message?: string }>;
  forgotPassword: (email: string) => Promise<string>;
  logout: () => void;
  pullAndMerge: (
    localWorkspace: SshWorkspaceData,
    policy: DuplicateIpPolicy,
  ) => Promise<MergeWorkspaceResult>;
  pushToCloud: (workspace: SshWorkspaceData) => Promise<CloudConfigResponse>;
}

const fetchMeKey = ([, token]: readonly [string, string]) => cloudFetchMe(token);
const fetchConfigsKey = ([, token]: readonly [string, string]) =>
  cloudFetchConfigs(token);

export function useSshCloudSync(): UseSshCloudSyncResult {
  const apiConfigured = Boolean(getSshSyncApiBaseUrl());
  const [token, setToken] = useState<string | null>(() => getStoredCloudToken());
  const [autoSyncState, setAutoSyncState] = useState<boolean>(() =>
    getStoredAutoSync(),
  );
  const [syncing, setSyncing] = useState(false);

  // Validate & maintain client-side session via /api/auth/me (SWR)
  const {
    data: user,
    error: meError,
    isLoading: loadingSession,
    mutate: mutateMe,
  } = useSWR<CloudUser>(
    apiConfigured && token ? (["ssh-cloud-me", token] as const) : null,
    fetchMeKey,
    {
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  );

  // Clear expired/invalid token on 401 without touching local offline SSH data
  useEffect(() => {
    if (meError instanceof CloudUnauthorizedError) {
      clearStoredCloudToken();
      setToken(null);
    }
  }, [meError]);

  const isAuthenticated = Boolean(token && user);

  // Prefetch configs immediately once authenticated (SWR preload)
  const prefetchConfigs = useCallback(() => {
    if (!apiConfigured || !token) return;
    void preload(["ssh-cloud-configs", token] as const, fetchConfigsKey);
  }, [apiConfigured, token]);

  useEffect(() => {
    if (isAuthenticated && token) {
      void preload(["ssh-cloud-configs", token] as const, fetchConfigsKey);
    }
  }, [isAuthenticated, token]);

  // Cached & revalidated cloud SSH configs (SWR)
  const {
    data: cloudConfig,
    isLoading: loadingConfig,
    mutate: mutateConfigs,
  } = useSWR<CloudConfigResponse>(
    apiConfigured && isAuthenticated && token
      ? (["ssh-cloud-configs", token] as const)
      : null,
    fetchConfigsKey,
    {
      revalidateOnFocus: true,
      dedupingInterval: 10_000,
    },
  );

  const setAutoSync = useCallback((enabled: boolean) => {
    setAutoSyncState(enabled);
    setStoredAutoSync(enabled);
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<CloudUser> => {
      const res = await cloudLogin(email, password);
      if (!res.token) {
        throw new Error(res.message || "Login succeeded without an auth token.");
      }
      setStoredCloudToken(res.token);
      setToken(res.token);
      const resolvedUser = res.user ?? (await cloudFetchMe(res.token));
      await mutateMe(resolvedUser, { revalidate: false });
      void preload(["ssh-cloud-configs", res.token] as const, fetchConfigsKey);
      return resolvedUser;
    },
    [mutateMe],
  );

  const register = useCallback(
    async (
      name: string,
      email: string,
      password: string,
    ): Promise<{ user: CloudUser | null; message?: string }> => {
      const res = await cloudRegister(name, email, password);
      if (res.token) {
        setStoredCloudToken(res.token);
        setToken(res.token);
        const resolvedUser = res.user ?? (await cloudFetchMe(res.token));
        await mutateMe(resolvedUser, { revalidate: false });
        void preload(["ssh-cloud-configs", res.token] as const, fetchConfigsKey);
        return { user: resolvedUser, message: res.message };
      }
      return { user: res.user, message: res.message };
    },
    [mutateMe],
  );

  const forgotPassword = useCallback(async (email: string): Promise<string> => {
    return cloudForgotPassword(email);
  }, []);

  const logout = useCallback(() => {
    clearStoredCloudToken();
    setToken(null);
    void mutateMe(undefined, { revalidate: false });
    void mutateConfigs(undefined, { revalidate: false });
  }, [mutateMe, mutateConfigs]);

  const pullAndMerge = useCallback(
    async (
      localWorkspace: SshWorkspaceData,
      policy: DuplicateIpPolicy,
    ): Promise<MergeWorkspaceResult> => {
      if (!token) {
        throw new Error("Sign in first to pull cloud configurations.");
      }
      setSyncing(true);
      try {
        const fresh = await cloudFetchConfigs(token);
        await mutateConfigs(fresh, { revalidate: false });
        return mergeSshWorkspaces(localWorkspace, fresh.workspace, policy);
      } finally {
        setSyncing(false);
      }
    },
    [token, mutateConfigs],
  );

  const pushToCloud = useCallback(
    async (workspace: SshWorkspaceData): Promise<CloudConfigResponse> => {
      if (!token) {
        throw new Error("Sign in first to push configurations to cloud.");
      }
      setSyncing(true);
      try {
        const saved = await cloudSaveConfigs(token, workspace);
        await mutateConfigs(saved, { revalidate: false });
        return saved;
      } finally {
        setSyncing(false);
      }
    },
    [token, mutateConfigs],
  );

  return {
    apiConfigured,
    token,
    user: user ?? null,
    isAuthenticated,
    loadingSession,
    cloudConfig,
    loadingConfig,
    syncing,
    autoSync: autoSyncState,
    setAutoSync,
    prefetchConfigs,
    login,
    register,
    forgotPassword,
    logout,
    pullAndMerge,
    pushToCloud,
  };
}
