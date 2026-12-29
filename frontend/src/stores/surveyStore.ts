import { create } from 'zustand';
import {
  getSurveyStatus,
  dismissSurvey,
  saveSurveyDraft,
  generateSurveyStep,
  submitSurvey,
  updateProfileFromSurvey,
  getSurveyResults,
  updateSurveyResult,
  submitAndPoll,
  GoalOutcome,
} from '@/api/client';
import { useAITaskStore } from './aiTaskStore';

export type { GoalOutcome };

export interface SurveyResult {
  id: string;
  week_start: string;
  goal_outcomes: GoalOutcome[] | null;
  achievements: string[] | null;
  difficulties: string[] | null;
  improvements: string[] | null;
  weekly_goals: string[] | null;
  dismissed: boolean;
  completed: boolean;
  created_at: string;
}

/**
 * Tracks what data looked like when AI last generated for a step.
 * Used to decide if re-generation is needed when navigating forward.
 */
interface GenerationSnapshot {
  /** Data snapshot of dependencies when AI generated */
  deps: string;
  /** Whether generation was performed */
  done: boolean;
}

interface SurveyState {
  // Wizard state
  shouldShow: boolean;
  statusSnapshot: string | null;
  serverChanged: boolean;
  alreadyCompleted: boolean;
  wizardOpen: boolean;
  currentStep: number; // 1-5: 1=goal outcomes, 2=achievements, 3=difficulties, 4=improvements, 5=weekly goals
  loading: boolean;
  generating: boolean;

  // Step 1 data: goal outcomes
  previousWeekGoals: string[]; // goals from previous week (read-only list)
  goalOutcomes: GoalOutcome[]; // user's marks on previous goals
  noGoalsMessage: string | null; // message when previous survey exists but has no goals

  // Step 2-5 data (editable by user)
  achievements: string[];
  difficulties: string[];
  improvements: string[];
  weeklyGoals: string[];

  // Generation tracking per step
  genSnapshots: Record<number, GenerationSnapshot>;

  // Items dismissed/deleted by user per step (so AI doesn't re-add them)
  dismissedItems: Record<number, Set<string>>;

  // Results
  results: SurveyResult[];

  // Actions
  checkStatus: () => Promise<void>;
  openWizard: (forceReopen?: boolean) => void;
  closeWizard: () => void;
  dismiss: () => Promise<void>;
  generateForStep: (step: number, force?: boolean) => Promise<void>;
  setStepData: (step: number, data: string[]) => void;
  setGoalOutcome: (index: number, completed: boolean | null) => void;
  goToStep: (step: number) => void;
  nextStep: () => Promise<void>;
  prevStep: () => void;
  submit: () => Promise<void>;
  fetchResults: () => Promise<void>;
  updateResult: (id: string, data: {
    goal_outcomes?: GoalOutcome[];
    achievements?: string[];
    difficulties?: string[];
    improvements?: string[];
    weekly_goals?: string[];
  }) => Promise<void>;
}

/** Build a string key representing the dependencies for AI generation of a step */
function depsKey(state: SurveyState, step: number): string {
  if (step === 2) return JSON.stringify([state.goalOutcomes]);
  if (step === 4) return JSON.stringify([state.goalOutcomes, state.achievements, state.difficulties]);
  if (step === 5) return JSON.stringify([state.goalOutcomes, state.achievements, state.difficulties, state.improvements]);
  return '';
}

export const useSurveyStore = create<SurveyState>((set, get) => ({
  shouldShow: false,
  statusSnapshot: null,
  serverChanged: false,
  alreadyCompleted: false,
  wizardOpen: false,
  currentStep: 1,
  loading: false,
  generating: false,
  previousWeekGoals: [],
  goalOutcomes: [],
  noGoalsMessage: null,
  achievements: [],
  difficulties: [],
  improvements: [],
  weeklyGoals: [],
  genSnapshots: {},
  dismissedItems: {},
  results: [],

  checkStatus: async () => {
    try {
      const { data } = await getSurveyStatus();
      set({ statusSnapshot: JSON.stringify(data) });
      if (get().wizardOpen || get().achievements.length || get().difficulties.length || get().improvements.length || get().weeklyGoals.length) {
        set({ shouldShow: data.should_show, alreadyCompleted: !!data.already_completed });
        return;
      }
      if (data.should_show) {
        const prevGoals: string[] = data.previous_week_goals || [];
        // Load draft data if available
        const noGoalsMsg: string | null = data.no_goals_message || null;
        if (data.draft) {
          const draftOutcomes: GoalOutcome[] = data.draft.goal_outcomes || [];
          // If draft has no outcomes but there are previous goals, initialize them
          const outcomes = draftOutcomes.length > 0
            ? draftOutcomes
            : prevGoals.map((g: string) => ({ goal: g, completed: null }));
          set({
            shouldShow: true,
            previousWeekGoals: prevGoals,
            goalOutcomes: outcomes,
            noGoalsMessage: noGoalsMsg,
            achievements: data.draft.achievements || [],
            difficulties: data.draft.difficulties || [],
            improvements: data.draft.improvements || [],
            weeklyGoals: data.draft.weekly_goals || [],
          });
          return;
        }
        set({
          shouldShow: true,
          previousWeekGoals: prevGoals,
          goalOutcomes: prevGoals.map((g: string) => ({ goal: g, completed: null })),
          noGoalsMessage: noGoalsMsg,
        });
        return;
      }
      // Even when should_show is false (completed/dismissed), store previous goals
      // so that manually opened wizard can show goal outcomes step
      const prevGoals: string[] = data.previous_week_goals || [];
      const noGoalsMsg: string | null = data.no_goals_message || null;
      set({
        shouldShow: data.should_show,
        alreadyCompleted: data.already_completed || false,
        previousWeekGoals: prevGoals,
        goalOutcomes: prevGoals.map((g: string) => ({ goal: g, completed: null })),
        noGoalsMessage: noGoalsMsg,
      });
    } catch {
      set({ shouldShow: false });
    }
  },

  openWizard: (forceReopen = false) => {
    const state = get();
    if (state.alreadyCompleted && !forceReopen) return;
    const startStep = state.previousWeekGoals.length > 0 ? 1 : 2;
    set({
      wizardOpen: true,
      currentStep: startStep,
    });
  },

  closeWizard: () => {
    set({ wizardOpen: false });
  },

  dismiss: async () => {
    try {
      await dismissSurvey();
      set({ shouldShow: false, wizardOpen: false });
    } catch {
      // handled by interceptor
    }
  },

  generateForStep: async (step: number, force = false) => {
    const state = get();

    // Step 1 (goal outcomes) and Step 3 (difficulties) - never AI-generated
    if (step === 1 || step === 3) return;

    const currentDeps = depsKey(state, step);
    const snapshot = state.genSnapshots[step];

    // Skip if already generated with same dependencies and not forced
    if (!force && snapshot?.done && snapshot.deps === currentDeps) return;

    // If step already has user data and deps changed, don't auto-overwrite — user must force
    if (!force && snapshot?.done) {
      const hasData = (step === 2 && state.achievements.length > 0)
        || (step === 4 && state.improvements.length > 0)
        || (step === 5 && state.weeklyGoals.length > 0);
      if (hasData) return;
    }

    set({ generating: true });
    try {
      const suggestions = await submitAndPoll<string[]>(
        () => generateSurveyStep({
          step,
          goal_outcomes: state.goalOutcomes.length > 0 ? state.goalOutcomes : undefined,
          achievements: state.achievements,
          difficulties: step >= 4 ? state.difficulties : undefined,
          improvements: step >= 4 ? state.improvements : undefined,
        }),
      );

      // Empty results are valid for every step and must not trigger automatic retries.
      const hasSuggestions = suggestions && suggestions.length > 0;
      const newSnapshots = {
        ...get().genSnapshots,
        [step]: { deps: currentDeps, done: true },
      };

      if (!hasSuggestions) {
        set({ genSnapshots: newSnapshots, generating: false });
        return;
      }

      // Prepend AI suggestions to existing user items (deduplicate + exclude dismissed)
      const currentState = get();
      const dismissed = currentState.dismissedItems[step] || new Set<string>();
      const mergeUnique = (aiItems: string[], userItems: string[]) => {
        const existing = new Set(userItems.map(s => s.trim().toLowerCase()));
        const newItems = aiItems.filter(s => {
          const key = s.trim().toLowerCase();
          if (existing.has(key) || dismissed.has(key)) return false;
          existing.add(key);
          return true;
        });
        return [...newItems, ...userItems];
      };

      if (step === 2) {
        set({ achievements: mergeUnique(suggestions, currentState.achievements), genSnapshots: newSnapshots, generating: false });
      } else if (step === 4) {
        set({ improvements: mergeUnique(suggestions, currentState.improvements), genSnapshots: newSnapshots, generating: false });
      } else if (step === 5) {
        set({ weeklyGoals: mergeUnique(suggestions, currentState.weeklyGoals), genSnapshots: newSnapshots, generating: false });
      } else {
        set({ genSnapshots: newSnapshots, generating: false });
      }
    } catch {
      set({ generating: false });
    }
  },

  setStepData: (step: number, data: string[]) => {
    const state = get();
    const getOld = (s: number): string[] => {
      if (s === 2) return state.achievements;
      if (s === 3) return state.difficulties;
      if (s === 4) return state.improvements;
      if (s === 5) return state.weeklyGoals;
      return [];
    };
    // Track removed items so AI doesn't re-add them
    const oldItems = getOld(step);
    const newSet = new Set(data.map(s => s.trim().toLowerCase()));
    const removed = oldItems.filter(s => !newSet.has(s.trim().toLowerCase()));
    if (removed.length > 0) {
      const dismissed = new Set(state.dismissedItems[step] || []);
      removed.forEach(s => dismissed.add(s.trim().toLowerCase()));
      set({ dismissedItems: { ...state.dismissedItems, [step]: dismissed } });
    }

    if (step === 2) set({ achievements: data });
    else if (step === 3) set({ difficulties: data });
    else if (step === 4) set({ improvements: data });
    else if (step === 5) set({ weeklyGoals: data });
  },

  setGoalOutcome: (index: number, completed: boolean | null) => {
    const outcomes = [...get().goalOutcomes];
    if (index >= 0 && index < outcomes.length) {
      outcomes[index] = { ...outcomes[index], completed };
      set({ goalOutcomes: outcomes });
    }
  },

  goToStep: (step: number) => {
    set({ currentStep: step });
  },

  nextStep: async () => {
    const state = get();
    const { currentStep, goalOutcomes, achievements, difficulties, improvements, weeklyGoals } = state;

    // Save current step data as draft
    const draftData: Record<string, unknown> = {};
    if (currentStep === 1) draftData.goal_outcomes = goalOutcomes;
    else if (currentStep === 2) draftData.achievements = achievements;
    else if (currentStep === 3) draftData.difficulties = difficulties;
    else if (currentStep === 4) draftData.improvements = improvements;
    else if (currentStep === 5) draftData.weekly_goals = weeklyGoals;

    try {
      await saveSurveyDraft(draftData as Record<string, string[]>);
    } catch {
      // non-critical
    }

    if (currentStep < 5) {
      const nextStepNum = currentStep + 1;
      set({ currentStep: nextStepNum });

      // Auto-generate for next step if needed (not step 1 or step 3)
      if (nextStepNum !== 1 && nextStepNum !== 3) {
        // Use setTimeout to let state settle
        setTimeout(() => get().generateForStep(nextStepNum), 0);
      }
    }
  },

  prevStep: () => {
    const { currentStep, previousWeekGoals } = get();
    const minStep = previousWeekGoals.length > 0 ? 1 : 2;
    if (currentStep > minStep) {
      set({ currentStep: currentStep - 1 });
    }
  },

  submit: async () => {
    const state = get();
    const surveyData = {
      goal_outcomes: state.goalOutcomes,
      achievements: state.achievements,
      difficulties: state.difficulties,
      improvements: state.improvements,
      weekly_goals: state.weeklyGoals,
    };

    set({ loading: true });
    try {
      await submitSurvey(surveyData);
      // Close wizard immediately
      set({ loading: false, wizardOpen: false, shouldShow: false, alreadyCompleted: true });

      // Run memory update in the background (polls until done)
      useAITaskStore.getState().runTask(
        'survey-profile',
        'Обновление памяти',
        () => submitAndPoll(() => updateProfileFromSurvey(surveyData)),
      );
    } catch {
      set({ loading: false });
    }
  },

  fetchResults: async () => {
    set({ loading: true });
    try {
      const { data } = await getSurveyResults();
      set({ results: data, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  updateResult: async (id: string, data: {
    goal_outcomes?: GoalOutcome[];
    achievements?: string[];
    difficulties?: string[];
    improvements?: string[];
    weekly_goals?: string[];
  }) => {
    try {
      const { data: updated } = await updateSurveyResult(id, data);
      const results = get().results.map((r) => (r.id === id ? updated : r));
      set({ results });
    } catch {
      // handled by interceptor
    }
  },
}));
