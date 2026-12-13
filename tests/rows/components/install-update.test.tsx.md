file: `components/install-update.test.tsx`
promise: Update now (#443): an Owner is warned that gtmworks stops for about a minute before the request is recorded, sees Updating while gtmworks is down and reads on until the updater says Updated to its version; a failed update names the version still running, in Arabic too; nothing shows with the button off, nothing offered or no answer; a refused request says why.
promise: Update now in Update ready hands the request's attempt to the progress window and asks nothing while an update runs or a result is still open (#3098).
runtime: 6 s
also guarded by: —
decision: new
decision, extended (#3098)
