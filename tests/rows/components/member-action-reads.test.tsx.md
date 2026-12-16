file: `components/member-action-reads.test.tsx`
promise: A Member action whose read of the caller's Role fails answers "try again" (changeMember, makePasswordLink, setAgentVisible), a Role read and found short is the one answer that says the Role no longer allows it, and a Member that could not be read is "try again" while one read and not found is gone; nothing is written on any of them (#3481).
runtime: 1 s
also guarded by: route-permissions.test.mjs (every action guards itself)
decision: new
