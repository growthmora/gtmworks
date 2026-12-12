-- #2692: Automation feedback is read by the Company's Administrators alone, and the database says so, not only the store
-- (store/feedback.mjs feedbackKept). A restrictive policy on reads beside the Company's own (0028_feedback.sql): a row is
-- read when the person reading (`plan_board.reader`, set by store/frame.mjs inCompany) is an Administrator of its Company
-- (plan_board.people, gtmworks's own members, role `owner`), or when nobody reads (the Add-on's own work, such as an
-- erasure, store/erase.mjs, which names no person). A board's Admin still sends feedback: a write reads no row.
create policy administrators_read on plan_board.automation_feedback as restrictive for select
 using (coalesce(current_setting('plan_board.reader',true),'')=''
  or exists(select 1 from plan_board.people p where p.company_id=automation_feedback.company_id
   and p.person_id::text=current_setting('plan_board.reader',true) and p.role='owner'));
