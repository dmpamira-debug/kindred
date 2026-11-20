// Shared game metadata: categories, formats and how each format is presented. Games themselves are data (API).
import { KIND_LABELS } from './ui.js';

/** Game categories in display order. */
export const GAME_CATS = [
  { id: 'friends', label: 'Friends', text: 'Laughs and real talk', photo: 'friends' },
  { id: 'couples', label: 'Couples & Partners', text: 'Just the two of you', photo: 'couples' },
  { id: 'family', label: 'Family', text: 'Around the table', photo: 'family-2' },
  { id: 'colleagues', label: 'Colleagues', text: 'Break the ice', photo: 'colleagues-2' },
  { id: 'faith', label: 'Faith & Fellowship', text: 'Bible trivia and fellowship', photo: 'faith' },
  { id: 'general', label: 'Everyone', text: 'Works for any group', photo: 'friends-2' },
];
export const catLabel = (id) => (GAME_CATS.find((c) => c.id === id) || {}).label || KIND_LABELS[id] || 'Games';

/** Formats by game type, with a few games that are a more specific format of their type. */
export const FORMATS = {
  never_have_i_ever: { label: 'Never Have I Ever', icon: 'hand' },
  would_you_rather: { label: 'Would You Rather', icon: 'scale' },
  this_or_that: { label: 'This or That', icon: 'scale' },
  two_truths: { label: 'Two Truths and a Lie', icon: 'sparkle' },
  guess: { label: 'Who Knows Me Best?', icon: 'users' },
  most_likely: { label: 'Most Likely To', icon: 'vote' },
  hot_seat: { label: 'Hot Seat', icon: 'flame' },
  trivia: { label: 'Trivia', icon: 'star' },
  complete_sentence: { label: 'Complete the Sentence', icon: 'pen' },
  conversation: { label: 'Conversation Starters', icon: 'chat' },
  story: { label: 'Story Time', icon: 'book' },
  challenge: { label: 'Team Challenge', icon: 'users' },
  gratitude: { label: 'Gratitude', icon: 'heart' },
  prayer: { label: 'Prayer', icon: 'church' },
};
const BY_SLUG = {
  'bible-trivia': 'Bible Trivia', 'bible-knowledge-challenge': 'Bible Trivia', 'complete-the-verse': 'Bible Trivia',
  'who-am-i-bible': 'Guess the Bible Character', 'guess-the-worship-song': 'Trivia',
  'who-remembers': 'Guess the Memory', 'deep-conversations-couples': 'Deep Questions', 'unfiltered-conversation': 'Deep Questions',
  'faith-conversations': 'Deep Questions', 'complete-the-story': 'Story Time', 'biblical-story-challenge': 'Story Time',
};
export function formatOf(g) {
  const label = BY_SLUG[g.slug] || (FORMATS[g.game_type] || {}).label || 'Conversation';
  const icon = (FORMATS[g.game_type] || {}).icon || 'chat';
  return { label, icon };
}
/** Format filter chips on the Games page, in a sensible order. */
export const FORMAT_FILTERS = ['Never Have I Ever', 'Would You Rather', 'This or That', 'Two Truths and a Lie', 'Who Knows Me Best?', 'Most Likely To',
  'Guess the Memory', 'Hot Seat', 'Trivia', 'Bible Trivia', 'Guess the Bible Character', 'Complete the Sentence', 'Conversation Starters', 'Deep Questions'];

/** Featured on Home ("Play together"): [slug, title shown on Home]. Missing games are skipped. */
export const FEATURED = [
  ['get-to-know-each-other', 'Get to Know Each Other'], ['never-have-i-ever', 'Never Have I Ever'], ['friends-would-you-rather', 'Would You Rather?'],
  ['everyday-trivia', 'Trivia'], ['how-well-friends', 'Friendship Test'], ['family-memories', 'Family Games'],
  ['deep-conversations-couples', 'Couple Questions'], ['bible-trivia', 'Faith & Fellowship'],
];
