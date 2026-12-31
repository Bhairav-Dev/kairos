import { Icon } from './ui';
import { say } from '../lib/say';

/** The most tokens a reply may spend thinking (the server's reasoning_budget_tokens); 0 = no limit. */
export const THINKING_BUDGETS: [number, string][] = [[0, 'No limit'], [2048, '2K'], [8192, '8K'], [32768, '32K']];

/** The levels that take the longest; the menu marks them so the choice is made knowingly. */
const SLOWEST = new Set(['Max', 'X-High']);

/**
 * Kairos: the chat's Effort menu, after Claude's - a line on what effort means, the model's levels with its own default marked
 * Recommended, the thinking token limit, and the Auto thinking switch (server/agent/llm-shape.mjs autoThinkBudget): steps that follow
 * tool results which worked think at most about 1K tokens, the first step of a turn and a step after a failure think fully.
 */
export function EffortMenu({ levels, effort, recommended, budget, autoThink, budgets = true, onEffort, onBudget, onAutoThink }: {
  levels: string[]; effort: string; recommended: string | null; budget: number; autoThink: boolean;
  /** false for a model online: its provider sets the limit. */ budgets?: boolean;
  onEffort: (level: string) => void; onBudget: (budget: number) => void; onAutoThink: (on: boolean) => void;
}) {
  const off = effort === 'Off';
  return <div className="effort-menu">
    <p className="effort-menu__intro">{say('More effort means more thorough answers, but they take longer, most of all on this computer.')}</p>
    {levels.map(level => <button key={level} role="menuitemradio" aria-checked={effort === level} className="menu__item effort-menu__level" onClick={() => onEffort(level)}>
      <span>{level}</span>
      {level === recommended ? <span className="effort-menu__badge">{say('Recommended')}</span> : null}
      {SLOWEST.has(level) ? <span className="effort-menu__badge effort-menu__badge--slow">{say('Slowest')}</span> : null}
      <span className="spacer"/>{effort === level ? <Icon name="check" size={16}/> : null}
    </button>)}
    {budgets ? <details className="disclosure" open={budget !== 0}>
      <summary className="composer-menu-heading">{say('Thinking limit')}</summary>
      {THINKING_BUDGETS.map(([value, label]) => <button key={value} role="menuitemradio" aria-checked={budget === value} disabled={off} className="menu__item" onClick={() => onBudget(value)}>
        {label}<span className="spacer"/>{budget === value ? <Icon name="check" size={16}/> : null}
      </button>)}
    </details> : null}
    <div className="effort-menu__auto">
      <div className="effort-menu__auto-copy">
        <strong>{say('Auto thinking')}</strong>
        <small>{off ? say('Turn thinking on to use it.') : say('Thinks less after steps that worked, fully when it plans or something fails. Answers come sooner.')}</small>
      </div>
      <button type="button" role="switch" aria-checked={autoThink && !off} aria-label={say('Auto thinking')} disabled={off} className="st-toggle" onClick={() => onAutoThink(!autoThink)}/>
    </div>
  </div>;
}

/** The composer button's words: the level, and "· Auto" while Auto thinking is on. */
export function effortLabel(effort: string, autoThink: boolean): string {
  return autoThink && effort !== 'Off' ? say('{0} · Auto', [effort]) : effort;
}
