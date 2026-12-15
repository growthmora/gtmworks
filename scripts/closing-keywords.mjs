// The issues a pull request's body closes, read by GitHub's closing keywords (`Closes #3012`, `fixes o/r#3012`,
// `Resolves https://github.com/o/r/issues/3012`, a colon allowed after the keyword), as numbers in strings. Shared by
// `scripts/finding.mjs` (an open pull request that closes a findings ticket takes it, #3130), `scripts/pr-body-ticked.mjs`
// (an unticked line answered on the closed issue, #3130) and `scripts/full-suite-tickets.mjs` (a queue-merged pull request
// is a closed ticket's fix only when it closes it, #3509). An issue of another repository is left out; with no repository
// given, every one is kept. A keyword quoted in a code block is read too: GitHub's own reading is not reproduced exactly.
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+(?:#(\d+)|([\w.-]+\/[\w.-]+)#(\d+)|https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)\b)/gi;

/** Whether a repository's `owner/name` is the given one (any, when none is given). */
export const isRepository = (name, repository) => !repository || name.toLowerCase() === repository.toLowerCase();

/** The numbers, as strings, of the issues of `repository` that `body` closes. */
export function closedBy(body, repository) {
  const closed = new Set();
  for (const [, own, other, otherNumber, address, addressNumber] of String(body ?? '').matchAll(CLOSING)) {
    if (own) closed.add(own);
    else if (other && isRepository(other, repository)) closed.add(otherNumber);
    else if (address && isRepository(address, repository)) closed.add(addressNumber);
  }
  return closed;
}
