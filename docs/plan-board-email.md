# The Plan board's email

The Plan board can send its notifications by email, and take Plan cards and comments by email (#1396). Each is an
install-wide setting of **the install owner**, optional and off until set:

- **Sending.** Until it is set, nobody is offered email notifications.
- **Receiving.** Until it is set, no board or card shows an email address, and every message is refused.

Every key is kept on the server in `.env.install`. No screen shows it, and none is shown again.

## Sending: your own sending service

Email goes out over SMTP through a sending service you choose: Resend, Postmark, Amazon SES, Mailgun, or a mailbox of
your own. In the service, verify the domain you send from, then copy its SMTP settings. On the install's server, in the
install directory, add to `.env.install`:

```
PLAN_BOARD_EMAIL_SMTP=smtps://<user>:<password>@<host>
PLAN_BOARD_EMAIL_FROM=Plan board <plan@your-domain.com>
```

- `smtps://` connects with TLS from the start, on port 465 unless another port follows the host (`smtps://…@host:2465`).
- `smtp://` connects on port 587 unless another port is given, and then requires STARTTLS.
- A user or password with `@`, `:` or `/` in it is written URL-encoded (`%40`, `%3A`, `%2F`).
- For Resend, for example, the user is `resend` and the password is an API key:
  `PLAN_BOARD_EMAIL_SMTP=smtps://resend:re_xxxxxxxx@smtp.resend.com`.

Then start the Plan board again so it reads them:

```
docker compose --env-file .env.install -f docker-compose.install.yml --profile addons up -d plan-board
```

Only the Plan board's container is given these two settings.

Each person then sets **Email notifications** in the Plan board's bell:

- **Email notification frequency:** Never, Periodically (hourly, one email with everything since), or Instantly.
  Periodically is the default.
- **Email notification preferences:** which events they are emailed about: Mentions, Comments, Due dates, You're
  removed from a card, Attachments added, Cards created, Cards moved, and Cards archived. All are on at first. Any
  other notification, such as being added to a card or a board, is emailed whenever they are emailed at all.

Email goes only to people who may still see the card or board it is about. A notification is not emailed once it has
been read in the bell, or once it is a day old.

## Receiving: a domain and your mail service

Mail for the Plan board goes to a domain of its own, for example `in.your-domain.com`:

- each person's address for a board is `<secret>@in.your-domain.com`;
- each person's address for a card is `<card>.<person>.<mark>@in.your-domain.com`.

Your mail service receives the domain's mail and hands each message to the install. Add to `.env.install`:

```
PLAN_BOARD_RECEIVING_DOMAIN=in.your-domain.com
PLAN_BOARD_RECEIVING_SECRET=<at least 32 characters you make, e.g. openssl rand -hex 32>
```

Then start the web app again:

```
docker compose --env-file .env.install -f docker-compose.install.yml -f docker-compose.engines.yml up -d web
```

(With `docker-compose.engines.yml` too, so the web app keeps its Companies' Engine networks; see the README.)

Only gtmworks's web server reads these two settings.

The mail service posts each message whole, as it arrived (`message/rfc822`), to:

```
https://<your install>/api/plan-board-email?to=<the address it was delivered to>
```

It sends the secret in one of two ways:

- as `Authorization: Bearer <secret>`;
- as the password of the address's sign-in: `https://plan:<secret>@<your install>/api/plan-board-email`.

The install answers:

| Answer | What it means |
| --- | --- |
| `201` | Taken. |
| `202` | Dropped: a sender the address does not take. Nothing is written, and nothing is sent back. |
| `404` | An address that is nobody's (`{"error":"noSuchAddress"}`). Any other `404` is the install not taking mail: receiving is off, or the secret is wrong. |
| `413` | Larger than `largestMessage`, about 14.4 MiB: one 10 MiB file in base64 plus 1 MiB of message. |

Have the service bounce a message answered with `404` and `noSuchAddress` to its sender, take `201` and `202` as
delivered, and try any other answer again later. A message answered with `202` is not bounced:
a reply would tell whoever sent it that the address is one.

The install reads a message's sender from its `From` line, which a sender can write as anything. The address itself is
the secret ("Anyone with this email can add cards as you"), and the mail service should check the sender too: have it
refuse a message that does not pass DMARC, its sender's domain aligned with an SPF or DKIM pass, before posting it to
the install. Even then, a domain's pass vouches for the domain, not for each mailbox in it.

### With Cloudflare Email Routing

Route the domain's mail (a catch-all rule) to an Email Worker. Give the Worker the secret as a secret named
`PLAN_BOARD_SECRET`, with this code:

```js
// Cloudflare's own verdict on the sender, as its documentation says to read it: the first Authentication-Results field
// of the message as received, never a later one and never `message.headers.get`, which joins repeated fields.
function dmarcPassed(raw) {
  const head = new TextDecoder('latin1').decode(raw).split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ');
  const field = head.split(/\r?\n/).find(line => /^authentication-results:/i.test(line));
  if (!field) return false;
  const [authserv, ...results] = field.slice(field.indexOf(':') + 1).split(';').map(part => part.trim());
  return authserv.split(/\s+/)[0].toLowerCase() === 'mx.cloudflare.net' && results.some(result => /^dmarc=pass\b/i.test(result));
}

export default {
  async email(message, env) {
    const raw = await new Response(message.raw).arrayBuffer();
    if (!dmarcPassed(raw)) return message.setReject('The sender could not be verified.');
    const answer = await fetch(`https://your-install.example.com/api/plan-board-email?to=${encodeURIComponent(message.to)}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.PLAN_BOARD_SECRET}`, 'content-type': 'message/rfc822' },
      body: raw,
    });
    const said = await answer.json().catch(() => ({}));
    if (answer.status === 404 && said.error === 'noSuchAddress') message.setReject('No such address.');
    else if (!answer.ok) throw new Error(`The install answered ${answer.status}`);
  },
};
```

## What a message becomes

**A message to a person's board address** (board menu, **Email-to-board**) becomes a Plan card in the list and place
that person chose (the top or the bottom of the list):

- its subject is the card's name;
- its text is the card's description;
- its files, inline images among them, are the card's attachments: each is stored and attached as a file uploaded on
  the card is, up to 10 MiB each and 50 files, and counts as an attachment the sender added. A file over 10 MiB, or one
  the card's attachments refuse, is left out and the rest are still taken;
- `@name` in its subject puts that person on the card, and `#label` that label: `@name` is a board member whose email
  address's part before its `@` is `name`, or whose name with its spaces taken out is, ignoring case; `#label` is a
  label whose name, with `_` read as a space, is `label`, or, for a label with no name, whose colour's name is. Both are
  taken out of the card's name; a word that names nobody (or, with `@`, more than one person) stays in it as written.

Anyone with the address can add cards as that person, so it is taken only from that person's own email address. The
address can be reset at any time (**Reset email address**), and the old one then stops working. The board's activity
says the person emailed the card to the list.

**A message to a person's card address** (the card's **Share**, **Email for this card**) becomes a comment by that
person on the card:

- it is taken only from that person's own email address, and only while they may comment on the card;
- what the sender quoted from an earlier message, and their signature, are left out;
- its files are added to the card's attachments, as a commenter's uploads are. A sender who may comment on the card but
  not change it has the comment taken without its files; a message that has files and no text makes the comment name
  the files it brought.

A message from anyone else is dropped, with a line in the Plan board's log, and nothing is written on the board.
