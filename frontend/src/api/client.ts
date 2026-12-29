import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';
import { announceSave } from '@/lib/dataRefresh';
import { useAuthStore } from '@/stores/authStore';
import { notifications } from '@mantine/notifications';
import { logger } from '../lib/logger';

declare module 'axios' {
  interface AxiosRequestConfig { backgroundRefresh?: boolean; dataRevision?: number }
}

const api = axios.create({ baseURL: '/api' });
let dataRevision = 0;

// Share overlapping reads with the same account, query and timeout policy.
const reads = new Map<string, Promise<AxiosResponse>>();
const originalGet = api.get.bind(api);
api.get = ((url: string, config?: AxiosRequestConfig) => {
  const key = JSON.stringify([localStorage.getItem('token'), url, config?.params, dataRevision, config?.timeout]);
  const existing = reads.get(key);
  if (existing) return existing;
  const request = originalGet(url, config).finally(() => { reads.delete(key); });
  reads.set(key, request);
  return request;
}) as typeof api.get;

function sameSession(config?: { headers?: { Authorization?: unknown } }) {
  const auth = config?.headers?.Authorization;
  return !auth || auth === `Bearer ${localStorage.getItem('token')}`;
}

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token !== localStorage.getItem('token')) throw new axios.CanceledError('Account changed');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  config.dataRevision = dataRevision;
  return config;
}, error => { throw error; }, { synchronous: true });

function buildDevDetail(data: Record<string, unknown>): string {
  const parts: string[] = [];

  if (data.method && data.url) {
    parts.push(`${data.method} ${data.url}`);
  }

  // DB-specific info
  if (data.db_error) {
    parts.push(`\nDB: ${data.db_error_type || 'DatabaseError'}\n${data.db_error}`);
  }
  if (data.sql) {
    parts.push(`\nSQL: ${data.sql}`);
  }
  if (data.sql_params) {
    parts.push(`Params: ${data.sql_params}`);
  }

  // Validation errors
  if (data.validation_errors && Array.isArray(data.validation_errors)) {
    const errs = data.validation_errors.map((e: Record<string, unknown>) =>
      `  ${(e.loc as string[])?.join(' → ') || '?'}: ${e.msg}`
    ).join('\n');
    parts.push(`\nВалидация:\n${errs}`);
    if (data.body) parts.push(`Body: ${data.body}`);
  }

  // Traceback
  if (data.traceback && Array.isArray(data.traceback)) {
    parts.push(`\n${data.traceback.join('')}`);
  }

  return parts.join('\n');
}

api.interceptors.response.use(
  (res) => {
    if (!sameSession(res.config)) return Promise.reject(new axios.CanceledError('Account changed'));
    const method = res.config.method?.toLowerCase();
    if (method === 'get' && !res.config.url?.startsWith('/ai-tasks/') && res.config.dataRevision !== dataRevision) {
      return Promise.reject(new axios.CanceledError('Data changed during read'));
    }
    // AI job submission is not a save. Announce only when its job actually completes.
    const editable = /^\/(tasks|projects|goals|survey|feedback)(\/|$)/.test(res.config.url || '')
      || res.config.url?.startsWith('/integrations/mcp/tokens') || res.config.url === '/auth/me' || res.config.url === '/ai/brain-dump/save'
      || res.config.url === '/ai/smart-chat/execute-action';
    const queued = res.data?.task_id && res.config.url !== '/ai/smart-chat/execute-action';
    if ((editable && method && !['get', 'head', 'options'].includes(method) && !queued)
      || (/^\/ai-tasks\//.test(res.config.url || '') && res.data?.status === 'done')) {
      dataRevision++;
      announceSave();
    }
    return res;
  },
  (err) => {
    if (axios.isCancel(err) || !sameSession(err.config)) return Promise.reject(err);
    if (err.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
      return Promise.reject(err);
    }

    if (err.config?.backgroundRefresh) return Promise.reject(err);

    const data = err.response?.data;
    const status = err.response?.status || 'Network Error';

    // Handle AI rate limit (429) with a friendlier message
    if (err.response?.status === 429 && data?.detail?.ai_usage) {
      const detail = data.detail;
      notifications.show({
        title: 'Лимит AI-запросов исчерпан',
        message: detail.message || `Достигнут дневной лимит (${detail.ai_usage.limit}). Попробуйте завтра.`,
        color: 'orange',
        autoClose: 8000,
      });
      return Promise.reject(err);
    }

    const message = data?.error || data?.detail || err.message || 'Неизвестная ошибка';

    // Build detailed dev info from all available fields
    const hasDevInfo = data?.traceback || data?.db_error || data?.validation_errors;
    const detail = hasDevInfo ? buildDevDetail(data) : (data?.detail || '');

    logger.error(`API ${status}: ${message}`, {
      status,
      type: data?.type,
      url: err.config?.url,
      method: err.config?.method,
    });

    notifications.show({
      title: `Ошибка ${status}${data?.type ? ` (${data.type})` : ''}`,
      message: detail ? `${message}\n\n${detail}` : message,
      color: 'red',
      autoClose: detail ? 10000 : 5000,
      styles: detail ? { description: { whiteSpace: 'pre-wrap', fontSize: '11px', maxHeight: '400px', overflow: 'auto', fontFamily: 'monospace' } } : undefined,
    });

    return Promise.reject(err);
  }
);

export default api;

/**
 * Poll a background AI task until it completes.
 * All AI endpoints now return { task_id } immediately.
 * This helper polls GET /ai-tasks/{task_id} until status is "done" or "error".
 */
export async function pollAITask<T = unknown>(taskId: string, intervalMs = 2000): Promise<T> {
  const token = useAuthStore.getState().token;
  while (true) {
    if (token !== useAuthStore.getState().token || token !== localStorage.getItem('token')) {
      throw new axios.CanceledError('Account changed');
    }
    const { data } = await api.get(`/ai-tasks/${taskId}`);
    if (data.status === 'done') return data.result as T;
    if (data.status === 'error') throw new Error(data.error || 'AI task failed');
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/**
 * AI usage info returned alongside task_id from AI endpoints.
 */
export interface AIUsageInfo {
  used: number;
  limit: number;
  remaining: number;
  warning: boolean;
}

/**
 * Submit an AI request and poll for the result.
 * Wraps the pattern: POST → get task_id → poll until done.
 * Shows a warning notification when approaching the daily AI limit.
 */
export async function submitAndPoll<T = unknown>(
  requestFn: () => Promise<{ data: { task_id: string; ai_usage?: AIUsageInfo } }>,
  intervalMs = 2000,
): Promise<T> {
  const { data } = await requestFn();

  if (data.ai_usage?.warning) {
    const { remaining, limit } = data.ai_usage;
    notifications.show({
      title: 'AI-запросы заканчиваются',
      message: remaining > 0
        ? `Осталось ${remaining} из ${limit} запросов на сегодня.`
        : `Это был последний AI-запрос на сегодня (лимит: ${limit}).`,
      color: 'yellow',
      autoClose: 6000,
    });
  }

  return pollAITask<T>(data.task_id, intervalMs);
}

// Operation timing
export const getAvgDuration = (operationType: string) =>
  api.get<{ avg_duration_ms: number | null }>(`/ai-tasks/avg-duration/${encodeURIComponent(operationType)}`);

// Auth
export const sendCode = (email: string) => api.post('/auth/send-code', { email });
export const verifyCode = (email: string, code: string) => api.post('/auth/verify', { email, code });
export const googleAuth = (credential: string) => api.post('/auth/google', { credential });
export const getMe = () => api.get('/auth/me');
export const updateMe = (data: Record<string, unknown>) => api.patch('/auth/me', data);

// Tasks
export const getTasks = (params?: Record<string, unknown>) => api.get('/tasks', { params });
export const getTaskCounts = () => api.get('/tasks/counts');
export const createTask = (data: Record<string, unknown>) => api.post('/tasks', data);
export const updateTask = (id: string, data: Record<string, unknown>) => api.patch(`/tasks/${id}`, data);
export const deleteTask = (id: string) => api.delete(`/tasks/${id}`);

// Projects
export const getProjects = (params?: { include_deleted?: boolean }) => api.get('/projects', { params });
export const getProjectTaskCounts = () => api.get('/projects/task-counts');
export const createProject = (data: Record<string, unknown>) => api.post('/projects', data);
export const updateProject = (id: string, data: Record<string, unknown>) => api.patch(`/projects/${id}`, data);
export const deleteProject = (id: string) => api.delete(`/projects/${id}`);

// Goals
export const getGoals = () => api.get('/goals');
export const getGoalStats = () => api.get('/goals/stats');
export const createGoal = (data: Record<string, unknown>) => api.post('/goals', data);
export const updateGoal = (id: string, data: Record<string, unknown>) => api.patch(`/goals/${id}`, data);
export const deleteGoal = (id: string) => api.delete(`/goals/${id}`);

// Entity Links
export interface GoalLinkData {
  id: string;
  source_goal_id: string;
  target_goal_id: string;
  created_at: string;
}
export interface ProjectGoalLinkData {
  id: string;
  project_id: string;
  goal_id: string;
  created_at: string;
}
export interface ProjectLinkData {
  id: string;
  source_project_id: string;
  target_project_id: string;
  created_at: string;
}
export interface LinksData {
  goal_links: GoalLinkData[];
  project_goal_links: ProjectGoalLinkData[];
  project_links: ProjectLinkData[];
}
export const getLinks = () => api.get<LinksData>('/goals/links');
export const createLink = (data: { source_type: string; source_id: string; target_type: string; target_id: string }) =>
  api.post('/goals/links', data);
export const deleteLink = (id: string) => api.delete(`/goals/links/${id}`);

// Stats
export const getProductivity = (days?: number) => api.get('/stats/productivity', { params: { days } });
export const getDashboardToken = () => api.get('/stats/dashboard-token');
export const getDashboard = (token: string, days?: number) => api.get(`/stats/dashboard/${token}`, { params: days ? { days } : undefined });

// AI providers & usage
export const getAIProviders = () => api.get('/ai/providers');
export const getAIUsage = () => api.get<AIUsageInfo>('/ai/usage');
export const testAIConnection = () => api.post('/ai/test-connection');

// AI
export const aiChat = (message: string) => api.post('/ai/chat', { message });
export const aiProductivity = () => api.get('/ai/productivity-analysis');
export const aiRetrospective = () => api.get('/ai/retrospective');
export const aiOnboarding = (message: string) => api.post('/ai/onboarding', { message });
export const aiAnalysis = () => api.post('/ai/analysis');
export const aiBrainDump = (text: string) => api.post('/ai/brain-dump', { text });
export const aiBrainDumpSave = (items: Record<string, unknown>[]) => api.post('/ai/brain-dump/save', { items });
export const aiMorningPlan = () => api.post('/ai/morning-plan');
export const aiSmartChat = (message: string, history: Record<string, unknown>[] = []) =>
  api.post('/ai/smart-chat', { message, history });
export const aiExecuteAction = (action: Record<string, unknown>) =>
  api.post('/ai/smart-chat/execute-action', action);

// Weekly Survey
export const getSurveyStatus = () => api.get('/survey/status');
export const dismissSurvey = () => api.post('/survey/dismiss');
export interface GoalOutcome {
  goal: string;
  completed: boolean | null;
}
export const saveSurveyDraft = (data: {
  goal_outcomes?: GoalOutcome[];
  achievements?: string[];
  difficulties?: string[];
  improvements?: string[];
  weekly_goals?: string[];
}) => api.post('/survey/save-draft', data);
export const generateSurveyStep = (data: {
  step: number;
  goal_outcomes?: GoalOutcome[];
  achievements?: string[];
  difficulties?: string[];
  improvements?: string[];
}) => api.post('/survey/generate', data);
export const submitSurvey = (data: {
  goal_outcomes: GoalOutcome[];
  achievements: string[];
  difficulties: string[];
  improvements: string[];
  weekly_goals: string[];
}) => api.post('/survey/submit', data);
export const updateProfileFromSurvey = (data: {
  goal_outcomes: GoalOutcome[];
  achievements: string[];
  difficulties: string[];
  improvements: string[];
  weekly_goals: string[];
}) => api.post('/survey/update-profile', data);
export const getSurveyResults = () => api.get('/survey/results');
export const updateSurveyResult = (id: string, data: {
  goal_outcomes?: GoalOutcome[];
  achievements?: string[];
  difficulties?: string[];
  improvements?: string[];
  weekly_goals?: string[];
}) => api.patch(`/survey/results/${id}`, data);

// Feedback
export const createFeedback = (data: FormData) => api.post('/feedback', data, {
  headers: { 'Content-Type': 'multipart/form-data' },
});
export const getMyFeedback = () => api.get('/feedback');
export const getAdminFeedback = (status?: string) =>
  api.get('/feedback/admin', { params: status ? { status } : undefined });
export const updateAdminFeedback = (id: string, data: { status?: string; admin_response?: string }) =>
  api.patch(`/feedback/admin/${id}`, data);
export const feedbackUploadUrl = (screenshotPath: string) => {
  const token = localStorage.getItem('token');
  return `/api/feedback/uploads/${screenshotPath}?token=${encodeURIComponent(token || '')}`;
};
