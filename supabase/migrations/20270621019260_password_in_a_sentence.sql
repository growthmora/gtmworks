-- #1926: public.secret_like also refuses a password written in a sentence («باسورد صفحة الفيسبوك: …», "page password is
-- …"): a password word, then within about 40 characters on the same line ":", "=", "is" or «هو»/«هي», then a first word
-- of six or more characters (a final full stop or comma left out) holding a digit or one of @#$%&*_! in its first 64
-- (a bound, so a long word costs no more). Every check that uses it (the Company knowledge, Skill text, notes, Routines)
-- refuses it with the message it already shows.
-- lib/secret-text.mjs and lib/engine/gtmworks-plugin/routines.py hold the same list (tests/secret-text.test.mjs).
create or replace function public.secret_like(t text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(t ~ any(array[
   'sk-[A-Za-z0-9_-]{20,}',
   '(gtmw_agt_|gtmw_run_|agt_)[A-Za-z0-9_-]{16,}',
   'gh[pousr]_[A-Za-z0-9]{30,}',
   'github_pat_[A-Za-z0-9_]{20,}',
   'xox[abprs]-[A-Za-z0-9-]{10,}',
   'AKIA[0-9A-Z]{16}',
   'AIza[0-9A-Za-z_-]{35}',
   '-----BEGIN [A-Z ]*PRIVATE KEY-----',
   'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}'
  ]) or t ~* any(array[
   '(password|passwd|pwd|passphrase|secret|api[ _-]?key|access[ _-]?key|access[ _-]?token|auth[ _-]?token|refresh[ _-]?token|client[ _-]?secret|private[ _-]?key|token)["'']?\s*[:=]\s*("[^"]+"|''[^'']+''|["'']?[^\s"''][^\s]{3,})',
   '[a-z][a-z0-9+.-]*://[^\s/:@]+:[^\s/@]+@',
   'bearer\s+[A-Za-z0-9._~+/-]{20,}',
   '(\u0643\u0644\u0645[\u0629\u0647] (\u0627\u0644\u0633\u0631|\u0627\u0644\u0645\u0631\u0648\u0631)|\u0628\u0627\u0633\u0648+\u0631\u062f)["'']?\s*[:=]\s*("[^"]+"|''[^'']+''|["'']?[^\s"''][^\s]{3,})',
   '(^|[^a-z])(passwords?|passcodes?|pwd|pass|\u0628\u0627\u0633\u0648+\u0631\u062f|\u0643\u0644\u0645[\u0629\u0647] (\u0627\u0644\u0633\u0631|\u0627\u0644\u0645\u0631\u0648\u0631)|\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0633\u0631[\u064a\u0649])([^a-z\r\n][^\r\n:=]{0,40})?([ \t]*[:=]|[ \t](is|\u0647\u0648|\u0647\u064a)[ \t])[ \t]*(?=[^\s]{5,63}[^\s.,])[^\s]{0,63}[0-9@#$%&*_!]'
  ]),false);
$$;
