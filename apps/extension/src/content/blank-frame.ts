/**
 * Content script for blank and srcdoc frames, where content.js does not run:
 * it only remembers the last click, for the pop-up guard.
 */
import { answerClicks } from './last-click.ts';

type Runtime = Parameters<typeof answerClicks>[1];
const g = globalThis as { browser?: { runtime?: Runtime }; chrome?: { runtime?: Runtime } };
const runtime = g.browser?.runtime ?? g.chrome?.runtime;

if (runtime !== undefined && location.protocol !== 'http:' && location.protocol !== 'https:')
  answerClicks(window, runtime);
