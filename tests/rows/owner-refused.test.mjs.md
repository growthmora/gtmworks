file: `owner-refused.test.mjs`
promise: Only an Administrator makes Agents (#886)
promise, on the Hermes wire fake: a send by someone who is not an active Administrator marks nothing, its call of the main Agent's plugin tool is refused and makes no Agent, and the main Agent's reply says only an Administrator makes one; an Administrator who stops being one has their marks taken off every profile of the Company that can hold one, the main Agent's and an Agent's own they chatted with (lib/owner-marks.mjs, #1133)
promise, and their next ask in the same Conversation is refused; a name already taken and an Engine that cannot make the profile are refused with their reason and make nothing; an Administrator of Company A is marked on Company A's Engine alone, makes Agents there only, and taking their marks off in Company B leaves Company A's.
runtime: 1.5 s
also guarded by: made-agents.test.mjs (an Owner's ask)
also guarded by, main-agent-makes-agent.spec.ts (the same as a person sees it)
decision: new
decision; the Conversation's Run became a Turn (#1916)
