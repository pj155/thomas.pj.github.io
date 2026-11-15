import { BookOpenText, Globe2, Languages, PartyPopper, Soup } from 'lucide-react';

export const ROOMS = [
  { id: 'commons', name: 'The Commons', icon: Globe2, blurb: 'Introductions and open conversation.' },
  { id: 'kitchen', name: 'Kitchen Table', icon: Soup, blurb: 'Recipes, ingredients and food memories.' },
  { id: 'idioms', name: 'Turns of Phrase', icon: Languages, blurb: 'Idioms, proverbs and untranslatable words.' },
  { id: 'festivals', name: 'Festivals & Rites', icon: PartyPopper, blurb: 'Celebrations, ceremonies and seasons.' },
  { id: 'stories', name: 'Story Circle', icon: BookOpenText, blurb: 'Folktales, family lore and history.' },
];

export const dmRoomId = (a, b) => `dm:${[a, b].sort().join(':')}`;
export const isDm = (roomId) => roomId.startsWith('dm:');
export const dmPartnerId = (roomId, selfId) =>
  roomId
    .slice(3)
    .split(':')
    .find((id) => id !== selfId);

/** Conversation starters shown above the composer. */
export const PROMPTS = [
  'What is a local custom visitors usually get wrong?',
  'What dish means "home" to you, and who taught you to make it?',
  'Is there a saying in your language that does not translate well?',
  'How does your family mark the new year?',
  'What story were you told as a child that you still think about?',
  'What is considered polite where you live that might surprise others?',
];

export const CARD_TYPES = {
  recipe: { label: 'Recipe', titleHint: 'Name of the dish', detailLabel: 'Ingredients', detailHint: 'One per line', bodyLabel: 'Method & story' },
  idiom: { label: 'Idiom', titleHint: 'The phrase, as it is said', detailLabel: 'Literal translation', detailHint: 'Word for word', bodyLabel: 'What it really means' },
  custom: { label: 'Custom', titleHint: 'Name of the custom', detailLabel: 'When it happens', detailHint: 'Occasion or season', bodyLabel: 'How it is practised' },
  story: { label: 'Story', titleHint: 'Title', detailLabel: 'Who tells it', detailHint: 'e.g. grandparents, at harvest', bodyLabel: 'The story' },
};
