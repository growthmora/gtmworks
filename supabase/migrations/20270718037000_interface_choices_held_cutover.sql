-- #3700: gtmworks has one interface language, English, and one theme, dark (ADR 0070), so a person no longer chooses
-- either: the two functions that saved the choice go, as a cutover, once this release's app (which calls neither)
-- answers, so the release it replaces keeps both while it still serves (ADR 0023). The people.language and
-- people.theme columns stay as they are, unread, so an install keeps every row it has and a stored 'ar' or 'light'
-- reads as English and dark without error.
drop function public.set_language(text);
drop function public.set_theme(text);
