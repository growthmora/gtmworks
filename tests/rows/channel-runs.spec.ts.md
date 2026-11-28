
## Cases

| `channel-runs.spec.ts` "integration: ordinary talk starts no Run; a mention starts exactly one, and its reply is posted in the channel once" | removed | Channels are switched off (#922): the Channel page, its routes and its run layer are gone; the Channel tables and their database tests stay until the removal spec. |
| `channel-runs.spec.ts` "integration: a start whose answer was lost is asked again with the same key, and a refused first start ends without a reply" | removed | Channels are switched off (#922): the Channel page, its routes and its run layer are gone; the Channel tables and their database tests stay until the removal spec. |
| `channel-runs.spec.ts` "integration: a Viewer cannot write in the channel, and calling a Member starts no Run" | moved | Server only (#338): `supabase/tests/channels.sql` "a Viewer cannot write" and "no Run for ordinary talk, an address, a longer word, a Member, or an Agent hidden from the sender"; the run layer's answer to the refusal, with no Run driven, in `channel-runs.test.mjs`. |
