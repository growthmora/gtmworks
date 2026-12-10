file: `components/invite-link-section.test.tsx`
promise: "Make an invite link" opens a form with the focus in the Person's name, a Role list of Manager, Contributor and Viewer only, and a switch per Agent beside the note that the main Agent is shown to everyone; an empty name shows its error and makes nothing; a made link is shown in full with the focus on Copy, which copies it, says so in a toast and reads "Copied"; Done leaves no trace of it on the page; a refused make says it failed and keeps the form, worded in Egyptian Arabic.
promise: On a phone, in English and Arabic, the closed button, the name, Role and make, Cancel, and the made link, Copy and Done each reach 44px under a finger, and the small controls keep their 22px size.
promise: (#950, #953)
runtime: 1 s
also guarded by: invite-link.spec.ts (the link through the server and the new Person's join)
decision: new (#950)
decision, extended (#953)
