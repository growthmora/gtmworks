import { failedWith, t } from './shared.js';

// The words of a Plan card's content and its reviewer's answers (#5555), as the card (content.js) and the reviewer's feed
// (content-feed.js) both say them.
/** The ready-made reasons in the order they are offered, as ../../store/content.mjs keeps them, each with its word. */
export const reasons = { wording: 'contentReasonWording', tone: 'contentReasonTone', facts: 'contentReasonFacts', length: 'contentReasonLength',
  picture: 'contentReasonPicture', video: 'contentReasonVideo', brand: 'contentReasonBrand' };
export { answerWords } from './note-words.js';
/** Whether an attachment is a video the page plays. @param {string} type */
export const isVideo = type => type === 'video/mp4';
/** Why the store refused a submission or an answer, each by its own words; the channel and the attachment it is about are put in. */
const refusals = new Set(['contentReviewerInvalid', 'contentReviewerOnly', 'contentNoReviewer', 'contentRejected', 'contentMirror', 'contentNoChannels', 'contentTooManyChannels', 'contentChannelName',
  'contentChannelTwice', 'contentNoText', 'contentTextTooLong', 'contentTooManyAttachments', 'contentAttachmentMissing', 'contentAttachmentLink', 'contentAttachmentKind', 'contentAttachmentTwice',
  'contentNotChecked', 'contentNotWaiting', 'contentNotRejected', 'contentNoteTooLong', 'contentAnswerInvalid', 'contentChanged', 'contentOnHold', 'contentHoldReason']);
/** What a refused write of a card's content says. @param {any} error */
export const contentRefused = error => refusals.has(error?.reason) ? t(error.reason, error.answered?.channel ?? '', error.answered?.attachment ?? '') : failedWith(error);
/** An attachment's file, under the gate's address: a video as one to play. @param {{file:string,type:string}} attachment */
export const mediaSrc = attachment => `api/files/${attachment.file}${isVideo(attachment.type) ? '?play' : ''}`;
