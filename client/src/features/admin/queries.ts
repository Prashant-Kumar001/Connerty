import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import type {
  AdminPost, AdminReport, AdminRole, AdminStats, AdminUser, AdminUserDetail, AuditEntry, ContentStatus,
  PageMeta, ReportAction, ReportStatus,
} from './types';

export interface Paged<T> { items: T[]; meta: PageMeta }

const clean = (params: Record<string, string | number | undefined>) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''));

async function getPaged<K extends string, T>(url: string, key: K, params: Record<string, string | number | undefined>): Promise<Paged<T>> {
  const { data, meta } = await api.get<Record<K, T[]>>(url, clean(params));
  return { items: data[key], meta: meta as unknown as PageMeta };
}

export const adminKeys = {
  stats: ['admin', 'stats'] as const,
  users: ['admin', 'users'] as const,
  user: (id: string) => ['admin', 'user', id] as const,
  posts: ['admin', 'posts'] as const,
  reports: ['admin', 'reports'] as const,
  audit: ['admin', 'audit'] as const,
};

export const useAdminStats = () =>
  useQuery({ queryKey: adminKeys.stats, queryFn: async () => (await api.get<AdminStats>('/admin/stats')).data, refetchInterval: 60_000 });

export interface UserFilters { page: number; search?: string; role?: string; status?: string }
export const useAdminUsers = (f: UserFilters) =>
  useQuery({ queryKey: [...adminKeys.users, f], queryFn: () => getPaged<'users', AdminUser>('/admin/users', 'users', { ...f, limit: 15 }), placeholderData: keepPreviousData });

export const useAdminUser = (id: string | null) =>
  useQuery({ queryKey: adminKeys.user(id ?? ''), enabled: id !== null, queryFn: async () => (await api.get<AdminUserDetail>(`/admin/users/${id}`)).data });

export type UserAction =
  | { kind: 'suspend'; reason: string; days?: number }
  | { kind: 'ban'; reason: string }
  | { kind: 'restore'; note?: string }
  | { kind: 'force-logout' }
  | { kind: 'reset-2fa' }
  | { kind: 'role'; role: AdminRole }
  | { kind: 'verified'; isVerified: boolean };

const SUCCESS: Record<UserAction['kind'], string> = {
  suspend: 'Account suspended', ban: 'Account banned', restore: 'Account restored', 'force-logout': 'Signed out of every device',
  'reset-2fa': 'Two-factor authentication removed', role: 'Role updated', verified: 'Verified badge updated',
};

export function useUserAction(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (a: UserAction) => {
      const base = `/admin/users/${userId}`;
      switch (a.kind) {
        case 'suspend': return api.post(`${base}/suspend`, { reason: a.reason, ...(a.days ? { days: a.days } : {}) });
        case 'ban': return api.post(`${base}/ban`, { reason: a.reason });
        case 'restore': return api.post(`${base}/restore`, a.note ? { note: a.note } : {});
        case 'force-logout': return api.post(`${base}/force-logout`);
        case 'reset-2fa': return api.post(`${base}/reset-2fa`);
        case 'role': return api.patch(base, { role: a.role });
        case 'verified': return api.patch(base, { isVerified: a.isVerified });
      }
    },
    onSuccess: (_r, a) => {
      toast.success(SUCCESS[a.kind]);
      void queryClient.invalidateQueries({ queryKey: adminKeys.user(userId) });
      void queryClient.invalidateQueries({ queryKey: adminKeys.users });
      void queryClient.invalidateQueries({ queryKey: adminKeys.stats });
      void queryClient.invalidateQueries({ queryKey: adminKeys.audit });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export interface PostFilters { page: number; search?: string; status?: string }
export const useAdminPosts = (f: PostFilters) =>
  useQuery({ queryKey: [...adminKeys.posts, f], queryFn: () => getPaged<'posts', AdminPost>('/admin/posts', 'posts', { ...f, limit: 15 }), placeholderData: keepPreviousData });

export function useSetPostStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: ContentStatus; reason?: string }) =>
      api.patch(`/admin/posts/${id}/status`, { status, ...(reason ? { reason } : {}) }),
    onSuccess: (_r, v) => {
      toast.success(v.status === 'active' ? 'Post restored' : v.status === 'hidden' ? 'Post hidden' : 'Post removed');
      void queryClient.invalidateQueries({ queryKey: adminKeys.posts });
      void queryClient.invalidateQueries({ queryKey: adminKeys.stats });
      void queryClient.invalidateQueries({ queryKey: adminKeys.audit });
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useHardDeletePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/admin/posts/${id}`),
    onSuccess: () => {
      toast.success('Post permanently deleted');
      void queryClient.invalidateQueries({ queryKey: adminKeys.posts });
      void queryClient.invalidateQueries({ queryKey: adminKeys.stats });
      void queryClient.invalidateQueries({ queryKey: adminKeys.audit });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export interface ReportFilters { page: number; status?: string; targetType?: string }
export const useAdminReports = (f: ReportFilters) =>
  useQuery({ queryKey: [...adminKeys.reports, f], queryFn: () => getPaged<'reports', AdminReport>('/admin/reports', 'reports', { ...f, status: f.status === 'all' ? undefined : f.status, limit: 15 }), placeholderData: keepPreviousData });

export function useResolveReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; status: ReportStatus; actionTaken?: ReportAction; resolutionNote?: string; suspendDays?: number }) =>
      api.patch(`/admin/reports/${id}`, clean(body)),
    onSuccess: (_r, v) => {
      toast.success(v.status === 'reviewing' ? 'Marked as reviewing' : v.status === 'dismissed' ? 'Report dismissed' : 'Report resolved');
      void queryClient.invalidateQueries({ queryKey: adminKeys.reports });
      void queryClient.invalidateQueries({ queryKey: adminKeys.stats });
      void queryClient.invalidateQueries({ queryKey: adminKeys.users });
      void queryClient.invalidateQueries({ queryKey: adminKeys.posts });
      void queryClient.invalidateQueries({ queryKey: adminKeys.audit });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export interface AuditFilters { page: number; action?: string }
export const useAuditLogs = (f: AuditFilters) =>
  useQuery({ queryKey: [...adminKeys.audit, f], queryFn: () => getPaged<'logs', AuditEntry>('/admin/audit-logs', 'logs', { ...f, limit: 25 }), placeholderData: keepPreviousData });
