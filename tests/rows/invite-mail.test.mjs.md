file: `invite-mail.test.mjs`
promise: An Invite link emailed with a note (#3704): the note is plain text of at most 500 characters and the address one valid address; the email names who invited, the Role, the quoted note and the link on its own line; it goes to the one address through the install's sending service (tests use delivered@resend.dev), and with no service or a refusing one the link stands and the Administrator is told it was not sent.
runtime: 0.2 s
decision: new (#3704)
