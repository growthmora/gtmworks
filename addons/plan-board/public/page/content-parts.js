import { platforms } from '../platforms.mjs';
import { el, failedWith, t } from './shared.js';

// The words of a Plan card's content and its reviewer's answers (#5555), as the card (content.js), Focus (focus-view.js)
// and the reviewer's feed (content-feed.js) all say them: a channel with its platform's logo (#5837), and an answer's
// reasons, note and comments on parts of the piece (#5839).
export { answerWords } from './note-words.js';
/** Whether an attachment is a video the page plays. @param {string} type */
export const isVideo = type => type === 'video/mp4';
/** An attachment's file, under the gate's address: a video as one to play. @param {{file:string,type:string}} attachment */
export const mediaSrc = attachment => `api/files/${attachment.file}${isVideo(attachment.type) ? '?play' : ''}`;
/** Why the store refused a write of content, each by its own words; the channel or the comment's number it is about, and the attachment, are put in. */
const refusals = new Set(['contentReviewerInvalid', 'contentReviewerOnly', 'contentNoReviewer', 'contentRejected', 'contentMirror', 'contentNoChannels', 'contentTooManyChannels', 'contentChannelName',
  'contentChannelTwice', 'contentPlatformUnknown', 'contentNoText', 'contentTextTooLong', 'contentTooManyAttachments', 'contentAttachmentMissing', 'contentAttachmentLink', 'contentAttachmentKind', 'contentAttachmentTwice',
  'contentNotChecked', 'contentUnsent', 'contentChannelChanged', 'contentChannelGone', 'contentChannelInvalid', 'contentNotWaiting', 'contentNotRejected', 'contentNoteTooLong', 'contentAnswerInvalid', 'contentChanged', 'contentOnHold', 'contentHoldReason',
  'contentReasonWords', 'contentReasonTwice', 'contentReasonsMany', 'contentReasonsWho', 'contentReasonsChanged', 'contentCommentsTooMany', 'contentCommentTooLong', 'contentCommentInvalid', 'contentCommentGone']);
/** What a refused write of a card's content says. @param {any} error */
export const contentRefused = error => refusals.has(error?.reason) ? t(error.reason, String(error.answered?.channel ?? error.answered?.number ?? ''), error.answered?.attachment ?? '') : failedWith(error);

/** A name inside a sentence, in its own direction. @param {string} name */
export const isolated = name => `\u2068${name}\u2069`;
/**
 * A platform's logo, from the Add-on's own files, or null for a channel that names none. Its name is said once: a channel
 * called by its platform's name (`beside`) has a logo that says nothing more.
 * @param {string|null|undefined} platform @param {string} [beside]
 */
export function platformLogo(platform, beside = '') {
  if (!platform || !Object.hasOwn(platforms, platform)) return null;
  const name = t(platforms[platform]), said = name.toLowerCase() === beside.trim().toLowerCase();
  return el('img', { class: 'platform-logo', src: `platforms/${platform}.svg`, alt: said ? '' : name, title: said ? null : name, draggable: 'false' });
}
/** A channel as it is named everywhere: its platform's logo, when it has one, and its name. @param {{name:string,platform?:string|null}} channel */
export const channelNamed = ({ name, platform }) => el('span', { class: 'channel-named' }, platformLogo(platform, name), el('bdi', { text: name }));
/** The same in words alone, for a control that has a name of its own: the platform once, then the channel. @param {{name:string,platform?:string|null}[]} channels */
export const channelsSaid = channels => channels.map(({ name, platform }) => `${platformLogo(platform, name)?.alt ?? ''} ${name}`.trim()).join(', ');
/** The logos of the platforms a card's newest submission is for, each once, on the card's front (#5837); null without one. @param {{platforms?:string[]}} card */
export function platformsBadge(card) {
  const logos = (card.platforms ?? []).map(one => platformLogo(one)).filter(Boolean);
  return logos.length ? el('span', { class: 'badge-platforms', role: 'group', 'aria-label': t('contentPlatforms') }, logos) : null;
}

/** A second of a video as a player shows it. @param {number} second */
export const clockOf = second => {
  const two = value => String(value).padStart(2, '0'), hours = Math.floor(second / 3600), minutes = Math.floor(second / 60) % 60;
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(Math.floor(second % 60))}`;
};
/** What a comment is about, in one line of words. @param {{quote?:string,name?:string,second?:number}} one */
export const commentAbout = one => one.quote !== undefined ? t('contentCommentOnWords', isolated(one.quote)) : one.second !== undefined ? t('contentCommentOnSecond', isolated(one.name ?? ''), clockOf(one.second)) : t('contentCommentOnPoint', isolated(one.name ?? ''));
/** A comment's number, as it stands on the part it is about and beside its words. @param {number} number */
export const numberMark = number => el('span', { class: 'content-number', 'aria-hidden': 'true', text: String(number) });
/**
 * A comment to read: its number, the channel it is on, what it is about — the words as they stand, the picture with its
 * point while its file is there (`file`), the video's second — and what it says. `more` stands under it.
 * @param {any} one @param {{channel?:{name:string,platform?:string|null}|null,file?:{file:string,type:string}|null}} about @param {...(Node|null)} more
 */
export function commentShown(one, { channel = null, file = null } = {}, ...more) {
  const shot = one.x !== undefined && file ? el('span', { class: 'content-comment-shot' }, el('img', { src: `${mediaSrc(file)}?front`, alt: '', loading: 'lazy' }),
    el('span', { class: 'content-pin', 'aria-hidden': 'true', style: `left: ${one.x * 100}%; top: ${one.y * 100}%`, text: String(one.number) })) : null;
  return el('li', { class: 'content-comment', 'data-comment': String(one.number) }, numberMark(one.number), el('div', { class: 'content-comment-said' },
    el('span', { class: 'visually-hidden', text: t('contentCommentNumber', String(one.number)) }),
    channel && el('p', { class: 'content-comment-channel' }, channelNamed(channel)),
    el('p', { class: one.quote !== undefined ? 'content-quote' : 'content-comment-about', dir: 'auto', text: commentAbout(one) }), shot,
    el('p', { class: 'content-note', dir: 'auto', text: one.note }), ...more));
}
