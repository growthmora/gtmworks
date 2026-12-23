file: `plugin-campaigns.test.mjs`
promise: #4200: a Company's campaigns are read whole or not shown: every page of the campaigns and of a campaign's ads, archived ones included, those of one exact name together across the picked accounts; what the listed ones leave out of their account or campaign is said and never dropped, and ads that come to more than their campaign are unread; Odoo's orders and leads come by campaign name under the Administrator's rule, those with none in a row of their own, with the names Odoo knows; the campaigns of both apps add up to the top row's figures, also when either counted more in between; only the read tools are called; and two Companies never see each other's.
runtime: 0.4 s
also guarded by: docs/engine-probes/app-read/odoo/run.sh (over the real server and Odoo 19), numbers-table.test.mjs (the join), numbers-campaigns.test.mjs (who may ask)
decision: new (#4200)
